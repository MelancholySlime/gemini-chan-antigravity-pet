(() => {
  'use strict';

  const vscode = typeof acquireVsCodeApi === 'function' ? acquireVsCodeApi() : null;
  let nextId = 1;
  const pendingRequests = new Map();
  const pendingClipboard = new Map();

  function reportLog(level, message) {
    if (!vscode) return;
    try {
      vscode.postMessage({
        type: 'webview-log',
        level,
        message: String(message ?? '')
      });
    } catch {}
  }

  window.addEventListener('error', (event) => {
    reportLog('error', `${event.message || 'Uncaught error'} (${event.filename || 'inline'}:${event.lineno || 0})`);
  });

  window.addEventListener('unhandledrejection', (event) => {
    const reason = event.reason instanceof Error ? event.reason.stack || event.reason.message : String(event.reason);
    reportLog('error', `Unhandled rejection: ${reason}`);
  });

  function syncTheme() {
    const body = document.body;
    if (!body) {
      document.documentElement.dataset.theme = 'dark';
      return;
    }
    const isLight = body.classList.contains('vscode-light') ||
      body.classList.contains('vscode-high-contrast-light');
    document.documentElement.dataset.theme = isLight ? 'light' : 'dark';
  }

  syncTheme();
  if (document.readyState === 'loading') {
    document.addEventListener('DOMContentLoaded', () => {
      syncTheme();
      if (document.body) {
        const observer = new MutationObserver(syncTheme);
        observer.observe(document.body, { attributes: true, attributeFilter: ['class'] });
      }
    }, { once: true });
  } else if (document.body) {
    const observer = new MutationObserver(syncTheme);
    observer.observe(document.body, { attributes: true, attributeFilter: ['class'] });
  }

  function decodeBase64ToBytes(base64) {
    if (!base64) return new Uint8Array(0);
    if (typeof Uint8Array.fromBase64 === 'function') {
      try {
        return Uint8Array.fromBase64(base64);
      } catch {}
    }
    const binary = atob(base64);
    const len = binary.length;
    const bytes = new Uint8Array(len);
    for (let i = 0; i < len; i++) {
      bytes[i] = binary.charCodeAt(i);
    }
    return bytes;
  }

  window.addEventListener('message', (event) => {
    const msg = event.data;
    if (!msg || typeof msg !== 'object') return;

    if (msg.type === 'sidecar-fetch-response') {
      const entry = pendingRequests.get(msg.id);
      if (!entry) return;
      pendingRequests.delete(msg.id);
      entry.cleanup();

      if (msg.error) {
        entry.reject(new TypeError(msg.error));
        return;
      }

      const bytes = decodeBase64ToBytes(msg.bodyBase64);
      const headers = new Headers(msg.headers || {});
      entry.resolve(new Response(bytes, {
        status: Number.isInteger(msg.status) ? msg.status : 200,
        headers
      }));
      return;
    }

    if (msg.type === 'clipboard-write-response') {
      const entry = pendingClipboard.get(msg.id);
      if (!entry) return;
      pendingClipboard.delete(msg.id);
      if (msg.error) entry.reject(new Error(msg.error));
      else entry.resolve();
    }
  });

  function createAbortError() {
    return new DOMException('The operation was aborted.', 'AbortError');
  }

  async function sidecarFetch(requestPath, init = {}) {
    if (!vscode) {
      throw new TypeError('VS Code webview API unavailable');
    }
    const signal = init && init.signal;
    if (signal && signal.aborted) {
      throw createAbortError();
    }

    const id = nextId++;
    const method = (init && init.method ? String(init.method) : 'GET').toUpperCase();
    const body = init && typeof init.body === 'string' ? init.body : undefined;

    return new Promise((resolve, reject) => {
      const onAbort = () => {
        if (!pendingRequests.has(id)) return;
        pendingRequests.delete(id);
        cleanup();
        reject(createAbortError());
      };

      const cleanup = () => {
        if (signal && typeof signal.removeEventListener === 'function') {
          signal.removeEventListener('abort', onAbort);
        }
      };

      if (signal && typeof signal.addEventListener === 'function') {
        signal.addEventListener('abort', onAbort, { once: true });
      }

      pendingRequests.set(id, { resolve, reject, cleanup });
      vscode.postMessage({
        type: 'sidecar-fetch',
        id,
        path: String(requestPath),
        method,
        body
      });
    });
  }

  function writeClipboardViaHost(text) {
    if (!vscode) return Promise.reject(new Error('Clipboard unavailable'));
    const id = nextId++;
    return new Promise((resolve, reject) => {
      pendingClipboard.set(id, { resolve, reject });
      vscode.postMessage({
        type: 'clipboard-write',
        id,
        text: String(text ?? '')
      });
    });
  }

  const nativeWriteText = navigator.clipboard && typeof navigator.clipboard.writeText === 'function'
    ? navigator.clipboard.writeText.bind(navigator.clipboard)
    : null;

  const bridgedWriteText = async (text) => {
    try {
      await writeClipboardViaHost(text);
    } catch (hostError) {
      if (nativeWriteText) {
        return nativeWriteText(text);
      }
      throw hostError;
    }
  };

  try {
    if (navigator.clipboard) {
      Object.defineProperty(navigator.clipboard, 'writeText', {
        configurable: true,
        value: bridgedWriteText
      });
    } else {
      Object.defineProperty(navigator, 'clipboard', {
        configurable: true,
        value: { writeText: bridgedWriteText }
      });
    }
  } catch {
    // Fallback input selection in app.js remains intact.
  }

  window.sidecar = {
    fetch: sidecarFetch
  };
  reportLog('info', 'Preload initialized.');
})();
