import { closeSync, constants, fstatSync, lstatSync, mkdirSync, openSync, readFileSync, renameSync, statSync, unlinkSync, watchFile, writeFileSync } from 'node:fs';
import { homedir } from 'node:os';
import { basename, dirname, isAbsolute, join, normalize, parse, sep } from 'node:path';
import { languages, normalizeLanguage } from '../sidecars/gemini_chan/i18n.mjs';
import { isQuotaSelection } from '../sidecars/gemini_chan/quota.mjs';
import { isWeeklyQuotaSegmentMode, normalizeWeeklyQuotaDays, normalizeWeeklyQuotaSegmentMode, normalizeWeeklyQuotaSegments } from '../sidecars/gemini_chan/quota-format.mjs';
import { isCharacterId, isCharacterMode, resolveCharacter } from './character-selection.mjs';
import { leasedWork } from './pose-scheduler.mjs';
import { desktopAnchorPoint } from '../desktop/layout.mjs';

// Use the same home-relative path in both processes. Plugin hooks and sidecars
// receive different environment variables from the host.
export function resolveRuntimeDirectory(value = process.env.GEMINI_CHAN_DATA_DIR, home = homedir()) {
  const absolute = typeof value === 'string' && isAbsolute(value) &&
    (sep !== '\\' || parse(value).root.length > 1);
  return absolute ? normalize(value) : join(home, '.antigravity-gemini-chan');
}

export const runtimeDataDirectory = resolveRuntimeDirectory();
const runtime = runtimeDataDirectory;
export const packsDir = join(runtime, 'packs');
export const skinPacksDir = join(packsDir, 'skins');
export const isSkinSelection = value => typeof value === 'string' &&
  /^(?:auto|default|[a-z0-9][a-z0-9_-]{0,39})$/.test(value) && !/[\r\n]/.test(value);
export const hookStatePath = join(runtime, 'state.json');
export const settingsPath = join(runtime, 'settings.json');
export const quotaSelectionPath = join(runtime, 'quota-selection.json');
export const updateCachePath = join(runtime, 'update-cache.json');
export const unifiedConfigPath = join(runtime, 'unified-config.json');
export const desktopToyPath = join(runtime, 'desktop-toy.json');
const activeConversationPath = join(runtime, 'active-conversation.json');
export const desktopSettingsPath = join(runtime, 'desktop-settings.json');
export const customQuotesPath = join(runtime, 'custom-quotes.json');
export const quotaSnapshotPath = join(runtime, 'quota-snapshot.json');
export const contextSnapshotPath = join(runtime, 'context-snapshot.json');
export const quotaRefreshPath = join(runtime, 'quota-refresh.json');
export const desktopLauncherPath = join(runtime, 'desktop-launcher.json');
export const desktopPidPath = join(runtime, 'desktop-pet.pid');
export const desktopQuitPath = join(runtime, 'desktop-pet-quit.json');
export const desktopAutoStartPath = join(runtime, 'desktop-autostart.json');
export const desktopHostPath = join(runtime, 'desktop-host.json');
export const desktopRuntimeDir = join(runtime, 'desktop-runtime');

export function readJson(path) {
  try {
    return JSON.parse(readFileSync(path, 'utf8'));
  } catch {
    return null;
  }
}

const sessionExpiryMs = 30 * 60_000;
const sessionLimit = 20;

function activeSessions(stored, now) {
  const entries = stored?.sessions ? Object.entries(stored.sessions)
    : stored ? [[isConversationId(stored.conversationId) ? stored.conversationId : '', stored]] : [];
  return entries.filter(([id, state]) => (id === '' || isConversationId(id)) &&
    Number.isFinite(state?.updatedAt) && now - state.updatedAt < sessionExpiryMs)
    .sort((a, b) => b[1].updatedAt - a[1].updatedAt);
}

export function countRunningHookSessions(stored, now = Date.now()) {
  return activeSessions(stored, now).filter(([, state]) =>
    state.updatedAt <= now && leasedWork(state, now)).length;
}

// Both members must be active root conversations, with a known model and a real turn lease.
export function readParallelDuet(conversationId, now = Date.now(), path = hookStatePath) {
  const families = { gemini: [], claude: [] };
  for (const [id, state] of activeSessions(readJson(path), now)) {
    if (!id || state.conversationId !== id || state.mainConversation !== true || state.updatedAt > now ||
        typeof state.turnId !== 'string' || !state.turnId || !leasedWork(state, now)) continue;
    const { id: family, reason } = resolveCharacter({}, { status: 'value', slug: state.modelSlug, source: 'hook' });
    if (reason === 'hook') families[family].push([id, state.turnId, state.appDataDir]);
  }
  const pairs = [];
  for (const [geminiId, geminiTurn, geminiHost] of families.gemini) {
    for (const [claudeId, claudeTurn, claudeHost] of families.claude) {
      if (geminiHost && claudeHost && geminiHost !== claudeHost) continue;
      pairs.push([JSON.stringify([geminiId, geminiTurn, claudeId, claudeTurn]),
        conversationId === geminiId || conversationId === claudeId]);
    }
  }
  return pairs.length ? JSON.stringify(pairs.sort(([a], [b]) => a.localeCompare(b))) : undefined;
}

export function readHookState(path = hookStatePath, activePath, now = Date.now(), requestedId) {
  const stored = readJson(path);
  const id = requestedId === undefined ? readActiveConversation(activePath, undefined, now) : requestedId;
  if (id === null) return null;
  const sessions = new Map(activeSessions(stored, now));
  if (id !== undefined) return sessions.get(id) ?? null;
  const latest = stored?.latestConversationId ?? stored?.conversationId;
  if (stored?.sessions && latest === null) return sessions.get('') ?? sessions.values().next().value ?? null;
  return sessions.get(latest ?? '') ?? sessions.values().next().value ?? null;
}

export function updateHookState(conversationId, update, now = Date.now()) {
  return withFileLock(hookStatePath, () => {
    const stored = readJson(hookStatePath);
    const entries = new Map(activeSessions(stored, now));
    const id = isConversationId(conversationId) ? conversationId : '';
    const state = update(entries.get(id));
    if (!state) return;
    entries.delete(id);
    const { lastStopEvent, ...session } = state;
    const recent = [[id, session], ...entries]
      .sort(([, a], [, b]) => Number(Boolean(leasedWork(b, now))) - Number(Boolean(leasedWork(a, now))))
      .slice(0, sessionLimit);
    writeJson(hookStatePath, {
      lastStopEvent: lastStopEvent ?? stored?.lastStopEvent,
      latestConversationId: id || recent.find(([key]) => key)?.[0] || null,
      sessions: Object.fromEntries(recent)
    });
  });
}

export function isDesktopSide(side) {
  return side === 'left' || side === 'right';
}

export const displayKeys = ['showPet', 'showQuotaRing', 'showContextRing'];
export const desktopScales = [0.6, 0.8, 1, 1.2, 1.4];
export const desktopPositionKeys = {
  character: 'characterPosition', quota: 'quotaRingPosition', context: 'contextRingPosition'
};
const positionKeys = Object.values(desktopPositionKeys);
const isPoint = point => Boolean(point && Number.isSafeInteger(point.x) && Number.isSafeInteger(point.y));
const positions = Object.fromEntries(positionKeys.map(key => [key, null]));
const ringDisplayModes = ['always', 'click', 'hidden'];
const isRingDisplay = value => ringDisplayModes.includes(value);
const allDesktopItems = (1 << displayKeys.length) - 1;
export const weeklyQuotaDefaults = {
  weeklyQuotaSegmentMode: 'schedule',
  weeklyQuotaDays: [1, 2, 3, 4, 5, 6, 0],
  weeklyQuotaSegments: 7
};
const booleanDefaults = {
  showPet: true, showQuotaRing: true, showContextRing: true,
  sfxEnabled: false, showBubble: true, quietBubbles: true, alwaysOnTop: process.platform !== 'darwin', showDockIcon: false,
  showSidecarDesktopControls: true, showSidecarContextCard: true, showSidecarQuotaCard: true, showAllModelQuotas: false, checkUpdates: true, autoMode: true,
  ignoreReducedMotion: false, autoStartDesktop: false
};
const pinnableActions = new Set(JSON.parse(readFileSync(new URL('../sidecars/gemini_chan/actions.json', import.meta.url), 'utf8'))
  .filter(action => action.oneShot !== true).map(action => action.id));
const validators = {
  ...Object.fromEntries(Object.keys(booleanDefaults).map(key => [key, value => typeof value === 'boolean'])),
  ...Object.fromEntries(positionKeys.map(key => [key, value => value === null || isPoint(value)])),
  apiProvider: value => ['auto', 'gemini', 'claude'].includes(value),
  apiPeriod: value => value === 'weekly' || value === '5h',
  sidebarPalette: value => ['google', 'native', 'aurora', 'sakura'].includes(value),
  language: value => Object.hasOwn(languages, value),
  side: isDesktopSide,
  scale: value => desktopScales.includes(value),
  quotaSelection: isQuotaSelection,
  skin: isSkinSelection,
  claudeSkin: isSkinSelection,
  characterMode: isCharacterMode,
  defaultCharacter: isCharacterId,
  pinned: value => value === null || pinnableActions.has(value),
  contextRingMode: value => value === 'percent' || value === 'tokens',
  quotaRingDisplay: isRingDisplay,
  contextRingDisplay: isRingDisplay,
  edgeInset: value => Number.isInteger(value) && value >= 0 && value <= 96,
  weeklyQuotaSegmentMode: isWeeklyQuotaSegmentMode,
  weeklyQuotaDays: Array.isArray,
  weeklyQuotaSegments: Number.isInteger,
  weeklyQuotaSegmentsEnabled: value => typeof value === 'boolean'
};
const lockWait = new Int32Array(new SharedArrayBuffer(4));

export function desktopMask(config) {
  return displayKeys.reduce((mask, key, index) => mask | (config[key] ? 1 << index : 0), 0);
}

// On Windows, hooks are invoked via a short-lived cmd.exe so process.ppid exits immediately.
// The sidecar shares Antigravity's lifetime and records the host PID for hook auto-start and watchdog rebinding.
export function recordDesktopHost(path = desktopHostPath, { hostPid = process.ppid, sidecarPid = process.pid } = {}) {
  writeJson(path, { hostPid, sidecarPid });
}

const autoStartDismissWindowMs = 12 * 3600_000;

function dismissedInState(state, now = Date.now(), signal = process.kill, currentHostPid) {
  if (!state?.dismissedAt) return false;
  if (Number.isSafeInteger(currentHostPid) && currentHostPid > 1 &&
      Number.isSafeInteger(state.hostPid) && state.hostPid > 1 && state.hostPid !== currentHostPid) {
    return false;
  }
  if (Number.isSafeInteger(state.hostPid) && state.hostPid > 1) {
    try { signal(state.hostPid, 0); }
    catch (err) { if (err.code === 'ESRCH') return false; }
  }
  if (now - state.dismissedAt > autoStartDismissWindowMs) return false;
  return true;
}

export function isAutoStartDismissed(path = desktopAutoStartPath, now = Date.now(), signal = process.kill, currentHostPid) {
  return dismissedInState(readJson(path), now, signal, currentHostPid);
}

export function markAutoStartDismissed(hostPid, path = desktopAutoStartPath, now = Date.now()) {
  return withFileLock(path, () => {
    const state = readJson(path) ?? {};
    writeJson(path, {
      ...state, dismissedAt: now,
      hostPid: Number.isSafeInteger(hostPid) && hostPid > 1 ? hostPid : null
    });
  });
}

export function clearAutoStartDismissed(path = desktopAutoStartPath) {
  return withFileLock(path, () => {
    const state = readJson(path);
    if (!state?.dismissedAt) return true;
    writeJson(path, { ...state, dismissedAt: null, hostPid: null });
    return true;
  });
}

export function claimAutoStartAttempt(path = desktopAutoStartPath, now = Date.now(), cooldownMs = 10_000, {
  signal = process.kill, currentHostPid, respectDismissal = false, dismissGuardMs = 0
} = {}) {
  return withFileLock(path, () => {
    const state = readJson(path) ?? {};
    if (respectDismissal && dismissedInState(state, now, signal, currentHostPid) &&
        (!dismissGuardMs || now - state.dismissedAt <= dismissGuardMs)) {
      return false;
    }
    if (Number.isFinite(state.lastAttemptAt) && now >= state.lastAttemptAt &&
        now - state.lastAttemptAt < cooldownMs) return false;
    writeJson(path, { ...state, dismissedAt: null, hostPid: null, lastAttemptAt: now });
    return true;
  });
}

function normalizeRingDisplay(mode, visible) {
  if (!isRingDisplay(mode)) return visible ? 'always' : 'hidden';
  if (!visible && mode === 'always') return 'hidden';
  if (visible && mode === 'hidden') return 'always';
  return mode;
}

function normalizeConfig(data) {
  const visibility = Object.fromEntries(Object.entries(booleanDefaults).map(([key, fallback]) =>
    [key, typeof data?.[key] === 'boolean' ? data[key] : fallback]));
  const mask = desktopMask(visibility);
  const savedMask = data?.lastActiveDesktopMask;
  return {
    ...visibility,
    autoMode: data?.pinned === 'low_quota' && data.autoMode === false ? true : visibility.autoMode,
    quotaRingDisplay: normalizeRingDisplay(data?.quotaRingDisplay, visibility.showQuotaRing),
    contextRingDisplay: normalizeRingDisplay(data?.contextRingDisplay, visibility.showContextRing),
    ...Object.fromEntries(positionKeys.map(key => [key, isPoint(data?.[key])
      ? { x: data[key].x, y: data[key].y } : null])),
    pinned: pinnableActions.has(data?.pinned) ? data.pinned : null,
    lastActiveDesktopMask: mask || (Number.isInteger(savedMask) && savedMask > 0 && savedMask <= allDesktopItems
      ? savedMask : allDesktopItems),
    language: normalizeLanguage(data?.language),
    apiProvider: validators.apiProvider(data?.apiProvider) ? data.apiProvider : 'auto',
    apiPeriod: validators.apiPeriod(data?.apiPeriod) ? data.apiPeriod : 'weekly',
    sidebarPalette: validators.sidebarPalette(data?.sidebarPalette) ? data.sidebarPalette : 'google',
    side: isDesktopSide(data?.side) ? data.side : 'left',
    scale: validators.scale(data?.scale) ? data.scale : 1,
    skin: isSkinSelection(data?.skin) ? data.skin : 'auto',
    claudeSkin: isSkinSelection(data?.claudeSkin) ? data.claudeSkin : 'auto',
    characterMode: isCharacterMode(data?.characterMode) ? data.characterMode : 'auto',
    defaultCharacter: isCharacterId(data?.defaultCharacter) ? data.defaultCharacter : 'gemini',
    quotaSelection: isQuotaSelection(data?.quotaSelection) ? data.quotaSelection : 'gemini:5h',
    contextRingMode: validators.contextRingMode(data?.contextRingMode) ? data.contextRingMode : 'percent',
    edgeInset: validators.edgeInset(data?.edgeInset) ? data.edgeInset : 0,
    weeklyQuotaSegmentMode: normalizeWeeklyQuotaSegmentMode(data ?? weeklyQuotaDefaults),
    weeklyQuotaDays: normalizeWeeklyQuotaDays(data?.weeklyQuotaDays ?? weeklyQuotaDefaults.weeklyQuotaDays),
    weeklyQuotaSegments: normalizeWeeklyQuotaSegments(data?.weeklyQuotaSegments ?? weeklyQuotaDefaults.weeklyQuotaSegments),
    revision: Number.isSafeInteger(data?.revision) && data.revision > 0 ? data.revision : 1
  };
}

function migrateConfig(path, legacyDesktop, stored) {
  const directory = dirname(path);
  const presentation = readJson(join(directory, 'presentation.json'));
  const desktop = readJson(join(directory, 'desktop-settings.json')) ?? legacyDesktop;
  const sidebarData = readJson(join(directory, 'settings.json'));
  const sidebar = sidebarData?.settings;
  const sidebarPinned = sidebar?.autoMode === false && pinnableActions.has(sidebarData?.pinned);
  const quota = readJson(join(directory, 'quota-selection.json'))?.id;
  return normalizeConfig({
    ...desktop, ...presentation,
    autoMode: !sidebarPinned && desktop?.lockAction !== true,
    pinned: sidebarPinned ? sidebarData.pinned : desktop?.lockAction ? desktop.pinned : null,
    showContextRing: presentation?.showContextRing ?? desktop?.showContextRing ??
      readJson(join(directory, 'context-ring.json'))?.visible,
    language: presentation?.language ?? desktop?.language ?? sidebar?.language,
    sfxEnabled: presentation?.sfxEnabled ?? desktop?.sfxEnabled ?? sidebar?.sfxEnabled,
    showBubble: desktop?.showBubble ?? sidebar?.showBubble,
    quietBubbles: desktop?.quietBubbles ?? sidebar?.quietBubbles,
    showSidecarQuotaCard: sidebar?.showQuota,
    quotaSelection: isQuotaSelection(quota) ? quota : desktop?.quotaWindow === '7d' ? 'gemini:weekly' : 'gemini:5h',
    ...stored
  });
}

function sameLock(lock, owner) {
  const current = statSync(lock, { throwIfNoEntry: false });
  return current?.ino === owner.ino && current.dev === owner.dev;
}

function isWindowsLockContention(error) {
  return process.platform === 'win32' && ['EACCES', 'EPERM', 'EBUSY'].includes(error.code);
}

function reclaimLock(lock) {
  try {
    const owner = statSync(lock);
    const [pid, writtenAt] = readFileSync(lock, 'utf8').split(':').map(Number);
    let stale = false;
    if (Number.isSafeInteger(pid) && pid > 0 && pid <= 0x7fffffff) {
      try { process.kill(pid, 0); }
      catch (error) { stale = error.code === 'ESRCH'; }
    } else {
      stale = Date.now() - (Number.isFinite(writtenAt) && writtenAt > 0 ? writtenAt : owner.mtimeMs) > 2000;
    }
    if (stale && sameLock(lock, owner)) unlinkSync(lock);
  } catch (error) {
    if (error.code !== 'ENOENT' && !isWindowsLockContention(error)) throw error;
  }
}

export function withFileLock(path, write) {
  mkdirSync(dirname(path), { recursive: true, mode: 0o700 });
  const lock = path + '.lock';
  let fd;
  const deadline = Date.now() + 150;
  for (;;) {
    try {
      fd = openSync(lock, 'wx', 0o600);
      break;
    } catch (error) {
      if (error.code !== 'EEXIST' && !isWindowsLockContention(error)) throw error;
      const remaining = deadline - Date.now();
      if (remaining <= 0) return false;
      if (remaining < 100) reclaimLock(lock);
      Atomics.wait(lockWait, 0, 0, Math.min(5, remaining));
    }
  }
  const owner = fstatSync(fd);
  try {
    writeFileSync(fd, process.pid + ':' + Date.now());
    return write();
  } finally {
    closeSync(fd);
    try {
      if (sameLock(lock, owner)) unlinkSync(lock);
    } catch (error) {
      if (error.code !== 'ENOENT') throw error;
    }
  }
}

// Keep each surface's daily greetings stable across windows and process restarts.
export function claimRoutineGreeting(surface, day, scene, path = join(runtime, 'routine-greetings.json')) {
  if (!['desktop', 'sidecar'].includes(surface) || !/^\d{4}-\d{2}-\d{2}$/.test(day) ||
      !['morning', 'late_night'].includes(scene)) return false;
  try {
    return withFileLock(path, () => {
      const stored = readJson(path);
      const previous = stored?.[surface];
      const recent = previous?.[scene] ?? [];
      const dates = Array.isArray(recent) ? recent : [];
      if (dates.includes(day)) return false;
      writeJson(path, { ...stored, [surface]: { ...previous, [scene]: [...dates.slice(-6), day] } });
      return true;
    });
  } catch {
    return false;
  }
}

function normalizeStoredConfig(path, stored, legacyDesktop, migratePosition) {
  const config = normalizeConfig(stored);
  if (!migratePosition) return config;
  const legacy = readJson(join(dirname(path), 'desktop-settings.json')) ?? legacyDesktop;
  if (isPoint(legacy?.position)) {
    const side = isDesktopSide(legacy.positionSide) ? legacy.positionSide : config.side;
    config.characterPosition = desktopAnchorPoint(legacy.position, side, config.scale, { showPet: true });
  }
  return config;
}

export function readUnifiedConfig(path = unifiedConfigPath, legacyDesktop) {
  const stored = readJson(path);
  const ready = config => config && Object.hasOwn(config, 'autoMode') && Object.hasOwn(config, 'pinned');
  const positionsReady = config => ready(config) && Object.hasOwn(config, 'characterPosition');
  if (positionsReady(stored)) return normalizeConfig(stored);
  const migrate = config => normalizeStoredConfig(path, ready(config) ? config : migrateConfig(path, legacyDesktop, config),
    legacyDesktop, !Object.hasOwn(config ?? {}, 'characterPosition'));
  const migrated = migrate(stored);
  try {
    return withFileLock(path, () => {
      const existing = readJson(path);
      if (positionsReady(existing)) return normalizeConfig(existing);
      const next = existing ? migrate(existing) : migrated;
      writeJson(path, next);
      return next;
    }) || migrate(readJson(path));
  } catch {
    return migrated;
  }
}

export function watchUnifiedConfig(onChange, path = unifiedConfigPath) {
  let signature;
  let config;
  function read(force = false) {
    const stat = statSync(path, { throwIfNoEntry: false });
    const next = stat && `${stat.ino}:${stat.mtimeMs}`;
    if (force || !config || !stat || next !== signature) {
      signature = next;
      config = readUnifiedConfig(path);
    }
    return config;
  }

  const watcher = watchFile(path, { interval: 100, persistent: false }, () => onChange(read(true)));
  return { read, close: () => watcher.stop() };
}

function changeConfig(path, change) {
  return withFileLock(path, () => {
    const stored = readJson(path);
    const ready = stored && Object.hasOwn(stored, 'pinned');
    const current = normalizeStoredConfig(path, ready ? stored : migrateConfig(path, undefined, stored), undefined,
      !Object.hasOwn(stored ?? {}, 'characterPosition'));
    const next = change(current);
    if (ready && Object.hasOwn(stored, 'characterPosition') && Object.keys(next).every(key => {
      if (Object.hasOwn(weeklyQuotaDefaults, key)) return JSON.stringify(next[key]) === JSON.stringify(stored[key]);
      return next[key] === current[key] || (positionKeys.includes(key) && next[key]?.x === current[key]?.x &&
        next[key]?.y === current[key]?.y);
    })) return true;
    writeJson(path, normalizeConfig({ ...current, ...next, revision: stored ? current.revision + 1 : current.revision }));
    return true;
  });
}

export function setUnifiedConfig(patch, path = unifiedConfigPath) {
  const entries = Object.entries(patch ?? {});
  const next = Object.fromEntries(entries);
  if (Object.hasOwn(next, 'weeklyQuotaDays')) next.weeklyQuotaDays = normalizeWeeklyQuotaDays(next.weeklyQuotaDays);
  if (Object.hasOwn(next, 'weeklyQuotaSegments')) next.weeklyQuotaSegments = normalizeWeeklyQuotaSegments(next.weeklyQuotaSegments);
  if (!entries.length || !Object.entries(next).every(([key, value]) => Object.hasOwn(validators, key) && validators[key](value))) {
    return false;
  }
  return changeConfig(path, current => {
    if (Object.hasOwn(next, 'weeklyQuotaSegmentsEnabled')) {
      next.weeklyQuotaSegmentMode ??= normalizeWeeklyQuotaSegmentMode({
        weeklyQuotaSegmentsEnabled: next.weeklyQuotaSegmentsEnabled,
        weeklyQuotaSegments: next.weeklyQuotaSegments ?? current.weeklyQuotaSegments
      });
      delete next.weeklyQuotaSegmentsEnabled;
    }
    for (const [modeKey, boolKey] of [['quotaRingDisplay', 'showQuotaRing'], ['contextRingDisplay', 'showContextRing']]) {
      if (Object.hasOwn(next, modeKey)) {
        next[boolKey] = next[modeKey] !== 'hidden';
      } else if (Object.hasOwn(next, boolKey) && !Object.hasOwn(next, modeKey)) {
        next[modeKey] = next[boolKey] ? (current[modeKey] === 'click' ? 'click' : 'always') : 'hidden';
      }
    }
    return next;
  });
}

export function resetDesktopPositions(path = unifiedConfigPath) {
  return setUnifiedConfig(positions, path);
}

export function toggleDesktopMask(path = unifiedConfigPath) {
  return changeConfig(path, current => {
    const mask = desktopMask(current) ? 0 : current.lastActiveDesktopMask;
    return Object.fromEntries(displayKeys.map((key, index) => [key, Boolean(mask & (1 << index))]));
  });
}

export function readDesktopSide(path = desktopSettingsPath) {
  return readUnifiedConfig(path === desktopSettingsPath ? unifiedConfigPath : join(dirname(path), 'unified-config.json'),
    path === desktopSettingsPath ? undefined : readJson(path)).side;
}

export function setDesktopSide(side, path = desktopSettingsPath) {
  if (path !== desktopSettingsPath) readDesktopSide(path);
  return setUnifiedConfig({ side }, path === desktopSettingsPath ? unifiedConfigPath : join(dirname(path), 'unified-config.json'));
}

export function readQuotaSelection(legacy) {
  return readUnifiedConfig(unifiedConfigPath, legacy).quotaSelection;
}

export function setQuotaSelection(id) {
  return setUnifiedConfig({ quotaSelection: id });
}

function presentationStore(path) {
  return path && basename(path) === 'presentation.json' ? join(dirname(path), 'unified-config.json') : path;
}

export function readPresentation(path) {
  const config = readUnifiedConfig(presentationStore(path));
  return Object.fromEntries([...displayKeys, 'language', 'sfxEnabled'].map(key => [key, config[key]]));
}

export function setPresentation(key, value, path) {
  return setUnifiedConfig({ [key]: value }, presentationStore(path));
}

export function readContextRing() {
  return readPresentation().showContextRing;
}

export function setContextRing(visible) {
  return setPresentation('showContextRing', visible);
}

export function isConversationId(id) {
  return typeof id === 'string' && id.length > 0 && id.length <= 128 && !/[^a-zA-Z0-9_-]/.test(id);
}

const foregroundLeaseMs = 5000;

function hasFreshLease(active, now) {
  const age = now - active?.updatedAt;
  return Number.isFinite(active?.activatedAt) && age >= 0 && age < foregroundLeaseMs;
}

export function readActiveConversation(path = activeConversationPath, hook, now = Date.now()) {
  const active = readJson(path);
  const id = active?.conversationId;
  if (hasFreshLease(active, now) &&
      (isConversationId(id) || (id === null && active.explicitEmpty === true))) return id;
  return isConversationId(hook?.conversationId) ? hook.conversationId : undefined;
}

export function readConversationAppData(path = activeConversationPath) {
  const host = readJson(path)?.appDataDir;
  return typeof host === 'string' && isAbsolute(host) ? host : undefined;
}

export function reportVisibleConversation(report, path = activeConversationPath, now = Date.now()) {
  const { conversationId, explicitEmpty, activatedAt, appDataDir } = report ?? {};
  if (!(isConversationId(conversationId) || (conversationId === null && explicitEmpty === true)) ||
      !Number.isFinite(activatedAt) || activatedAt <= 0) return false;

  return withFileLock(path, () => {
    const current = readJson(path);
    // Client activation order is compared only within a live lease. Lease
    // freshness itself always uses the server clock, including after sleep.
    if (hasFreshLease(current, now) && (activatedAt < current.activatedAt ||
        (activatedAt === current.activatedAt && conversationId !== current.conversationId))) return false;
    const host = typeof appDataDir === 'string' && isAbsolute(appDataDir) ? appDataDir : current?.appDataDir;
    // UI state polls faster than the existing foreground lease needs renewal.
    if (current?.activatedAt === activatedAt && current.conversationId === conversationId &&
        current.appDataDir === host && now >= current.updatedAt && now - current.updatedAt < 750) return true;
    writeJson(path, {
      conversationId, ...(conversationId === null && { explicitEmpty: true }),
      ...(host && { appDataDir: host }), activatedAt, updatedAt: now
    });
    return true;
  });
}

export function readContextSnapshot(path = contextSnapshotPath, now = Date.now()) {
  const snapshot = readJson(path);
  const age = now - snapshot?.updatedAt;
  if (age >= 0 && age < 2500 && snapshot.context?.etag) return snapshot;
}

export function writeContextSnapshot({ context, appDataDir, activity }, path = contextSnapshotPath, now = Date.now()) {
  writeJson(path, { context, appDataDir, activity, updatedAt: now });
}

let writeSequence = 0;

export function readRegularText(path) {
  const entry = lstatSync(path);
  if (!entry.isFile()) throw new Error('Expected a regular file');
  const fd = openSync(path, constants.O_RDONLY | (constants.O_NOFOLLOW ?? 0));
  try {
    const opened = fstatSync(fd);
    if (!opened.isFile() || opened.dev !== entry.dev || opened.ino !== entry.ino) {
      throw new Error('File changed while opening');
    }
    return readFileSync(fd, 'utf8');
  } finally {
    closeSync(fd);
  }
}

export function writeAtomic(path, value) {
  mkdirSync(dirname(path), { recursive: true, mode: 0o700 });
  const temporary = path + '.' + process.pid + '.' + Date.now() + '.' + writeSequence++ + '.tmp';
  const fd = openSync(temporary, 'wx', 0o600);
  try {
    try { writeFileSync(fd, value); }
    finally { closeSync(fd); }
    // A Windows reader can briefly hold the destination open. Keep the
    // backoff within 75 ms so hook writes can also afford the lock wait.
    for (let attempt = 0; ; attempt++) {
      try {
        renameSync(temporary, path);
        break;
      } catch (error) {
        if (!isWindowsLockContention(error) || attempt >= 5) throw error;
        Atomics.wait(lockWait, 0, 0, 5 * (attempt + 1));
      }
    }
  } finally {
    // A successful rename already removed the temporary filename.
    try { unlinkSync(temporary); } catch {}
  }
}

export function writeJson(path, value) {
  writeAtomic(path, JSON.stringify(value));
}
