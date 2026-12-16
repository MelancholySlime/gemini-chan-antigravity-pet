import { readdirSync, statSync, watchFile } from 'node:fs';
import { homedir } from 'node:os';
import { dirname, isAbsolute, join, resolve } from 'node:path';
import {
  countRunningHookSessions, hookStatePath, quotaSnapshotPath,
  readActiveConversation, readJson, withFileLock, writeJson
} from '../scripts/runtime-paths.mjs';
import { emptyQuota, freshQuota, quotaRefreshIntervalMs, quotaSignals } from '../sidecars/gemini_chan/quota.mjs';
import { fetchAgyQuota } from '../sidecars/gemini_chan/quota-client.mjs';

const resetMs = 8000;

export function hasActiveSidecarQuota(stored, now = Date.now(), sidecarFreshMs = 20_000) {
  return Boolean(stored && stored.source !== 'desktop' &&
    Number.isFinite(stored.updatedAt) && now >= stored.updatedAt && now - stored.updatedAt < sidecarFreshMs);
}

function tokenMtimeMs(usageHome) {
  try {
    const stat = statSync(join(usageHome, '.gemini', 'antigravity-cli', 'antigravity-oauth-token'), { throwIfNoEntry: false });
    return stat?.isFile() ? stat.mtimeMs : null;
  } catch { return null; }
}

function orderedSessionAppDataDirs(stored) {
  if (!stored || typeof stored !== 'object') return [];
  const sessions = stored.sessions && typeof stored.sessions === 'object' ? Object.entries(stored.sessions) : [];
  sessions.sort(([idA, a], [idB, b]) => idA === stored.latestConversationId ? -1
    : idB === stored.latestConversationId ? 1 : (b?.updatedAt ?? 0) - (a?.updatedAt ?? 0));
  const dirs = [];
  for (const [, s] of sessions) dirs.push(s?.appDataDir, s?.contextActivity?.appDataDir);
  dirs.push(stored.appDataDir, stored.contextActivity?.appDataDir);
  return dirs.filter(dir => typeof dir === 'string' && isAbsolute(dir));
}

export function preferredActiveUsageHome({
  stateFile = hookStatePath,
  activeConversationFile = join(dirname(stateFile), 'active-conversation.json'),
  now = Date.now()
} = {}) {
  if (readActiveConversation(activeConversationFile, undefined, now) !== undefined) return null;
  const primaryAppData = orderedSessionAppDataDirs(readJson(stateFile))[0];
  if (!primaryAppData) return null;
  const candidate = resolve(join(dirname(primaryAppData), 'usage-home'));
  return tokenMtimeMs(candidate) !== null ? candidate : null;
}

export function discoverIsolatedUsageHomes({ stateFile = hookStatePath, home = homedir(), env = process.env } = {}) {
  const seen = new Set(), ordered = [];
  const add = dir => {
    if (typeof dir !== 'string' || !isAbsolute(dir)) return;
    const normalized = resolve(dir);
    if (!seen.has(normalized) && tokenMtimeMs(normalized) !== null) {
      seen.add(normalized);
      ordered.push(normalized);
    }
  };
  for (const appData of orderedSessionAppDataDirs(readJson(stateFile))) add(join(dirname(appData), 'usage-home'));
  const userdata = typeof env?.T3_USERDATA_DIR === 'string' && isAbsolute(env.T3_USERDATA_DIR)
    ? env.T3_USERDATA_DIR : (typeof home === 'string' && isAbsolute(home) ? join(home, '.t3', 'userdata') : '');
  if (userdata) {
    const root = join(userdata, 'providers', 'antigravity');
    let entries = [];
    try { entries = readdirSync(root, { withFileTypes: true }); } catch {}
    const found = [];
    for (const entry of entries) {
      if (!entry.isDirectory()) continue;
      const candidate = join(root, entry.name, 'usage-home');
      const mtime = tokenMtimeMs(candidate);
      if (mtime !== null) found.push([candidate, mtime]);
    }
    for (const [candidate] of found.sort((a, b) => b[1] - a[1])) add(candidate);
  }
  return ordered;
}

export function createDesktopQuotaPoller({
  quotaFile = quotaSnapshotPath, stateFile = hookStatePath,
  activeConversationFile = join(dirname(stateFile), 'active-conversation.json'),
  fetchQuota = fetchAgyQuota, home = homedir(), env = process.env, discoverUsageHomes,
  clock = Date.now, sidecarFreshMs = 20_000, refreshIntervalMs = quotaRefreshIntervalMs,
  retryIntervalMs = 60_000, watchIntervalMs = 500
} = {}) {
  let quota = emptyQuota, lastAvailableQuota = emptyQuota, quotaUpdatedAt = 0, lastBusy = 0, resetUntil = 0;
  let inFlight = null, activeAbort = null, queued = false, stopped = false, stateWatcher, timer, retryTimer;
  const listUsageHomes = discoverUsageHomes ?? (() => discoverIsolatedUsageHomes({ stateFile, home, env }));

  function hydrate(stored, now) {
    const existing = freshQuota(stored?.quota, stored?.quotaUpdatedAt, now);
    if (existing.available && (!quotaUpdatedAt || stored.quotaUpdatedAt > quotaUpdatedAt)) {
      quota = lastAvailableQuota = existing;
      quotaUpdatedAt = stored.quotaUpdatedAt;
    }
    if (Number.isFinite(stored?.lastBusy) && stored.lastBusy > lastBusy) lastBusy = stored.lastBusy;
    if (Number.isFinite(stored?.resetUntil) && stored.resetUntil > resetUntil) resetUntil = stored.resetUntil;
  }

  hydrate(readJson(quotaFile), clock());
  let lastStopId = readJson(stateFile)?.lastStopEvent?.id;
  const clearRetry = () => { clearTimeout(retryTimer); retryTimer = undefined; };

  function refresh({ force = false } = {}) {
    if (stopped) return Promise.resolve(false);
    const now = clock(), stored = readJson(quotaFile);
    hydrate(stored, now);
    if (hasActiveSidecarQuota(stored, now, sidecarFreshMs)) { clearRetry(); return Promise.resolve(false); }
    if (!force && quota.available && quotaUpdatedAt && now - quotaUpdatedAt < refreshIntervalMs) return Promise.resolve(false);
    if (inFlight) { queued = true; return inFlight; }

    inFlight = (async () => {
      let updated = false;
      do {
        queued = false;
        const startNow = clock(), before = readJson(quotaFile);
        hydrate(before, startNow);
        if (hasActiveSidecarQuota(before, startNow, sidecarFreshMs)) { clearRetry(); break; }
        const controller = new AbortController();
        activeAbort = controller;
        let next = emptyQuota;
        try {
          const preferred = discoverUsageHomes ? null
            : preferredActiveUsageHome({ stateFile, activeConversationFile, now: startNow });
          const tried = new Set();
          const tryFetch = async usageHome => {
            const key = usageHome ?? '';
            if (tried.has(key) || stopped || controller.signal.aborted) return emptyQuota;
            tried.add(key);
            return fetchQuota({ signal: controller.signal, ...(usageHome ? { usageHome } : {}) });
          };
          if (preferred) next = await tryFetch(preferred);
          if (!next?.available) next = await tryFetch(undefined);
          if (!next?.available && !stopped && !controller.signal.aborted) {
            for (const usageHome of listUsageHomes()) {
              next = await tryFetch(usageHome);
              if (next?.available) break;
            }
          }
        } catch { next = emptyQuota; }
        finally { if (activeAbort === controller) activeAbort = null; }
        if (stopped) break;
        if (next?.available) clearRetry();
        else if (!stopped && timer && !retryTimer && retryIntervalMs > 0) {
          retryTimer = setTimeout(() => { retryTimer = undefined; void refresh({ force: true }); }, retryIntervalMs);
          retryTimer.unref?.();
        }
        const afterNow = clock();
        try {
          if (withFileLock(quotaFile, () => {
            const latest = readJson(quotaFile);
            if (hasActiveSidecarQuota(latest, afterNow, sidecarFreshMs)) return false;
            hydrate(latest, afterNow);
            if (next?.available && afterNow >= quotaUpdatedAt) {
              if (quotaSignals(lastAvailableQuota, next).reset) resetUntil = afterNow + resetMs;
              quota = lastAvailableQuota = next;
              quotaUpdatedAt = afterNow;
            } else quota = freshQuota(lastAvailableQuota, quotaUpdatedAt, afterNow);
            const activeCount = countRunningHookSessions(readJson(stateFile), afterNow);
            if (activeCount > 0) lastBusy = afterNow;
            writeJson(quotaFile, {
              quota, quotaUpdatedAt, activeCount, lastBusy, resetUntil,
              source: 'desktop', updatedAt: Math.max(latest?.updatedAt ?? 0, afterNow)
            });
            return true;
          })) updated = true;
        } catch {}
      } while (queued && !stopped);
      return updated;
    })().finally(() => { inFlight = null; });
    return inFlight;
  }

  return {
    refresh,
    start() {
      if (stopped || timer) return;
      stateWatcher = watchFile(stateFile, { interval: watchIntervalMs, persistent: false }, () => {
        const stopId = readJson(stateFile)?.lastStopEvent?.id;
        if (stopId && stopId !== lastStopId) { lastStopId = stopId; void refresh({ force: true }); }
      });
      timer = setInterval(() => void refresh({ force: true }), refreshIntervalMs);
      timer.unref?.();
      void refresh({ force: false });
    },
    stop() {
      stopped = true;
      queued = false;
      clearRetry();
      activeAbort?.abort();
      activeAbort = null;
      stateWatcher?.stop();
      stateWatcher = undefined;
      clearInterval(timer);
      timer = undefined;
    }
  };
}
