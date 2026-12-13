const DEFAULT_JSON_HEADERS = {
  'content-type': 'application/json; charset=utf-8',
  'cache-control': 'no-store'
};

const ALLOWED_METHODS = new Set(['GET', 'POST']);
const MAX_PATH_LENGTH = 512;

export class Response {
  constructor(body = '', init = {}) {
    this.status = Number.isInteger(init.status) ? init.status : 200;
    const headers = {};
    if (init.headers && typeof init.headers === 'object') {
      for (const [key, value] of Object.entries(init.headers)) {
        if (value !== undefined && value !== null) {
          headers[key.toLowerCase()] = String(value);
        }
      }
    }
    if (init.contentType) {
      headers['content-type'] = String(init.contentType);
    }
    this.headers = headers;

    if (Buffer.isBuffer(body)) {
      this.bodyBuffer = body;
    } else if (body instanceof Uint8Array) {
      this.bodyBuffer = Buffer.from(body.buffer, body.byteOffset, body.byteLength);
    } else if (body instanceof ArrayBuffer) {
      this.bodyBuffer = Buffer.from(body);
    } else if (typeof body === 'string') {
      this.bodyBuffer = Buffer.from(body, 'utf8');
    } else if (body === null || body === undefined) {
      this.bodyBuffer = Buffer.alloc(0);
    } else {
      this.bodyBuffer = Buffer.from(String(body), 'utf8');
    }
  }
}

export class SidecarApp {
  constructor() {
    this.config = {};
    this.pages = new Map();
    this.routes = new Map();
    this._bound = false;
  }

  page(routePath, handler) {
    this.pages.set(String(routePath), handler);
  }

  api(routePath, handler, method = 'POST') {
    const verb = String(method || 'POST').toUpperCase();
    this.routes.set(`${verb} ${routePath}`, handler);
  }

  async dispatch({ method = 'GET', path = '/', body } = {}) {
    const verb = String(method || 'GET').toUpperCase();
    if (!ALLOWED_METHODS.has(verb)) {
      return {
        status: 405,
        headers: DEFAULT_JSON_HEADERS,
        bodyBase64: Buffer.from('{"error":"Method not allowed"}', 'utf8').toString('base64')
      };
    }

    if (typeof path !== 'string' || !path.startsWith('/') || path.startsWith('//') ||
        path.length > MAX_PATH_LENGTH || /[\r\n\x00]/.test(path)) {
      return {
        status: 400,
        headers: DEFAULT_JSON_HEADERS,
        bodyBase64: Buffer.from('{"error":"Invalid request URL"}', 'utf8').toString('base64')
      };
    }

    let parsed;
    try {
      parsed = new URL(path, 'http://sidecar.local');
    } catch {
      return {
        status: 400,
        headers: DEFAULT_JSON_HEADERS,
        bodyBase64: Buffer.from('{"error":"Invalid request URL"}', 'utf8').toString('base64')
      };
    }

    const pathname = parsed.pathname;
    if (verb === 'POST' && pathname === '/api/quota/refresh') {
      globalThis.__geminiChanManualQuotaRefreshAt = Date.now();
    }

    const handler = this.routes.get(`${verb} ${pathname}`) ??
      (verb === 'GET' ? this.pages.get(pathname) : undefined);

    if (typeof handler !== 'function') {
      return {
        status: 404,
        headers: DEFAULT_JSON_HEADERS,
        bodyBase64: Buffer.from('{"error":"Not found"}', 'utf8').toString('base64')
      };
    }

    let payload;
    if (verb === 'GET') {
      payload = Object.fromEntries(parsed.searchParams.entries());
    } else if (typeof body === 'string') {
      if (!body.length) {
        payload = {};
      } else {
        try {
          payload = JSON.parse(body);
        } catch {
          return {
            status: 400,
            headers: DEFAULT_JSON_HEADERS,
            bodyBase64: Buffer.from('{"error":"Malformed JSON body"}', 'utf8').toString('base64')
          };
        }
      }
    } else if (body && typeof body === 'object') {
      payload = body;
    } else {
      payload = {};
    }

    try {
      const result = await handler(payload);
      if (result instanceof Response) {
        return {
          status: result.status,
          headers: result.headers,
          bodyBase64: result.bodyBuffer.toString('base64')
        };
      }
      const serialized = Buffer.from(JSON.stringify(result ?? null), 'utf8');
      return {
        status: 200,
        headers: DEFAULT_JSON_HEADERS,
        bodyBase64: serialized.toString('base64')
      };
    } catch {
      return {
        status: 500,
        headers: DEFAULT_JSON_HEADERS,
        bodyBase64: Buffer.from('{"error":"Internal sidecar error"}', 'utf8').toString('base64')
      };
    }
  }

  async run() {
    if (this._bound) return;
    this._bound = true;

    const shutdown = () => {
      process.exit(0);
    };

    process.on('disconnect', shutdown);
    process.on('SIGTERM', shutdown);
    process.on('SIGINT', shutdown);

    process.on('message', async (msg) => {
      if (!msg || typeof msg !== 'object') return;
      if (msg.type === 'sidecar-config' && msg.config && typeof msg.config === 'object') {
        this.config = { ...this.config, ...msg.config };
        return;
      }
      if (msg.type === 'sidecar-request') {
        const reply = await this.dispatch({
          method: msg.method,
          path: msg.path,
          body: msg.body
        });
        if (typeof process.send === 'function' && process.connected) {
          process.send({
            type: 'sidecar-response',
            id: msg.id,
            ...reply
          });
        }
      }
    });

    if (typeof process.send === 'function' && process.connected) {
      process.send({ type: 'sidecar-ready' });
    }
  }
}
