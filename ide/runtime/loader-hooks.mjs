const sidecarSdkUrl = new URL('./sidecar-sdk.mjs', import.meta.url).href;

const NODE_PATH_GUARD_SNIPPET = `export function writeAtomic(path, value) {
  const _execBase = String(process.execPath || '').split(/[\\\\/]/).pop() || '';
  if ((process.env.GEMINI_CHAN_IDE_ELECTRON_FALLBACK === '1' || !/^(?:node|node\\.exe)$/i.test(_execBase)) &&
      /(?:^|[\\\\/])node-path$/.test(String(path))) {
    return;
  }`;

const RECORD_DESKTOP_HOST_TARGET = 'export function recordDesktopHost(path = desktopHostPath, { hostPid = process.ppid, sidecarPid = process.pid } = {}) {';

const DESKTOP_HOST_GUARD_SNIPPET = `function _gcHostPidAlive(pid) {
  if (!Number.isSafeInteger(pid) || pid <= 1 || pid > 0x7fffffff) return false;
  try { process.kill(pid, 0); return true; } catch (err) { return err?.code === 'EPERM'; }
}

export function recordDesktopHost(path = desktopHostPath, { hostPid = process.ppid, sidecarPid = process.pid } = {}) {
  const _existing = readJson(path);
  if (_gcHostPidAlive(_existing?.hostPid) && _gcHostPidAlive(_existing?.sidecarPid) && _existing.hostPid !== hostPid) {
    return;
  }
  const _effectiveSidecarPid = sidecarPid === process.pid && _gcHostPidAlive(hostPid) ? hostPid : sidecarPid;
  writeJson(path, { hostPid, sidecarPid: _effectiveSidecarPid });
  return;`;

const QUOTA_DEDUPE_SNIPPET = `import { closeSync as _gcCloseSync, openSync as _gcOpenSync, readFileSync as _gcReadFileSync, statSync as _gcStatSync, unlinkSync as _gcUnlinkSync, writeFileSync as _gcWriteFileSync } from 'node:fs';
import { join as _gcJoin, isAbsolute as _gcIsAbs, normalize as _gcNorm, parse as _gcParse, sep as _gcSep } from 'node:path';

function _gcResolveRuntimeDir(home) {
  const val = process.env.GEMINI_CHAN_DATA_DIR;
  const abs = typeof val === 'string' && _gcIsAbs(val) && (_gcSep !== '\\\\' || _gcParse(val).root.length > 1);
  return abs ? _gcNorm(val) : _gcJoin(home, '.antigravity-gemini-chan');
}

function _gcReadJson(filePath) {
  try { return JSON.parse(_gcReadFileSync(filePath, 'utf8')); } catch { return null; }
}

function _gcPidAlive(pid) {
  if (!Number.isSafeInteger(pid) || pid <= 1) return false;
  try { process.kill(pid, 0); return true; } catch (err) { return err?.code === 'EPERM'; }
}

function _gcFreshSharedQuota(snapshotPath, maxAgeMs, now = Date.now()) {
  const snap = _gcReadJson(snapshotPath);
  const age = now - snap?.quotaUpdatedAt;
  if (snap?.quota?.available === true && snap.quota.windows && typeof snap.quota.windows === 'object' &&
      !Array.isArray(snap.quota.windows) && age >= 0 && age < maxAgeMs) {
    return { available: true, windows: snap.quota.windows };
  }
  return null;
}

export async function fetchAgyQuota(options = {}) {
  if (options.executable !== undefined || options.runFile !== undefined || options.usageHome !== undefined) {
    return _origFetchAgyQuota(options);
  }
  const home = options.home ?? homedir();
  const runtimeDir = _gcResolveRuntimeDir(home);
  const snapshotPath = _gcJoin(runtimeDir, 'quota-snapshot.json');
  const leasePath = _gcJoin(runtimeDir, 'ide-quota-lease.json');
  const now = Date.now();
  const manualAt = Number(globalThis.__geminiChanManualQuotaRefreshAt || 0);
  const isManual = manualAt > 0 && now - manualAt < 3000;
  const dedupeMs = isManual
    ? (Number(process.env.GEMINI_CHAN_IDE_MANUAL_QUOTA_DEDUPE_MS) || 1500)
    : (Number(process.env.GEMINI_CHAN_IDE_QUOTA_DEDUPE_MS) || 15000);

  const cached = _gcFreshSharedQuota(snapshotPath, dedupeMs, now);
  if (cached) return cached;

  const baselineUpdatedAt = _gcReadJson(snapshotPath)?.quotaUpdatedAt || 0;
  const existingLease = _gcReadJson(leasePath);
  if (existingLease && existingLease.pid !== process.pid &&
      now - existingLease.startedAt >= 0 && now - existingLease.startedAt < 16000 &&
      _gcPidAlive(existingLease.pid)) {
    for (let i = 0; i < 20; i++) {
      await new Promise(r => setTimeout(r, 150));
      const snap = _gcReadJson(snapshotPath);
      if (snap?.quota?.available === true && snap.quotaUpdatedAt > baselineUpdatedAt) {
        return { available: true, windows: snap.quota.windows };
      }
      const curLease = _gcReadJson(leasePath);
      if (!curLease || !_gcPidAlive(curLease.pid)) break;
    }
    const afterWait = _gcFreshSharedQuota(snapshotPath, dedupeMs);
    if (afterWait) return afterWait;
  }

  let acquiredFd = null;
  try {
    acquiredFd = _gcOpenSync(leasePath, 'wx', 0o600);
    _gcWriteFileSync(acquiredFd, JSON.stringify({ pid: process.pid, startedAt: Date.now() }));
    _gcCloseSync(acquiredFd);
    acquiredFd = 'owned';
  } catch {
    const stale = _gcReadJson(leasePath);
    if (stale && (!_gcPidAlive(stale.pid) || Date.now() - stale.startedAt > 16000)) {
      try { _gcUnlinkSync(leasePath); } catch {}
      try {
        const fd2 = _gcOpenSync(leasePath, 'wx', 0o600);
        _gcWriteFileSync(fd2, JSON.stringify({ pid: process.pid, startedAt: Date.now() }));
        _gcCloseSync(fd2);
        acquiredFd = 'owned';
      } catch {}
    }
  }

  try {
    return await _origFetchAgyQuota(options);
  } finally {
    if (acquiredFd === 'owned') {
      try {
        const cur = _gcReadJson(leasePath);
        if (cur?.pid === process.pid) _gcUnlinkSync(leasePath);
      } catch {}
    }
  }
}

async function _origFetchAgyQuota({`;

export async function resolve(specifier, context, nextResolve) {
  if (specifier === 'sidecar_sdk') {
    return { url: sidecarSdkUrl, shortCircuit: true };
  }
  return nextResolve(specifier, context);
}

export async function load(url, context, nextLoad) {
  const loaded = await nextLoad(url, context);
  if (loaded.format !== 'module' || !loaded.source) {
    return loaded;
  }

  if (url.endsWith('/scripts/runtime-paths.mjs')) {
    let source = typeof loaded.source === 'string'
      ? loaded.source
      : Buffer.from(loaded.source).toString('utf8');
    let patched = false;
    if (source.includes('export function writeAtomic(path, value) {')) {
      source = source.replace('export function writeAtomic(path, value) {', () => NODE_PATH_GUARD_SNIPPET);
      patched = true;
    }
    if (source.includes(RECORD_DESKTOP_HOST_TARGET)) {
      source = source.replace(RECORD_DESKTOP_HOST_TARGET, () => DESKTOP_HOST_GUARD_SNIPPET);
      patched = true;
    }
    if (patched) {
      return { ...loaded, source };
    }
  }

  if (url.endsWith('/sidecars/gemini_chan/quota-client.mjs')) {
    const source = typeof loaded.source === 'string'
      ? loaded.source
      : Buffer.from(loaded.source).toString('utf8');
    if (source.includes('export async function fetchAgyQuota({')) {
      return {
        ...loaded,
        source: source.replace('export async function fetchAgyQuota({', () => QUOTA_DEDUPE_SNIPPET)
      };
    }
  }

  return loaded;
}
