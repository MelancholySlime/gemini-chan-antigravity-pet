'use strict';

const { spawn, spawnSync } = require('node:child_process');
const { randomBytes, randomUUID } = require('node:crypto');
const fs = require('node:fs');
const net = require('node:net');
const os = require('node:os');
const path = require('node:path');

const ALLOWED_CHILD_ENV_KEYS = new Set([
  'PATH', 'PATHEXT', 'SYSTEMROOT', 'WINDIR', 'COMSPEC', 'PROGRAMFILES', 'PROGRAMFILES(X86)', 'PROGRAMDATA',
  'HOME', 'USER', 'LOGNAME', 'USERPROFILE', 'USERNAME', 'HOMEDRIVE', 'HOMEPATH', 'APPDATA', 'LOCALAPPDATA',
  'TMPDIR', 'TMP', 'TEMP', 'LANG', 'LANGUAGE', 'TZ',
  'DISPLAY', 'WAYLAND_DISPLAY', 'XAUTHORITY', 'XDG_SESSION_TYPE', 'XDG_CURRENT_DESKTOP',
  'XDG_RUNTIME_DIR', 'XDG_CONFIG_HOME', 'XDG_DATA_HOME', 'XDG_CACHE_HOME', 'XDG_STATE_HOME',
  'DBUS_SESSION_BUS_ADDRESS', 'ANTIGRAVITY_EXECUTABLE_DATA_DIR',
  'HTTP_PROXY', 'HTTPS_PROXY', 'ALL_PROXY', 'NO_PROXY',
  'http_proxy', 'https_proxy', 'all_proxy', 'no_proxy', 'SSL_CERT_FILE', 'SSL_CERT_DIR',
  'GEMINI_CHAN_DATA_DIR', 'GEMINI_CHAN_AGY_BIN', 'GEMINI_CHAN_DISABLE_AUTOSTART', 'T3_USERDATA_DIR'
]);

const ALLOWED_METHODS = new Set(['GET', 'POST']);
const MAX_PATH_LENGTH = 512;
const MAX_BODY_BYTES = 16 * 1024;
const MAX_CLIPBOARD_LENGTH = 4 * 1024;
const MAX_LOG_LENGTH = 1024;

function isRegularFileNoSymlink(filePath, fsImpl = fs) {
  try {
    const stat = fsImpl.lstatSync(filePath);
    return stat.isFile() && !stat.isSymbolicLink();
  } catch {
    return false;
  }
}

function isStrictAbsolutePath(candidate, platform = process.platform) {
  if (typeof candidate !== 'string' || !candidate.length || /[\r\n\x00]/.test(candidate)) {
    return false;
  }
  if (platform === 'win32') {
    if (candidate.startsWith('\\\\')) return false;
    return path.win32.isAbsolute(candidate) && path.win32.parse(candidate).root.length > 1;
  }
  return path.posix.isAbsolute(candidate);
}

function strictAbsolutePathEntries(rawPath, platform = process.platform) {
  const sep = platform === 'win32' ? ';' : ':';
  return String(rawPath ?? '')
    .split(sep)
    .map(entry => entry.trim().replace(/^"+|"+$/g, ''))
    .filter(entry => isStrictAbsolutePath(entry, platform));
}

function isTrustedNodeCandidate(candidate, { platform = process.platform, fsImpl = fs } = {}) {
  if (!isStrictAbsolutePath(candidate, platform)) return false;
  const p = platform === 'win32' ? path.win32 : path.posix;
  const expectedName = platform === 'win32' ? 'node.exe' : 'node';
  const base = p.basename(candidate);
  if (platform === 'win32' ? base.toLowerCase() !== expectedName : base !== expectedName) {
    return false;
  }
  try {
    if (platform === 'win32') {
      const stat = fsImpl.lstatSync(candidate);
      return stat.isFile() && !stat.isSymbolicLink();
    }
    const resolved = fsImpl.realpathSync(candidate);
    if (!isStrictAbsolutePath(resolved, platform)) return false;
    const stat = fsImpl.statSync(resolved);
    if (!stat.isFile()) return false;
    fsImpl.accessSync(resolved, fsImpl.constants?.X_OK ?? 1);
    return true;
  } catch {
    return false;
  }
}

function resolvePluginDir() {
  return path.join(os.homedir(), '.gemini', 'config', 'plugins', 'gemini-chan');
}

function resolveSidecarDir() {
  return path.join(resolvePluginDir(), 'sidecars', 'gemini_chan');
}

function resolveRuntimeDir(env = process.env, home = os.homedir(), platform = process.platform) {
  const custom = env.GEMINI_CHAN_DATA_DIR;
  if (isStrictAbsolutePath(custom, platform)) {
    return (platform === 'win32' ? path.win32 : path.posix).normalize(custom);
  }
  return (platform === 'win32' ? path.win32 : path.posix).join(home, '.antigravity-gemini-chan');
}

function buildEnhancedPath(baseEnv, platform = process.platform, home = os.homedir(), fsImpl = fs) {
  const p = platform === 'win32' ? path.win32 : path.posix;
  const sep = platform === 'win32' ? ';' : ':';
  const raw = baseEnv.PATH ?? (platform === 'win32' ? baseEnv.Path : '') ?? '';
  const parts = strictAbsolutePathEntries(raw, platform);
  const extras = isStrictAbsolutePath(home, platform)
    ? [
      baseEnv.LOCALAPPDATA && isStrictAbsolutePath(baseEnv.LOCALAPPDATA, platform)
        ? p.join(baseEnv.LOCALAPPDATA, 'agy', 'bin')
        : null,
      p.join(home, '.gemini', 'bin'),
      p.join(home, '.local', 'bin')
    ]
    : [];

  for (const extra of extras) {
    if (extra && isStrictAbsolutePath(extra, platform) && !parts.includes(extra)) {
      try {
        if (fsImpl.statSync(extra).isDirectory()) parts.unshift(extra);
      } catch {}
    }
  }
  return parts.join(sep);
}

function buildSanitizedChildEnv(
  baseEnv,
  { sidecarDataDir, sidecarDir, electronNode = false, platform = process.platform, home = os.homedir(), fsImpl = fs } = {}
) {
  const env = {};
  for (const [key, value] of Object.entries(baseEnv || {})) {
    if (typeof value !== 'string') continue;
    const normalized = platform === 'win32' ? key.toUpperCase() : key;
    if (ALLOWED_CHILD_ENV_KEYS.has(normalized) || ALLOWED_CHILD_ENV_KEYS.has(key) || /^LC_[A-Z_]+$/.test(normalized)) {
      if (platform === 'win32' && normalized === 'PATH') continue;
      env[key] = value;
    }
  }
  env.PATH = buildEnhancedPath(baseEnv || {}, platform, home, fsImpl);
  if (sidecarDataDir) {
    env.ANTIGRAVITY_EXECUTABLE_DATA_DIR = sidecarDataDir;
  }
  if (sidecarDir) {
    env.GEMINI_CHAN_IDE_SIDECAR_DIR = sidecarDir;
  }
  if (electronNode) {
    env.ELECTRON_RUN_AS_NODE = '1';
    env.GEMINI_CHAN_IDE_ELECTRON_FALLBACK = '1';
  } else {
    delete env.ELECTRON_RUN_AS_NODE;
    delete env.GEMINI_CHAN_IDE_ELECTRON_FALLBACK;
  }
  return env;
}

function validateWebviewMessage(msg) {
  if (!msg || typeof msg !== 'object' || typeof msg.type !== 'string') {
    return { valid: false, reason: 'Malformed message envelope' };
  }

  if (msg.type === 'sidecar-fetch') {
    if (!Number.isSafeInteger(msg.id) || msg.id <= 0) {
      return { valid: false, reason: 'Invalid request id' };
    }
    const method = String(msg.method || 'GET').toUpperCase();
    if (!ALLOWED_METHODS.has(method)) {
      return { valid: false, id: msg.id, reason: 'Method not allowed' };
    }
    if (typeof msg.path !== 'string' || !msg.path.startsWith('/') || msg.path.startsWith('//') ||
        msg.path.length > MAX_PATH_LENGTH || /[\r\n\x00]/.test(msg.path)) {
      return { valid: false, id: msg.id, reason: 'Invalid request path' };
    }
    if (msg.body !== undefined && (typeof msg.body !== 'string' || Buffer.byteLength(msg.body, 'utf8') > MAX_BODY_BYTES)) {
      return { valid: false, id: msg.id, reason: 'Request body exceeds limit' };
    }
    return { valid: true, type: 'sidecar-fetch', id: msg.id, method, path: msg.path, body: msg.body };
  }

  if (msg.type === 'clipboard-write') {
    if (!Number.isSafeInteger(msg.id) || msg.id <= 0) {
      return { valid: false, reason: 'Invalid clipboard request id' };
    }
    if (typeof msg.text !== 'string' || msg.text.length > MAX_CLIPBOARD_LENGTH) {
      return { valid: false, id: msg.id, reason: 'Clipboard payload exceeds limit' };
    }
    return { valid: true, type: 'clipboard-write', id: msg.id, text: msg.text };
  }

  if (msg.type === 'webview-log') {
    const level = msg.level === 'error' ? 'error' : 'info';
    const clean = String(msg.message ?? '').replace(/[\r\n\x00]+/g, ' ').slice(0, MAX_LOG_LENGTH);
    return { valid: true, type: 'webview-log', level, message: clean };
  }

  return { valid: false, reason: 'Unknown message type' };
}

function resolveNodeExecutable(
  output,
  {
    env = process.env,
    platform = process.platform,
    home = os.homedir(),
    fsImpl = fs,
    runProbe = spawnSync,
    fallbackExecPath = process.execPath
  } = {}
) {
  const p = platform === 'win32' ? path.win32 : path.posix;
  const nodeName = platform === 'win32' ? 'node.exe' : 'node';
  const candidates = [];

  const runtimeDir = resolveRuntimeDir(env, home, platform);
  const savedNodePath = p.join(runtimeDir, 'node-path');
  if (isRegularFileNoSymlink(savedNodePath, fsImpl)) {
    try {
      const recorded = fsImpl.readFileSync(savedNodePath, 'utf8').trim();
      if (!/[\r\n]/.test(recorded) && isStrictAbsolutePath(recorded, platform)) {
        candidates.push(recorded);
      }
    } catch {}
  }

  if (platform === 'win32') {
    const programFiles = env.ProgramFiles || env.PROGRAMFILES || 'C:\\Program Files';
    if (isStrictAbsolutePath(programFiles, 'win32')) {
      candidates.push(p.join(programFiles, 'nodejs', 'node.exe'));
    }
  } else {
    candidates.push('/opt/homebrew/bin/node', '/usr/local/bin/node', '/usr/bin/node');
  }

  const rawPath = env.PATH ?? (platform === 'win32' ? env.Path : '') ?? '';
  for (const dir of strictAbsolutePathEntries(rawPath, platform)) {
    candidates.push(p.join(dir, nodeName));
  }

  const probeEnv = buildSanitizedChildEnv(env, { platform, home, fsImpl });

  for (const bin of new Set(candidates)) {
    if (!isTrustedNodeCandidate(bin, { platform, fsImpl })) continue;
    try {
      const check = runProbe(bin, ['-p', 'process.versions.node'], {
        env: probeEnv,
        encoding: 'utf8',
        shell: false,
        windowsHide: true,
        timeout: 3000
      });
      if (check && check.status === 0 && typeof check.stdout === 'string') {
        const version = check.stdout.trim();
        if (/^\d+\.\d+\.\d+/.test(version)) {
          const [major, minor] = version.split('.').map(Number);
          if (major > 22 || (major === 22 && minor >= 12)) {
            return { executable: bin, electronNode: false };
          }
        }
      }
    } catch {}
  }

  output?.appendLine?.('[Gemini-chan IDE] System Node >=22.12 not found; falling back to ELECTRON_RUN_AS_NODE.');
  return { executable: fallbackExecPath, electronNode: true };
}

function escapeInlineStyle(css) {
  return String(css).replace(/<\/style/gi, '<\\/style');
}

function escapeInlineScript(js) {
  return String(js).replace(/<\/script/gi, '<\\/script');
}

function isPidAlive(pid) {
  if (!Number.isSafeInteger(pid) || pid <= 1) return false;
  try {
    process.kill(pid, 0);
    return true;
  } catch (err) {
    return err?.code === 'EPERM';
  }
}

class IdeDaemonClient {
  constructor(extensionPath, output, options = {}) {
    this.extensionPath = extensionPath;
    this.output = output;
    this.options = options;
    this.windowId = randomUUID();
    this.socket = null;
    this.connectPromise = null;
    this.nextId = 1;
    this.pending = new Map();
    this.disposed = false;
    this.daemonPid = null;
  }

  _runtimeDir() {
    return this.options.runtimeDir || resolveRuntimeDir();
  }

  _sidecarDir() {
    return this.options.sidecarDir || resolveSidecarDir();
  }

  _daemonInfoPath() {
    return path.join(this._runtimeDir(), 'ide-daemon.json');
  }

  _readDaemonInfo() {
    const infoPath = this._daemonInfoPath();
    if (!isRegularFileNoSymlink(infoPath)) return null;
    try {
      const parsed = JSON.parse(fs.readFileSync(infoPath, 'utf8'));
      if (!Number.isSafeInteger(parsed?.pid) || !isPidAlive(parsed.pid)) return null;
      if (typeof parsed.endpoint !== 'string' || !parsed.endpoint.length) return null;
      if (typeof parsed.token !== 'string' || parsed.token.length < 32) return null;
      return parsed;
    } catch {
      return null;
    }
  }

  async ensureConnected() {
    if (this.disposed) throw new Error('IDE daemon client is disposed.');
    if (this.connectPromise) {
      if (!this.socket || !this.socket.destroyed) {
        return this.connectPromise;
      }
      this.connectPromise = null;
    }
    const attempt = this._connectOrSpawn().catch((err) => {
      if (this.connectPromise === attempt) {
        this.connectPromise = null;
      }
      throw err;
    });
    this.connectPromise = attempt;
    return attempt;
  }

  async _connectOrSpawn() {
    const existing = this._readDaemonInfo();
    if (existing) {
      try {
        await this._attachSocket(existing);
        return;
      } catch {
        // Stale daemon record; spawn a fresh shared daemon below.
      }
    }

    const sidecarDir = this._sidecarDir();
    const mainScript = path.join(sidecarDir, 'main.mjs');
    if (!fs.existsSync(mainScript)) {
      throw new Error(`Gemini-chan plugin not found at ${mainScript}`);
    }

    const daemonScript = path.join(this.extensionPath, 'runtime', 'ide-daemon.mjs');
    const { executable, electronNode } = this.options.nodeOverride || resolveNodeExecutable(this.output);
    const sidecarDataDir = this.options.sidecarDataDir || path.join(
      os.homedir(),
      '.gemini',
      'antigravity',
      'sidecar_data',
      'gemini-chan',
      'gemini_chan',
      'data'
    );
    try { fs.mkdirSync(sidecarDataDir, { recursive: true }); } catch {}

    const baseEnv = {
      ...process.env,
      ...(this.options.runtimeDir ? { GEMINI_CHAN_DATA_DIR: this.options.runtimeDir } : {})
    };
    const env = buildSanitizedChildEnv(baseEnv, {
      sidecarDataDir,
      sidecarDir,
      electronNode
    });
    if (this.options.graceMs) {
      env.GEMINI_CHAN_IDE_GRACE_MS = String(this.options.graceMs);
    }

    this.output?.appendLine?.(`[Gemini-chan IDE] Starting shared IDE daemon with ${executable}`);
    const child = spawn(
      executable,
      ['--disable-warning=ExperimentalWarning', daemonScript],
      {
        cwd: sidecarDir,
        env,
        detached: true,
        shell: false,
        windowsHide: true,
        stdio: 'ignore'
      }
    );
    child.unref();

    const deadline = Date.now() + 8000;
    let lastError;
    while (Date.now() < deadline && !this.disposed) {
      const info = this._readDaemonInfo();
      if (info) {
        try {
          await this._attachSocket(info);
          return;
        } catch (err) {
          lastError = err;
        }
      }
      await new Promise(r => setTimeout(r, 80));
    }
    throw lastError || new Error('Timed out waiting for shared Gemini-chan IDE daemon.');
  }

  _attachSocket(info) {
    this._closeSocket();
    return new Promise((resolve, reject) => {
      let settled = false;
      let pendingChunks = [];
      const socket = net.createConnection(info.endpoint);
      this.socket = socket;

      const timer = setTimeout(() => {
        if (!settled) {
          settled = true;
          socket.destroy();
          reject(new Error('Daemon handshake timed out'));
        }
      }, 4000);

      socket.setEncoding('utf8');
      socket.once('connect', () => {
        socket.write(JSON.stringify({
          type: 'hello',
          token: info.token,
          clientPid: this.options.clientPid ?? process.pid,
          windowId: this.windowId
        }) + '\n');
      });

      socket.on('data', (chunk) => {
        if (chunk.indexOf('\n') < 0) {
          pendingChunks.push(chunk);
          return;
        }
        const combined = pendingChunks.length > 0 ? pendingChunks.join('') + chunk : chunk;
        pendingChunks = [];
        const lines = combined.split('\n');
        const remainder = lines.pop();
        if (remainder) {
          pendingChunks.push(remainder);
        }

        for (const line of lines) {
          if (!line.trim()) continue;
          let msg;
          try {
            msg = JSON.parse(line);
          } catch {
            continue;
          }

          if (msg?.type === 'hello-ok') {
            if (!settled) {
              settled = true;
              clearTimeout(timer);
              this.daemonPid = msg.daemonPid;
              this.output?.appendLine?.(`[Gemini-chan IDE] Attached to shared daemon (pid=${msg.daemonPid}).`);
              resolve();
            }
            continue;
          }

          if (msg?.type === 'sidecar-response' || msg?.type === 'reload-ok' || msg?.type === 'reload-error' || msg?.type === 'pong') {
            const entry = this.pending.get(msg.id);
            if (!entry) continue;
            this.pending.delete(msg.id);
            clearTimeout(entry.timer);
            if (msg.error || msg.type === 'reload-error') {
              entry.reject(new Error(msg.error || 'Daemon command failed'));
            } else {
              entry.resolve(msg);
            }
          }
        }
      });

      const onDisconnect = (err) => {
        clearTimeout(timer);
        const reason = err instanceof Error ? err.message : 'Daemon connection closed';
        if (this.socket === socket) {
          this.socket = null;
          this.connectPromise = null;
        }
        for (const [reqId, entry] of this.pending) {
          if (!entry.socket || entry.socket === socket) {
            clearTimeout(entry.timer);
            this.pending.delete(reqId);
            entry.reject(new Error(reason));
          }
        }
        if (!settled) {
          settled = true;
          reject(new Error(reason));
        }
      };

      socket.once('error', onDisconnect);
      socket.once('close', () => onDisconnect(new Error('Daemon socket closed')));
    });
  }

  async _sendRpc(payload, timeoutMs = 15000) {
    await this.ensureConnected();
    const sock = this.socket;
    if (!sock || sock.destroyed) {
      throw new Error('Daemon socket disconnected');
    }
    const id = this.nextId++;
    return new Promise((resolve, reject) => {
      const timer = setTimeout(() => {
        this.pending.delete(id);
        reject(new Error(`Daemon RPC timed out (${payload.type})`));
      }, timeoutMs);
      this.pending.set(id, { resolve, reject, timer, socket: sock });
      sock.write(JSON.stringify({ ...payload, id }) + '\n');
    });
  }

  async request(method, requestPath, body) {
    const timeoutMs = (requestPath === '/api/quota/refresh' || requestPath === '/api/updates/check') ? 65000 : 15000;
    const beforeSocket = this.socket;
    try {
      return await this._sendRpc({
        type: 'sidecar-request',
        method,
        path: requestPath,
        body
      }, timeoutMs);
    } catch (firstErr) {
      if (this.disposed) throw firstErr;
      if (beforeSocket && this.socket === beforeSocket) {
        this._closeSocket();
      }
      return this._sendRpc({
        type: 'sidecar-request',
        method,
        path: requestPath,
        body
      }, timeoutMs);
    }
  }

  async reloadSidecar() {
    await this._sendRpc({ type: 'reload-sidecar' }, 10000);
  }

  _closeSocket() {
    const sock = this.socket;
    this.socket = null;
    this.connectPromise = null;
    for (const [, entry] of this.pending) {
      clearTimeout(entry.timer);
      entry.reject(new Error('Client disconnected'));
    }
    this.pending.clear();
    if (sock && !sock.destroyed) {
      try { sock.end(); } catch {}
      try { sock.destroy(); } catch {}
    }
  }

  dispose() {
    this.disposed = true;
    this._closeSocket();
  }
}

function assembleWebviewHtml({ rawHtml, stylesSource, preloadSource, appBundleSource, cspSource, nonce }) {
  const csp = [
    "default-src 'none'",
    `style-src ${cspSource} 'unsafe-inline'`,
    `script-src 'nonce-${nonce}' ${cspSource}`,
    `img-src ${cspSource} blob: data:`,
    `media-src ${cspSource} blob: data:`,
    `font-src ${cspSource} data:`
  ].join('; ');

  const themeBridgeCss = `
    :root {
      --background: var(--vscode-sideBar-background, #f5f7fb);
      --foreground: var(--vscode-sideBar-foreground, #1d2534);
      --card: var(--vscode-editorWidget-background, var(--background));
      --border: var(--vscode-sideBarSectionHeader-border, var(--vscode-panel-border));
      --muted-foreground: var(--vscode-descriptionForeground);
      --ring: var(--vscode-focusBorder);
    }
    :root[data-theme="dark"] {
      --background: var(--vscode-sideBar-background, #191f2b);
      --foreground: var(--vscode-sideBar-foreground, #e4ebf7);
    }
  `;

  return rawHtml
    .replace(
      '<meta charset="utf-8">',
      () => `<meta charset="utf-8">\n  <meta http-equiv="Content-Security-Policy" content="${csp}">`
    )
    .replace(
      '<link rel="stylesheet" href="/styles.css">',
      () => `<style nonce="${nonce}">${escapeInlineStyle(themeBridgeCss)}\n${escapeInlineStyle(stylesSource)}</style>`
    )
    .replace(
      '<script src="/preload.js"></script>',
      () => `<script nonce="${nonce}">\n${escapeInlineScript(preloadSource)}\n</script>`
    )
    .replace(
      '<script src="/app.js"></script>',
      () => `<script nonce="${nonce}">\n${escapeInlineScript(appBundleSource)}\n</script>`
    );
}

class GeminiChanSidebarProvider {
  constructor(vscodeApi, context, bridge, output) {
    this.vscode = vscodeApi;
    this.context = context;
    this.bridge = bridge;
    this.output = output;
    this.currentView = null;
  }

  async resolveWebviewView(webviewView) {
    this.currentView = webviewView;
    const pluginDir = resolvePluginDir();

    webviewView.webview.options = {
      enableScripts: true,
      localResourceRoots: [
        this.context.extensionUri,
        this.vscode.Uri.file(pluginDir)
      ]
    };

    webviewView.webview.onDidReceiveMessage(async (rawMsg) => {
      const checked = validateWebviewMessage(rawMsg);
      if (!checked.valid) {
        if (checked.id) {
          const replyType = rawMsg?.type === 'clipboard-write'
            ? 'clipboard-write-response'
            : 'sidecar-fetch-response';
          await webviewView.webview.postMessage({
            type: replyType,
            id: checked.id,
            error: checked.reason
          });
        }
        return;
      }

      if (checked.type === 'webview-log') {
        this.output.appendLine(`[webview:${checked.level}] ${checked.message}`);
        return;
      }

      if (checked.type === 'sidecar-fetch') {
        try {
          const reply = await this.bridge.request(checked.method, checked.path, checked.body);
          await webviewView.webview.postMessage({
            type: 'sidecar-fetch-response',
            id: checked.id,
            status: reply.status,
            headers: reply.headers,
            bodyBase64: reply.bodyBase64
          });
        } catch {
          await webviewView.webview.postMessage({
            type: 'sidecar-fetch-response',
            id: checked.id,
            error: 'Sidecar bridge request failed'
          });
        }
        return;
      }

      if (checked.type === 'clipboard-write') {
        try {
          await this.vscode.env.clipboard.writeText(checked.text);
          await webviewView.webview.postMessage({
            type: 'clipboard-write-response',
            id: checked.id
          });
        } catch {
          await webviewView.webview.postMessage({
            type: 'clipboard-write-response',
            id: checked.id,
            error: 'Clipboard write failed'
          });
        }
      }
    });

    await this.renderView(webviewView);
  }

  async renderView(webviewView) {
    try {
      const [indexReply, stylesReply, bundleReply] = await Promise.all([
        this.bridge.request('GET', '/'),
        this.bridge.request('GET', '/styles.css'),
        this.bridge.request('GET', '/app.js')
      ]);

      if (indexReply.status !== 200 || stylesReply.status !== 200 || bundleReply.status !== 200) {
        throw new Error(
          `Failed to load Gemini-chan assets (index=${indexReply.status}, styles=${stylesReply.status}, app=${bundleReply.status})`
        );
      }

      const rawHtml = Buffer.from(indexReply.bodyBase64, 'base64').toString('utf8');
      const stylesSource = Buffer.from(stylesReply.bodyBase64, 'base64').toString('utf8');
      const appBundleSource = Buffer.from(bundleReply.bodyBase64, 'base64').toString('utf8');
      const preloadPath = path.join(this.context.extensionPath, 'webview', 'preload.js');
      const preloadSource = fs.readFileSync(preloadPath, 'utf8');

      const nonce = randomBytes(18).toString('base64url');
      webviewView.webview.html = assembleWebviewHtml({
        rawHtml,
        stylesSource,
        preloadSource,
        appBundleSource,
        cspSource: webviewView.webview.cspSource,
        nonce
      });
    } catch (error) {
      const message = error instanceof Error ? error.message : String(error);
      this.output.appendLine(`[Gemini-chan IDE] Render error: ${message}`);
      webviewView.webview.html = this._errorHtml();
    }
  }

  async reload() {
    try {
      await this.bridge.reloadSidecar();
    } catch {}
    if (this.currentView) {
      await this.renderView(this.currentView);
    }
  }

  _errorHtml() {
    return `<!doctype html>
<html lang="en">
<head><meta charset="utf-8"><style>
  body { font: 13px/1.5 system-ui, sans-serif; padding: 16px; color: var(--vscode-sideBar-foreground); background: var(--vscode-sideBar-background); }
  .card { border: 1px solid var(--vscode-panel-border, #444); border-radius: 10px; padding: 12px; }
</style></head>
<body>
  <div class="card">
    <strong>Gemini-chan Sidebar could not start</strong>
    <p>Ensure the Gemini-chan plugin is installed under <code>~/.gemini/config/plugins/gemini-chan</code> and click the refresh icon above.</p>
  </div>
</body>
</html>`;
  }
}

let activeClient = null;

function activate(context) {
  const vscode = require('vscode');
  const output = vscode.window.createOutputChannel('Gemini-chan IDE');
  const client = new IdeDaemonClient(context.extensionPath, output);
  activeClient = client;
  const provider = new GeminiChanSidebarProvider(vscode, context, client, output);

  const statusItem = vscode.window.createStatusBarItem(vscode.StatusBarAlignment.Right, 98);
  statusItem.text = '$(sparkle) Gemini-chan';
  statusItem.tooltip = 'Open Gemini-chan Sidebar Panel';
  statusItem.command = 'gemini-chan-ide.openPanel';
  statusItem.show();

  context.subscriptions.push(
    output,
    statusItem,
    { dispose: () => client.dispose() },
    vscode.window.registerWebviewViewProvider('geminiChanSidebar', provider, {
      webviewOptions: { retainContextWhenHidden: true }
    }),
    vscode.commands.registerCommand('gemini-chan-ide.openPanel', async () => {
      await vscode.commands.executeCommand('geminiChanSidebar.focus');
    }),
    vscode.commands.registerCommand('gemini-chan-ide.restartSidecar', async () => {
      await provider.reload();
    })
  );
}

function deactivate() {
  if (activeClient) {
    activeClient.dispose();
    activeClient = null;
  }
}

module.exports = {
  activate,
  deactivate,
  IdeDaemonClient,
  assembleWebviewHtml,
  buildSanitizedChildEnv,
  isStrictAbsolutePath,
  isTrustedNodeCandidate,
  resolveNodeExecutable,
  strictAbsolutePathEntries,
  validateWebviewMessage
};
