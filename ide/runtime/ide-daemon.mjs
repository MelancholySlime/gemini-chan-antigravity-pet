import { spawn } from 'node:child_process';
import { createHash, randomBytes, timingSafeEqual } from 'node:crypto';
import {
  chmodSync, closeSync, existsSync, lstatSync, mkdirSync, openSync,
  readFileSync, renameSync, unlinkSync, writeFileSync
} from 'node:fs';
import net from 'node:net';
import { homedir } from 'node:os';
import { dirname, isAbsolute, join, normalize, parse, sep } from 'node:path';
import { fileURLToPath, pathToFileURL } from 'node:url';

const runtimeRoot = dirname(fileURLToPath(import.meta.url));
const loaderUrl = pathToFileURL(join(runtimeRoot, 'register-loader.mjs')).href;

function resolveRuntimeDir() {
  const custom = process.env.GEMINI_CHAN_DATA_DIR;
  const abs = typeof custom === 'string' && isAbsolute(custom) &&
    (sep !== '\\' || parse(custom).root.length > 1);
  return abs ? normalize(custom) : join(homedir(), '.antigravity-gemini-chan');
}

function readJson(filePath) {
  try {
    return JSON.parse(readFileSync(filePath, 'utf8'));
  } catch {
    return null;
  }
}

function writeAtomic0600(filePath, content) {
  mkdirSync(dirname(filePath), { recursive: true, mode: 0o700 });
  const tmp = `${filePath}.${process.pid}.${Date.now()}.tmp`;
  const fd = openSync(tmp, 'wx', 0o600);
  try {
    writeFileSync(fd, content);
  } finally {
    closeSync(fd);
  }
  renameSync(tmp, filePath);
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

function computeEndpoint(dataDir) {
  const digest = createHash('sha256').update(dataDir).digest('hex').slice(0, 16);
  if (process.platform === 'win32') {
    return `\\\\.\\pipe\\gemini-chan-ide-${digest}`;
  }
  return join(dataDir, 'ide-daemon.sock');
}

const dataDir = resolveRuntimeDir();
const sidecarDir = process.env.GEMINI_CHAN_IDE_SIDECAR_DIR ||
  join(homedir(), '.gemini', 'config', 'plugins', 'gemini-chan', 'sidecars', 'gemini_chan');
const mainScript = join(sidecarDir, 'main.mjs');
const daemonInfoPath = join(dataDir, 'ide-daemon.json');
const daemonLockPath = join(dataDir, 'ide-daemon.lock');
const desktopPidPath = join(dataDir, 'desktop-pet.pid');
const desktopHostPath = join(dataDir, 'desktop-host.json');
const activeConvPath = join(dataDir, 'active-conversation.json');
const hookStatePath = join(dataDir, 'state.json');

const idleGraceMs = Number(process.env.GEMINI_CHAN_IDE_GRACE_MS) || 3500;
const endpoint = computeEndpoint(dataDir);
const token = randomBytes(32).toString('hex');
const tokenBuf = Buffer.from(token, 'utf8');

function validToken(candidate) {
  if (typeof candidate !== 'string') return false;
  const buf = Buffer.from(candidate, 'utf8');
  return buf.length === tokenBuf.length && timingSafeEqual(buf, tokenBuf);
}

function isLiveDesktopPet() {
  const inst = readJson(desktopPidPath);
  if (!inst || !isPidAlive(inst.pid)) return false;
  const age = Date.now() - inst.heartbeatAt;
  return Number.isSafeInteger(inst.heartbeatAt) && age >= 0 && age <= 12_000;
}

function isOwnDesktopHost() {
  const rec = readJson(desktopHostPath);
  return rec?.hostPid === process.pid;
}

function hasOtherActiveSurface(closedAt) {
  const now = Date.now();
  const active = readJson(activeConvPath);
  if (active && Number.isFinite(active.updatedAt) && active.updatedAt > closedAt && now - active.updatedAt < 6000) {
    return true;
  }
  const state = readJson(hookStatePath);
  const sessions = state?.sessions ? Object.values(state.sessions) : [];
  return sessions.some(s => Number.isFinite(s?.updatedAt) && s.updatedAt > closedAt && now - s.updatedAt < 15_000);
}

// Acquire single-instance daemon lock
mkdirSync(dataDir, { recursive: true, mode: 0o700 });
try {
  const existing = readJson(daemonInfoPath);
  if (existing && existing.pid !== process.pid && isPidAlive(existing.pid)) {
    process.exit(0);
  }
} catch {}

let lockFd = null;
try {
  lockFd = openSync(daemonLockPath, 'wx', 0o600);
  writeFileSync(lockFd, `${process.pid}:${Date.now()}`);
  closeSync(lockFd);
  lockFd = 'owned';
} catch {
  const stale = readFileSync(daemonLockPath, 'utf8').split(':')[0];
  if (!isPidAlive(Number(stale))) {
    try { unlinkSync(daemonLockPath); } catch {}
    try {
      const fd2 = openSync(daemonLockPath, 'wx', 0o600);
      writeFileSync(fd2, `${process.pid}:${Date.now()}`);
      closeSync(fd2);
      lockFd = 'owned';
    } catch {
      process.exit(0);
    }
  } else {
    process.exit(0);
  }
}

if (process.platform !== 'win32' && existsSync(endpoint)) {
  try {
    if (lstatSync(endpoint).isSocket()) unlinkSync(endpoint);
  } catch {}
}

let sidecarChild = null;
let sidecarReady = null;
let nextSidecarReqId = 1;
const pendingSidecar = new Map();
const clients = new Map();
let graceTimer = null;
let guardianTimer = null;
let daemonTouchedDesktop = false;
let shuttingDown = false;

function stopSidecarChild() {
  const child = sidecarChild;
  sidecarChild = null;
  sidecarReady = null;
  for (const [, entry] of pendingSidecar) {
    clearTimeout(entry.timer);
    entry.reject(new Error('Sidecar stopped'));
  }
  pendingSidecar.clear();
  if (child) {
    try { if (child.connected) child.disconnect(); } catch {}
    try { child.kill(); } catch {}
  }
}

function ensureSidecarChild() {
  if (sidecarChild && sidecarChild.connected && sidecarReady) {
    return sidecarReady;
  }
  stopSidecarChild();
  if (!existsSync(mainScript)) {
    return Promise.reject(new Error(`Gemini-chan main.mjs not found at ${mainScript}`));
  }

  const child = spawn(
    process.execPath,
    ['--disable-warning=ExperimentalWarning', '--import', loaderUrl, mainScript],
    {
      cwd: sidecarDir,
      env: process.env,
      shell: false,
      windowsHide: true,
      stdio: ['ignore', 'pipe', 'pipe', 'ipc']
    }
  );
  sidecarChild = child;

  sidecarReady = new Promise((resolve, reject) => {
    let settled = false;
    const timer = setTimeout(() => {
      if (!settled) {
        settled = true;
        stopSidecarChild();
        reject(new Error('Sidecar child startup timed out'));
      }
    }, 10000);

    child.on('message', (msg) => {
      if (!msg || typeof msg !== 'object') return;
      if (msg.type === 'sidecar-ready') {
        if (!settled) {
          settled = true;
          clearTimeout(timer);
          resolve();
        }
        return;
      }
      if (msg.type === 'sidecar-response') {
        const entry = pendingSidecar.get(msg.id);
        if (!entry) return;
        pendingSidecar.delete(msg.id);
        clearTimeout(entry.timer);
        entry.resolve(msg);
      }
    });

    child.once('exit', (code, signal) => {
      clearTimeout(timer);
      if (sidecarChild === child) {
        sidecarChild = null;
        sidecarReady = null;
      }
      const err = new Error(`Sidecar child exited (${signal ?? code})`);
      for (const [, entry] of pendingSidecar) {
        clearTimeout(entry.timer);
        entry.reject(err);
      }
      pendingSidecar.clear();
      if (!settled) {
        settled = true;
        reject(err);
      }
    });

    child.once('error', (err) => {
      clearTimeout(timer);
      if (!settled) {
        settled = true;
        reject(err);
      }
    });
  });

  return sidecarReady;
}

async function forwardToSidecar(method, reqPath, body) {
  if (reqPath === '/api/desktop-pet/toggle' || reqPath === '/api/desktop-pet/toy' ||
      reqPath === '/api/presentation' || reqPath === '/api/context/visibility') {
    daemonTouchedDesktop = true;
  }
  await ensureSidecarChild();
  if (!sidecarChild || !sidecarChild.connected) {
    throw new Error('Sidecar child unavailable');
  }
  const timeoutMs = (reqPath === '/api/quota/refresh' || reqPath === '/api/updates/check') ? 65000 : 15000;
  const id = nextSidecarReqId++;
  return new Promise((resolve, reject) => {
    const timer = setTimeout(() => {
      pendingSidecar.delete(id);
      reject(new Error(`Sidecar request timed out: ${method} ${reqPath}`));
    }, timeoutMs);
    pendingSidecar.set(id, { resolve, reject, timer });
    sidecarChild.send({
      type: 'sidecar-request',
      id,
      method,
      path: reqPath,
      body
    });
  });
}

function cleanupAndExit() {
  if (shuttingDown) return;
  shuttingDown = true;
  clearTimeout(graceTimer);
  clearInterval(guardianTimer);
  clearInterval(livenessTimer);
  stopSidecarChild();
  try { server.close(); } catch {}
  try {
    const info = readJson(daemonInfoPath);
    if (info?.pid === process.pid) unlinkSync(daemonInfoPath);
  } catch {}
  if (lockFd === 'owned') {
    try { unlinkSync(daemonLockPath); } catch {}
  }
  if (process.platform !== 'win32') {
    try {
      if (existsSync(endpoint) && lstatSync(endpoint).isSocket()) unlinkSync(endpoint);
    } catch {}
  }
  process.exit(0);
}

function scheduleIdleCheck() {
  if (clients.size > 0) {
    clearTimeout(graceTimer);
    graceTimer = null;
    clearInterval(guardianTimer);
    guardianTimer = null;
    return;
  }
  if (graceTimer || guardianTimer) return;
  const closedAt = Date.now();
  graceTimer = setTimeout(() => {
    graceTimer = null;
    if (clients.size > 0) return;
    stopSidecarChild();

    if ((daemonTouchedDesktop || isOwnDesktopHost()) && isLiveDesktopPet() && hasOtherActiveSurface(closedAt)) {
      guardianTimer = setInterval(() => {
        if (clients.size > 0) {
          clearInterval(guardianTimer);
          guardianTimer = null;
          return;
        }
        if (!isLiveDesktopPet() || !hasOtherActiveSurface(closedAt)) {
          cleanupAndExit();
        }
      }, 4000);
      return;
    }

    cleanupAndExit();
  }, idleGraceMs);
}

function sendJson(socket, obj) {
  if (!socket.destroyed && socket.writable) {
    socket.write(JSON.stringify(obj) + '\n');
  }
}

const server = net.createServer((socket) => {
  let authed = false;
  let buffer = '';

  const authTimeout = setTimeout(() => {
    if (!authed) socket.destroy();
  }, 3000);

  socket.setEncoding('utf8');
  socket.on('data', (chunk) => {
    buffer += chunk;
    if (buffer.length > 256 * 1024) {
      socket.destroy();
      return;
    }
    let idx;
    while ((idx = buffer.indexOf('\n')) >= 0) {
      const line = buffer.slice(0, idx);
      buffer = buffer.slice(idx + 1);
      if (!line.trim()) continue;
      let msg;
      try {
        msg = JSON.parse(line);
      } catch {
        socket.destroy();
        return;
      }

      if (!authed) {
        if (msg?.type !== 'hello' || !validToken(msg.token)) {
          socket.destroy();
          return;
        }
        authed = true;
        clearTimeout(authTimeout);
        clients.set(socket, {
          clientPid: Number.isSafeInteger(msg.clientPid) ? msg.clientPid : null,
          windowId: typeof msg.windowId === 'string' ? msg.windowId.slice(0, 64) : ''
        });
        scheduleIdleCheck();
        sendJson(socket, {
          type: 'hello-ok',
          daemonPid: process.pid
        });
        continue;
      }

      if (msg?.type === 'ping') {
        sendJson(socket, {
          type: 'pong',
          id: msg.id,
          daemonPid: process.pid,
          activeClients: clients.size
        });
        continue;
      }

      if (msg?.type === 'reload-sidecar') {
        stopSidecarChild();
        ensureSidecarChild()
          .then(() => sendJson(socket, { type: 'reload-ok', id: msg.id }))
          .catch(err => sendJson(socket, { type: 'reload-error', id: msg.id, error: err.message }));
        continue;
      }

      if (msg?.type === 'sidecar-request') {
        forwardToSidecar(msg.method, msg.path, msg.body)
          .then(reply => sendJson(socket, {
            type: 'sidecar-response',
            id: msg.id,
            status: reply.status,
            headers: reply.headers,
            bodyBase64: reply.bodyBase64
          }))
          .catch(err => sendJson(socket, {
            type: 'sidecar-response',
            id: msg.id,
            error: err instanceof Error ? err.message : String(err)
          }));
      }
    }
  });

  const removeClient = () => {
    clearTimeout(authTimeout);
    if (clients.delete(socket)) {
      scheduleIdleCheck();
    }
  };

  socket.on('close', removeClient);
  socket.on('error', removeClient);
});

const livenessTimer = setInterval(() => {
  for (const [sock, meta] of clients) {
    if (meta.clientPid && !isPidAlive(meta.clientPid)) {
      sock.destroy();
      clients.delete(sock);
    }
  }
  if (clients.size === 0) {
    scheduleIdleCheck();
  }
}, 3000);
livenessTimer.unref();

server.on('error', () => {
  cleanupAndExit();
});

server.listen(endpoint, () => {
  if (process.platform !== 'win32') {
    try { chmodSync(endpoint, 0o600); } catch {}
  }
  writeAtomic0600(daemonInfoPath, JSON.stringify({
    pid: process.pid,
    endpoint,
    token,
    startedAt: Date.now()
  }));
  scheduleIdleCheck();
});

process.on('SIGTERM', cleanupAndExit);
process.on('SIGINT', cleanupAndExit);
