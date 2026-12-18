import { randomUUID } from 'node:crypto';
import { readFileSync, watchFile } from 'node:fs';
import { dirname, extname, isAbsolute, join } from 'node:path';
import { fileURLToPath } from 'node:url';
import { discoverDuetVideos } from '../../scripts/duet-assets.mjs';
import { roleDuetMedia } from '../../scripts/role-duet.mjs';
import { characterForConversation } from '../../scripts/character-selection.mjs';
import { getCharacter } from '../../scripts/character-registry.mjs';
import { discoverSkinPacksByCharacter, resolveActiveSkinId, resolveCharacterAssets } from '../../scripts/asset-resolver.mjs';
import { createDesktopController } from '../../scripts/desktop-pet.mjs';
import { evaluateRoutine } from '../../scripts/routine.mjs';
import { createPoseScheduler, isWorkRecovering, leasedWork, workRotation } from '../../scripts/pose-scheduler.mjs';
import { bubbleDurationMs, minDisplayMs } from '../../desktop/quote-throttle.mjs';
import { createLogger } from '../../desktop/logger.mjs';
import { SidecarApp, Response } from 'sidecar_sdk';
import { findAppDataDirs, findHostAppDataDir, modelSlug } from '../../scripts/context-engine.mjs';
import { createCycleApiValueReader, matchesPoolFamily } from '../../scripts/api-value.mjs';
import {
  claimAutoStartAttempt, claimRoutineGreeting, clearAutoStartDismissed, countRunningHookSessions, customQuotesPath, hookStatePath, quotaRefreshPath, quotaSnapshotPath,
  isConversationId, desktopMask, desktopRuntimeDir, desktopToyPath, displayKeys,
  readActiveConversation, readContextSnapshot, readHookState, readParallelDuet, readUnifiedConfig, recordDesktopHost, reportVisibleConversation,
  readJson, readRegularText, setUnifiedConfig, settingsPath, toggleDesktopMask, withFileLock, writeAtomic, writeContextSnapshot, writeJson
} from '../../scripts/runtime-paths.mjs';
import { createContextSource } from './context.mjs';
import { createConversationBubbles, createPetPokes, createSleepTaps, isPetting, isWorking } from './interactions.mjs';
import { createClipPlayback, createHookOneShots, createIdleCycle, createSleepEdges, oneShotMs } from './idle.mjs';
import { readRoutedAsset } from './video-assets.mjs';
import { quotaName } from './i18n.mjs';
import { mergeLocalizedQuotes } from './quotes.mjs';
import { completionCue, soundForAction } from './sfx.mjs';
import { formatCountdown, formatPercent, weeklyQuotaMeter } from './quota-format.mjs';
import { boundQuotaTier, emptyQuota, exhaustedQuotaFamilies, freshQuota, quotaGroups, quotaPool, quotaRefreshIntervalMs, quotaSignals } from './quota.mjs';
import { fetchAgyQuota } from './quota-client.mjs';
import { createUpdateChecker } from './update-checker.mjs';

try {
  const runtimeDir = dirname(desktopRuntimeDir);
  writeAtomic(join(runtimeDir, 'node-path'), process.execPath + '\n');
} catch {}

try { recordDesktopHost(); } catch {}

if (process.platform === 'win32') {
  try {
    const path = fileURLToPath(new URL('../../hooks.json', import.meta.url));
    const hooks = readRegularText(path);
    const updated = hooks.replaceAll('./scripts/run-hook.sh', 'node ./scripts/hook-bridge.mjs');
    if (updated !== hooks) writeAtomic(path, updated);
  } catch {}
}

const app = new SidecarApp();
const updates = createUpdateChecker();
const readConfig = file => JSON.parse(readFileSync(new URL(file, import.meta.url), 'utf8'));
const actions = readConfig('./actions.json');
const builtInQuotes = readConfig('./quotes.json');
const localizedQuotes = {
  zh: readConfig('./quotes-zh.json'),
  'zh-TW': readConfig('./quotes-zh-TW.json'),
  ja: readConfig('./quotes-ja.json')
};
const actionIds = actions.map(action => action.id);
const availableActionIds = new Set(actionIds);
const videoDirectory = fileURLToPath(new URL('../../assets/videos/', import.meta.url));
const framesDirectory = fileURLToPath(new URL('../../assets/states/', import.meta.url));
const skinPacks = discoverSkinPacksByCharacter();
const idleState = createIdleCycle([]);
let assets;

function resolveAssets(characterId, selection, routine) {
  const packs = skinPacks.get(characterId);
  const activeSkinId = resolveActiveSkinId(selection, routine, packs);
  return resolveCharacterAssets(actions, { characterId, framesDir: framesDirectory, videosDir: videoDirectory,
    target: 'sidecar', packs, activeSkinId });
}

let schedulePose = createPoseScheduler();
function assetsFor(characterId, selection, routine = evaluateRoutine()) {
  const id = resolveActiveSkinId(selection, routine, skinPacks.get(characterId));
  if (assets?.characterId !== characterId || assets.activeSkinId !== id) {
    if (assets?.characterId !== characterId) schedulePose = createPoseScheduler();
    assets = resolveAssets(characterId, selection, routine);
    assets.byId = new Map([...assets.actions, ...assets.variants].map(action => [action.id, action]));
    assets.rotation = workRotation(characterId, assets.byId.values());
    idleState.setActions(assets.actions);
  }
  return assets;
}
const hookOneShots = createHookOneShots();
const oneShotIds = new Set(actions.filter(action => action.oneShot).map(action => action.id));
const desktopLog = createLogger(join(dirname(desktopRuntimeDir), 'desktop.log'));
const desktopPet = createDesktopController(fileURLToPath(new URL('../../desktop/', import.meta.url)),
  { hostPid: process.ppid, onError: desktopLog });
let desktopTransition = 0;
let desktopHint = '';
let desktopTarget;

function desktopStatus() {
  const status = desktopPet.status();
  return { ...status, active: desktopTarget ?? status.running, hint: desktopHint };
}

function reconcileDesktop(config) {
  const transition = ++desktopTransition;
  desktopHint = '';
  desktopTarget = desktopMask(config) !== 0;
  const operation = desktopTarget ? desktopPet.ensureRunning() : desktopPet.ensureStopped();
  void operation.then(result => {
    if (transition === desktopTransition) desktopHint = result.hint || '';
  }).catch(() => {
    if (transition === desktopTransition) desktopHint = 'Could not reach the desktop pet controls. Try again.';
  }).finally(() => {
    if (transition === desktopTransition) desktopTarget = undefined;
  });
}

function loadClaudeQuotes() {
  const books = Object.fromEntries(Object.entries(getCharacter('claude').quotePaths).map(([id, file]) => {
    try { return [id, JSON.parse(readFileSync(file, 'utf8'))]; }
    catch { return [id, {}]; }
  }));
  const { en, ...localized } = books;
  return mergeLocalizedQuotes(actionIds, en, localized);
}

const claudeQuotes = loadClaudeQuotes();
function actionsWithQuotes() {
  const quoteBooks = mergeLocalizedQuotes(actionIds, builtInQuotes, localizedQuotes, readJson(customQuotesPath));
  const { states, ambient } = quoteBooks.en;
  const config = readUnifiedConfig();
  const { characterId, actions, activeSkinId, availableSkins, fallbackFrame } = assets ??
    resolveAssets('gemini', config.skin, evaluateRoutine());
  return {
    actions: actions.map(action => ({ ...action, quotes: states[action.id] })),
    claudeMenu: getCharacter('claude').actionFallback,
    characterId, activeSkinId, availableSkins, fallbackFrame, ambient, quoteBooks, claudeQuotes
  };
}

const saved = readJson(settingsPath);
let preferences = {
  petCount: Number.isSafeInteger(saved?.petCount) && saved.petCount >= 0 ? saved.petCount : 0
};
const contextSource = createContextSource({ pollMs: 750 });
const cycleApiValue = createCycleApiValueReader({
  findBrains: () => {
    const scoped = findHostAppDataDir();
    return (scoped ? [scoped] : findAppDataDirs()).map(dir => join(dir, 'brain'));
  },
  normalizeModel: modelSlug
});
const hostAppDataDir = findHostAppDataDir();
const conversationBubbles = createConversationBubbles((greetingDateKey, scene) =>
  claimRoutineGreeting('sidecar', greetingDateKey, scene));
const sleepTaps = createSleepTaps();
const petPokes = createPetPokes();
let visibleConversation;
let sleepyTapCount = 0;
const noticeStream = randomUUID();
let noticeId = 0;
const clips = createClipPlayback();
let sleepEdges = createSleepEdges();
let finishedReset;
let finishedError;
let lastWorkAt = 0;

function announce(bubbles, event, now, language) {
  bubbles.notice = { ...event, language, id: ++noticeId, expiresAt: now + bubbleDurationMs };
  bubbles.readyAt = now + minDisplayMs;
}
let manualOneShot;

let resetUntil = 0;
let quota = emptyQuota;
let lastAvailableQuota = emptyQuota;
let activeCount = 0;
let quotaRequest;
let queuedQuotaRequest;
let lastActivity = Date.now();
let lastBusy = 0;
let quotaUpdatedAt = 0;
let quotaChecked = false;
const resetMs = 8000;

const storedQuota = readJson(quotaSnapshotPath);
quota = freshQuota(storedQuota?.quota, storedQuota?.quotaUpdatedAt);
if (quota.available) {
  lastAvailableQuota = quota;
  quotaUpdatedAt = storedQuota.quotaUpdatedAt;
  quotaChecked = true;
}

function refreshQuota() {
  if (quotaRequest) {
    // Each caller waits for at most the active and one trailing command.
    queuedQuotaRequest ??= quotaRequest.then(() => {
      queuedQuotaRequest = undefined;
      return refreshQuota();
    });
    return queuedQuotaRequest;
  }
  quotaRequest = (async () => {
    const next = await fetchAgyQuota().catch(() => emptyQuota);
    const now = Date.now();
    if (next.available) {
      if (quotaSignals(lastAvailableQuota, next).reset) resetUntil = now + resetMs;
      quota = lastAvailableQuota = next;
      quotaUpdatedAt = now;
    } else {
      quota = freshQuota(lastAvailableQuota, quotaUpdatedAt, now);
    }
    quotaChecked = true;
    publishQuotaSnapshot();
  })().finally(() => { quotaRequest = null; });
  return quotaRequest;
}

function refreshConversations(stored = readJson(hookStatePath)) {
  const now = Date.now();
  const count = countRunningHookSessions(stored, now);
  if (count > 0 || activeCount > 0) lastBusy = now;
  activeCount = count;
  publishQuotaSnapshot();
}

function publishQuotaSnapshot() {
  if (!quotaChecked) return;
  try {
    const running = desktopPet.status().running;
    withFileLock(quotaSnapshotPath, () => {
      const now = Date.now();
      const { updatedAt = 0, ...previous } = readJson(quotaSnapshotPath) ?? {};
      const newer = previous.quotaUpdatedAt > quotaUpdatedAt;
      const selectedAt = newer ? previous.quotaUpdatedAt : quotaUpdatedAt;
      const selectedQuota = freshQuota(newer ? previous.quota : quota, selectedAt, now);
      const snapshot = {
        quota: selectedQuota, quotaUpdatedAt: selectedAt,
        activeCount: updatedAt > now ? previous.activeCount ?? activeCount : activeCount,
        lastBusy: Math.max(previous.lastBusy ?? 0, lastBusy),
        resetUntil: Math.max(previous.resetUntil ?? 0, resetUntil)
      };
      if (newer) {
        quota = lastAvailableQuota = selectedQuota;
        quotaUpdatedAt = selectedAt;
      }
      if (!running && JSON.stringify(previous) === JSON.stringify(snapshot)) return;
      writeJson(quotaSnapshotPath, { ...snapshot, updatedAt: Math.max(updatedAt, now) });
    });
  } catch {
    // A storage failure should not interrupt the native pane.
  }
}

function requestedConversation(data) {
  return isConversationId(data?.conversationId) ? data.conversationId
    : (data?.explicitEmpty === true || data?.explicitEmpty === 'true') &&
        (data.conversationId === null || data.conversationId === undefined)
      ? null : undefined;
}

function paneConversation(data) {
  const requested = requestedConversation(data);
  return requested === undefined && isConversationId(app.config?.conversationId) ? app.config.conversationId : requested;
}

let lastContextActivation;

function contextFor(data, hook, now, activate = false) {
  const requestedId = requestedConversation(data);
  const id = paneConversation(data);
  const activeHook = isConversationId(hook?.conversationId) ? hook : hook?.contextActivity;
  const selected = id === undefined ? readActiveConversation(undefined, undefined, now) : id;
  const hookAppDataDir = id === undefined && typeof activeHook?.appDataDir === 'string' &&
    isAbsolute(activeHook.appDataDir) && (!selected || activeHook.conversationId === selected)
    ? activeHook.appDataDir : undefined;
  const target = contextSource.select(selected, activeHook, hookAppDataDir ?? hostAppDataDir);
  const activity = activeHook?.eventId ?? activeHook?.updatedAt;
  const activatedAt = data?.activatedAt ?? now;
  const newActivation = activate && (lastContextActivation?.id !== id ||
    lastContextActivation?.activatedAt !== activatedAt);
  const context = contextSource.read(target, activity, { force: newActivation });
  try {
    const foreground = activate && reportVisibleConversation({
      conversationId: id, explicitEmpty: requestedId === null,
      activatedAt, appDataDir: target.appDataDir
    }, undefined, now);
    if (foreground) lastContextActivation = { id, activatedAt };
    // An inactive pane may render its own context without replacing the desktop's copy.
    const leasedId = readActiveConversation(undefined, undefined, now);
    const mayPublish = foreground ? leasedId === id : id === undefined && leasedId === undefined;
    const stored = mayPublish && readContextSnapshot(undefined, now);
    if (mayPublish && context.etag && (stored?.context.etag !== context.etag ||
        stored?.appDataDir !== target.appDataDir || stored?.activity !== activity)) {
      writeContextSnapshot({ context, appDataDir: target.appDataDir, activity }, undefined, now);
    }
  } catch {
    // The sidebar remains usable if shared runtime storage is unavailable.
  }
  return context;
}

function snapshot(data, now = Date.now(), announceEvents = true, context) {
  clips.expire(now);
  const pane = paneConversation(data);
  const foreground = pane === undefined ? readActiveConversation(undefined, undefined, now) : pane;
  const hook = readHookState(undefined, undefined, now, foreground);
  const conversation = foreground === undefined ? hook?.conversationId : foreground;
  const changedConversation = conversation !== visibleConversation;
  if (changedConversation) {
    manualOneShot = undefined;
    visibleConversation = conversation;
    schedulePose = createPoseScheduler();
    sleepEdges = createSleepEdges();
    sleepTaps.reset();
    petPokes.reset();
    lastWorkAt = 0;
  }
  const bubbles = conversationBubbles(conversation);
  const hookWork = leasedWork(hook, now);
  const hookOneShot = hookOneShots.resolve(hook, now);
  const stoppedWithError = hook?.event === 'Stop' && hook.state === 'error' && now - hook.updatedAt < 6000;
  const activityAt = Math.max(lastActivity, lastWorkAt, foreground === undefined ? lastBusy : 0, hook?.updatedAt || 0);
  const presentation = readUnifiedConfig();
  const routine = evaluateRoutine(new Date(now));
  context ??= contextFor(data, hook, now);
  // Use the same model as Context, independent of the pet and its quota ring.
  const apiModel = conversation && context?.conversationId === conversation && context.model ||
    (conversation && hook?.conversationId === conversation && hook.modelSlug) || '';
  const activeProvider = ['gemini', 'claude'].find(family => matchesPoolFamily(apiModel, family)) ?? null;
  const apiFamily = presentation.apiProvider === 'auto' ? activeProvider : presentation.apiProvider;
  const apiValue = conversation && context?.conversationId === conversation && context.apiValue
    ? presentation.apiProvider === 'auto' ? context.apiValue : context.apiByProvider?.[apiFamily] ?? null
    : null;
  const apiCycleId = apiFamily ? apiFamily + ':' + presentation.apiPeriod : null;
  const selected = characterForConversation(presentation, context, hook, conversation);
  const characterId = clips.active && !changedConversation && presentation.characterMode === 'auto' && assets
    ? assets.characterId : selected.id;
  if (assets && assets.characterId !== characterId) {
    clips.cancel(now);
    manualOneShot = undefined;
    petPokes.reset();
    sleepTaps.reset();
    sleepEdges = createSleepEdges();
    bubbles.notice = undefined;
  }
  const selection = presentation[getCharacter(characterId).skinKey];
  const activeAssets = clips.active && assets ? assets : assetsFor(characterId, selection, routine);
  const { petCount } = preferences;
  const pinned = presentation.pinned ?? 'idle';
  const settings = {
    autoMode: presentation.autoMode, sfxEnabled: presentation.sfxEnabled, showBubble: presentation.showBubble,
    quietBubbles: presentation.quietBubbles, showQuota: presentation.showSidecarQuotaCard
  };
  const { language } = presentation;
  if (bubbles.notice && (bubbles.notice.language !== language ||
      !settings.showBubble && !bubbles.notice.interactive)) bubbles.notice = undefined;
  const currentQuota = freshQuota(quota, quotaUpdatedAt, now);
  const { low: quotaLow, tier: quotaTier, poolLabel } = boundQuotaTier(currentQuota, presentation.quotaSelection);
  const globalBusy = foreground === undefined && activeCount > 0;
  const followTask = settings.autoMode || pinned === 'sleeping' && Boolean(hookWork);
  const error = followTask && hook?.errorUntil > now;
  const recovering = isWorkRecovering(hook, now);
  let state = 'idle';
  if (!followTask) state = pinned;
  else if (error && finishedError !== hook.errorUntil) state = 'error';
  else if (hookOneShot) state = hookOneShot.state;
  else if (resetUntil > now && finishedReset !== resetUntil) state = 'reset_hype';
  else if (hookWork || (!stoppedWithError && globalBusy)) state = hookWork || 'thinking';
  else state = idleState(now, activityAt, !clips.active && !recovering, { routine, quotaTier });
  const work = followTask ? hookWork || (globalBusy && !stoppedWithError ? 'thinking' : null)
    : isWorking(pinned) ? pinned : null;
  const poke = petPokes.resolve(work, now);
  if (followTask && work) lastWorkAt = now;
  const completion = settings.autoMode
    ? completionCue(state, state === 'reset_hype' ? resetUntil : hook?.eventId, !!hookOneShot?.token) : null;
  const taskState = work || hookOneShot?.token || ['error', 'reset_hype', 'sleeping'].includes(state);
  const announcement = bubbles.nextEvent({
    state: settings.autoMode && taskState ? state : 'idle',
    eventId: hook?.eventId,
    turnId: settings.autoMode && hookWork ? hook.turnId : undefined,
    bubbleEvents: settings.autoMode ? hook?.bubbleEvents : undefined,
    quotaLow, quotaTier, quotaLabel: poolLabel && quotaName(language, poolLabel), availableActionIds,
    activityAt, routine, work, recovering, autoMode: settings.autoMode,
    idleEligible: settings.autoMode && !clips.active && !manualOneShot && !taskState
  }, now, settings.quietBubbles, {
    enabled: settings.showBubble,
    ready: !poke?.token && announceEvents && now >= bubbles.readyAt
  });
  if (announcement) {
    const { id, text, prefix, ambient } = announcement;
    announce(bubbles, { action: id, text, prefix, ambient }, now, language);
  }
  if (manualOneShot?.until <= now || error) manualOneShot = undefined;
  if (error) petPokes.reset();
  const sleepEdge = sleepEdges(state, { routine, hasActiveWork: Boolean(hookWork || globalBusy), availableActionIds,
    eligible: settings.autoMode && !recovering && !error && !work && !hookOneShot?.token &&
      state !== 'reset_hype' && !poke && !manualOneShot });
  let candidate;
  if (error && finishedError !== hook.errorUntil) {
    const until = hook.errorUntil;
    candidate = { id: 'error', key: 'error:' + until, complete: () => { finishedError = until; } };
  } else if (poke && !error) {
    candidate = { id: poke.id, key: poke.token, complete: () => petPokes.finish(poke.token) };
  } else if (manualOneShot) {
    const manual = manualOneShot;
    candidate = { id: manual.id, key: manual, complete: () => {
      if (manualOneShot === manual) manualOneShot = undefined;
    } };
  } else if (settings.autoMode && state === hookOneShot?.state && hookOneShot.token) {
    const { token } = hookOneShot;
    candidate = { id: state, key: 'hook:' + token, complete: () => hookOneShots.finish(token) };
  } else if (state === 'reset_hype' && settings.autoMode) {
    const reset = resetUntil;
    candidate = { id: state, key: 'reset:' + reset, complete: () => { finishedReset = reset; } };
  } else if (sleepEdge && !clips.active) {
    candidate = { id: sleepEdge, key: {}, sleepEdge: true };
  } else if (settings.autoMode && !taskState) {
    const key = idleState.clipKey(state);
    if (key !== undefined) {
      const ambientAction = state;
      candidate = { id: ambientAction, routineAmbient: true, key: 'ambient:' + key, ambientVideo: idleState.isVideo(ambientAction),
        complete: at => idleState.finish(ambientAction, at, key) };
    }
  }
  const previousClip = clips.active;
  const clip = clips.resolve(candidate, now, {
    interrupt: candidate?.id === 'error' && previousClip?.key !== candidate.key ||
      Boolean(poke && previousClip?.key !== poke.token) ||
      previousClip?.routineAmbient && (!settings.autoMode || manualOneShot || state === 'reset_hype') ||
      previousClip?.sleepEdge && (work || recovering || hookOneShot?.token || !settings.autoMode || manualOneShot || state === 'reset_hype')
  });
  const autoPose = schedulePose(state, now, {
    work: followTask && isWorking(state) ? work : null, immediate: !followTask,
    recovering, covered: Boolean(clip), rotation: activeAssets.rotation
  });
  state = clip?.id ?? (candidate && candidate.id === autoPose ? 'idle' : autoPose);
  if (state !== 'sleeping') {
    sleepTaps.reset();
    if (bubbles.notice?.dream) bubbles.notice = undefined;
  }
  return {
    state, work, pinned, petCount, sleepyTapCount, settings, activeCount,
    action: activeAssets.byId.get(state) ?? activeAssets.byId.get('idle'),
    characterId, activeSkinId: activeAssets.activeSkinId, availableSkins: activeAssets.availableSkins,
    characterMode: presentation.characterMode, characterEvidence: characterId === selected.id ? selected.reason : undefined,
    roleDuetMedia: duetMedia, combinedDuets,
    duetChildConversation: hook?.mainConversation === false, parallelDuet: readParallelDuet(conversation, now),
    duetInferredConversation: foreground === undefined,
    duetInferredWork: foreground === undefined && hook?.mainConversation === true && Boolean(hookWork),
    exhaustedDuetFamilies: exhaustedQuotaFamilies(currentQuota, now),
    fallbackFrame: activeAssets.fallbackFrame, conversationId: conversation, noticeStream,
    notice: bubbles.notice?.expiresAt > now ? bubbles.notice : null,
    language, display: presentation, completion, showContext: presentation.showSidecarContextCard,
    update: updates.available(presentation.checkUpdates),
    context,
    apiValue, activeProvider,
    apiCycleId,
    apiValueCycle: apiCycleId && cycleApiValue.read(
      apiCycleId, quotaPool(currentQuota, apiCycleId),
      now, conversation, context?.etag
    ),
    oneShotToken: clip?.token,
    ambientVideo: clip?.ambientVideo === true,
    immediateAction: Boolean(clip && poke && clip.key === poke.token),
    desktopPet: desktopStatus(),
    desktopSide: presentation.side,
    quotaSelection: presentation.quotaSelection,
    quota: {
      available: currentQuota.available,
      groups: quotaGroups.map(({ name, entries }) => ({
        name,
        rows: entries.map(({ id, period }) => {
          const pool = quotaPool(currentQuota, id);
          return {
            id, period,
            fraction: pool?.fraction ?? null,
            percentage: pool ? formatPercent(pool.fraction) : '—',
            countdown: formatCountdown(pool?.resetTime, now, language),
            meter: weeklyQuotaMeter({ id, fraction: pool?.fraction, resetTime: pool?.resetTime }, presentation, now)
          };
        })
      }))
    },
    hook: hook && {
      tool: hook.errorUntil > now ? hook.errorTool : hook.tool,
      event: hook.event, eventId: hook.eventId, updatedAt: hook.updatedAt, welcome: hook.welcome && hook.until > now,
      relevant: Boolean(hookWork) || hook.errorUntil > now
    }
  };
}

function save(patch) {
  // Migrate shared keys before replacing the old sidebar preferences.
  readUnifiedConfig();
  const next = { ...preferences, ...patch };
  writeJson(settingsPath, next);
  preferences = next;
}

function interact() {
  lastActivity = Date.now();
  return lastActivity;
}

const mime = {
  '.html': 'text/html; charset=utf-8',
  '.css': 'text/css; charset=utf-8',
  '.js': 'application/javascript; charset=utf-8',
  '.mjs': 'application/javascript; charset=utf-8',
  '.json': 'application/json; charset=utf-8',
  '.png': 'image/png',
  '.webm': 'video/webm'
};
const noStore = { 'Cache-Control': 'no-store' };

function jsonResponse(data, status = 200) {
  return new Response(JSON.stringify(data), { status, contentType: mime['.json'], headers: noStore });
}

function staticFile(file) {
  return () => {
    try {
      return new Response(readFileSync(new URL(file, import.meta.url)), {
        contentType: mime[extname(file)], headers: noStore
      });
    } catch {
      return new Response('Not found', { status: 404, headers: noStore });
    }
  };
}

function browserAppBundle() {
  const strip = src => src
    .replace(/^\s*import\s+[\s\S]*?from\s+['"][^'"]+['"];?\s*$/gm, '')
    .replace(/^export\s+(?=(?:async\s+)?(?:function|const|let|var|class)\b)/gm, '');
  return () => {
    try {
      const parts = ['i18n.mjs', 'quotes.mjs', 'sfx.mjs', 'quota.mjs', 'quota-format.mjs',
        '../../scripts/context-display.mjs',
        '../../desktop/quote-throttle.mjs', '../../scripts/role-duet.mjs', '../../scripts/lru-cache.mjs', '../../scripts/loop-boundary.mjs', 'app.js']
        .map(file => strip(readFileSync(new URL('./' + file, import.meta.url), 'utf8')));
      const body = '(() => {\n"use strict";\n' + parts.join('\n') + '\n})();\n';
      return new Response(body, { contentType: mime['.js'], headers: noStore });
    } catch {
      return new Response('Not found', { status: 404, headers: noStore });
    }
  };
}

app.page('/', staticFile('./index.html'));
app.api('/app.js', browserAppBundle(), 'GET');
for (const file of ['styles.css', 'quotes.mjs', 'i18n.mjs', 'sfx.mjs']) {
  app.api('/' + file, staticFile('./' + file), 'GET');
}
app.api('/actions.json', () => jsonResponse(actionsWithQuotes().actions), 'GET');
app.api('/api/actions', () => jsonResponse(actionsWithQuotes()), 'GET');

// The SDK routes are exact. Only catalog assets and validated pack media reach this table.
const defaultAssets = ['gemini', 'claude'].map(id => resolveAssets(id, 'default', evaluateRoutine()));
const duetMedia = Object.fromEntries(defaultAssets.map(pack => [pack.characterId, roleDuetMedia(pack)]));
const { urls: combinedDuets, routes: duetRoutes } = discoverDuetVideos();
const routes = new Map([...defaultAssets.flatMap(pack => [...pack.staticRoutes]), ...duetRoutes]);
for (const [route, asset] of routes) {
  app.api(route, () => {
    try {
      const content = readRoutedAsset(route, asset);
      if (content) return new Response(content, { contentType: mime[extname(route)], headers: noStore });
    } catch {
      // An asset may be removed while the sidecar is running.
    }
    return new Response('Not found', { status: 404, headers: noStore });
  }, 'GET');
}
app.api('/assets/logo.png', staticFile('../../assets/logo.png'), 'GET');
app.api('/api/state', data => snapshot(data), 'GET');
app.api('/api/conversation/visible', data => {
  const now = Date.now();
  return snapshot(data, now, true, contextFor(data, readHookState(undefined, undefined, now, paneConversation(data)), now, true));
}, 'POST');
function saveShared(data, patch) {
  if (!setUnifiedConfig(patch)) return jsonResponse({ error: 'Invalid setting or storage busy.' }, 400);
  const config = readUnifiedConfig();
  if (displayKeys.some(key => Object.hasOwn(patch, key)) ||
      Object.hasOwn(patch, 'quotaRingDisplay') || Object.hasOwn(patch, 'contextRingDisplay')) {
    if (desktopMask(config) !== 0) {
      try { clearAutoStartDismissed(); } catch {}
    }
    reconcileDesktop(config);
  }
  if (patch.checkUpdates === true) void updates.check();
  return snapshot(data);
}

app.api('/api/updates/check', async () => jsonResponse(await updates.check(true)), 'POST');
app.api('/api/updates/dismiss', data => {
  if (!updates.dismiss(data?.version)) return jsonResponse({ error: 'Could not save the dismissal.' }, 409);
  return snapshot(data);
}, 'POST');

app.api('/api/desktop-pet/toggle', data => {
  const current = readUnifiedConfig();
  const mask = desktopMask(current);
  const startConfigured = mask && !desktopStatus().active;
  const now = Date.now();
  // Publish before restoring the desktop mask or spawning Electron.
  const context = (startConfigured || !mask || !current.showPet) &&
    contextFor(data, readHookState(undefined, undefined, now, paneConversation(data)), now, true);
  let saved = true;
  if (startConfigured) {
    if (!current.showPet) saved = setUnifiedConfig({ showPet: true });
  } else if (mask && !current.showPet) {
    saved = setUnifiedConfig({ showPet: true });
  } else {
    saved = toggleDesktopMask();
    if (saved && !mask && !readUnifiedConfig().showPet) {
      saved = setUnifiedConfig({ showPet: true });
    }
  }
  if (!saved) {
    return jsonResponse({ error: 'Could not save desktop visibility.' }, 409);
  }
  const config = readUnifiedConfig();
  if (desktopMask(config) !== 0) {
    try { clearAutoStartDismissed(); } catch {}
  }
  reconcileDesktop(config);
  return snapshot(data, now, true, context || undefined);
}, 'POST');
app.api('/api/desktop-pet/side', data => saveShared(data, { side: data?.side }), 'POST');
app.api('/api/presentation', data => {
  if (typeof data?.key !== 'string') return jsonResponse({ error: 'Invalid setting or storage busy.' }, 400);
  return saveShared(data, { [data.key]: data.value });
}, 'POST');
app.api('/api/context/visibility', data => saveShared(data, { showContextRing: data?.visible }), 'POST');
app.api('/api/quota/selection', data => saveShared(data, { quotaSelection: data?.id }), 'POST');
app.api('/api/desktop-pet/toy', data => {
  const { kind } = data ?? {};
  const config = readUnifiedConfig();
  if (![null, 'feather', 'yarn'].includes(kind) || (kind && !config.showPet)) {
    return jsonResponse({ error: 'Choose a toy while the desktop pet is visible.' }, 400);
  }
  writeJson(desktopToyPath, { kind, id: randomUUID(), requestedAt: Date.now() });
  if (kind) reconcileDesktop(config);
  return snapshot(data);
}, 'POST');
app.api('/api/action/finished', data => {
  const { token } = data;
  const now = Date.now();
  clips.finish(token, now);
  return snapshot(data, now);
});
app.api('/api/activity', data => snapshot(data, interact()));
app.api('/api/action', data => {
  const { action } = data;
  if (action === 'pet') {
    const now = Date.now();
    const current = snapshot(data, now, false);
    const bubbles = conversationBubbles(current.conversationId);
    if (current.state === 'sleeping' && !sleepTaps.tap(now)) {
      sleepyTapCount++;
      announce(bubbles, { action: 'sleeping', interactive: true, dream: true }, now, current.language);
      return snapshot(data, now, false);
    }
    const reaction = petPokes.react(current.work, now, current.language, availableActionIds);
    if (!reaction) return current;
    if (isPetting(reaction.id)) {
      save({ petCount: preferences.petCount + 1 });
      announce(bubbles, { action: reaction.id, interactive: true }, now, current.language);
    } else {
      const book = current.characterId === 'claude'
        ? claudeQuotes[current.language] ?? claudeQuotes.en : localizedQuotes[current.language] ?? builtInQuotes;
      const text = reaction.reason ? book.pout?.[reaction.reason]
        : current.characterId === 'claude' ? undefined : reaction.text;
      const action = current.characterId === 'claude' && !reaction.reason ? current.work ?? reaction.id : reaction.id;
      announce(bubbles, { action, text, interactive: true }, now, current.language);
    }
    return { ...snapshot(data, interact(), false), sfxCue: isPetting(reaction.id) ? 'pet' : 'poke' };
  } else if (oneShotIds.has(action)) {
    petPokes.reset();
    manualOneShot = { id: action, until: Date.now() + oneShotMs };
    clips.cancel(Date.now());
  } else if (action === 'auto' || actionIds.includes(action)) {
    manualOneShot = undefined;
    if (!setUnifiedConfig({ autoMode: action === 'auto', pinned: action === 'auto' ? null : action })) {
      return jsonResponse({ error: 'Could not save the action.' }, 409);
    }
    petPokes.reset();
    clips.cancel(Date.now());
  } else {
    return new Response('{"error":"Unknown action"}', {
      status: 400, contentType: mime['.json']
    });
  }
  return { ...snapshot(data, interact()), immediateAction: true, sfxCue: soundForAction(action) };
});
app.api('/api/settings', data => {
  const { autoMode, showQuota, showBubble, quietBubbles, sfxEnabled } = data ?? {};
  const patch = Object.fromEntries(Object.entries({
    autoMode, showSidecarQuotaCard: showQuota, showBubble, quietBubbles, sfxEnabled
  }).filter(([, value]) => typeof value === 'boolean'));
  return Object.keys(patch).length ? saveShared(data, patch) : snapshot(data, interact());
});
app.api('/api/quota/refresh', async data => {
  interact();
  await refreshQuota();
  return snapshot(data);
});

let lastStopId = readJson(hookStatePath)?.lastStopEvent?.id;

await app.run();
if (process.env.GEMINI_CHAN_DISABLE_AUTOSTART !== '1') {
  const initialConfig = readUnifiedConfig();
  if (initialConfig.autoStartDesktop && desktopMask(initialConfig) !== 0 &&
      desktopPet.status().available && !desktopPet.status().running &&
      // Share the single launch gate with the hook entry point so two
      // simultaneous sessions cannot spawn a second Electron instance.
      claimAutoStartAttempt(undefined, undefined, undefined, { currentHostPid: process.ppid, respectDismissal: true })) {
    reconcileDesktop(initialConfig);
  }
}
watchFile(quotaRefreshPath, { interval: 1000, persistent: false }, current => {
  if (current.mtimeMs) void refreshQuota();
});
watchFile(hookStatePath, { interval: 500, persistent: false }, () => {
  const stored = readJson(hookStatePath);
  refreshConversations(stored);
  const stopId = stored?.lastStopEvent?.id;
  if (stopId && stopId !== lastStopId) {
    lastStopId = stopId;
    void refreshQuota();
  }
});
refreshConversations();
void refreshQuota();
setInterval(refreshQuota, quotaRefreshIntervalMs).unref();
setInterval(refreshConversations, 5000).unref();
void updates.check();
setInterval(() => void updates.check(), quotaRefreshIntervalMs).unref();
