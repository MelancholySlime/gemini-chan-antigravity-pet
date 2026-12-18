import { randomUUID } from 'node:crypto';
import { fileURLToPath } from 'node:url';
import { dirname, isAbsolute, join } from 'node:path';
import { createPoseScheduler, isWorkRecovering, isWorkPhase, leasedWork, workRotation } from '../../scripts/pose-scheduler.mjs';
import { createContextEngine } from '../../scripts/context-engine.mjs';
import {
  contextSnapshotPath, customQuotesPath, hookStatePath, isConversationId, quotaRefreshPath, quotaSnapshotPath,
  readActiveConversation, readContextSnapshot, readConversationAppData, readHookState, readJson, readParallelDuet, writeJson
} from '../../scripts/runtime-paths.mjs';
import { createHookOneShots, createIdleCycle } from '../../sidecars/gemini_chan/idle.mjs';
import { boundQuotaTier, exhaustedQuotaFamilies, freshQuota, quotaPool } from '../../sidecars/gemini_chan/quota.mjs';
import { createQuotePicker } from '../../sidecars/gemini_chan/quotes.mjs';
import { trackQuotaStep } from '../quota.mjs';

const root = fileURLToPath(new URL('../../', import.meta.url));
export const characterPack = {
  name: 'Gemini-chan',
  actionsPath: join(root, 'sidecars/gemini_chan/actions.json'),
  quotesPath: join(root, 'sidecars/gemini_chan/quotes.json'),
  localizedQuotesPaths: Object.fromEntries(['zh', 'zh-TW', 'ja'].map(language => [
    language, join(root, 'sidecars/gemini_chan', 'quotes-' + language + '.json')
  ])),
  framesDir: join(root, 'assets/states'),
  logoPath: join(root, 'assets/logo.png'),
  customQuotesPath
};

export function createAntigravityAdapter(character, {
  stateFile = hookStatePath, quotaFile = quotaSnapshotPath, refreshFile = quotaRefreshPath,
  clock = Date.now, random = Math.random, activeConversationFile = join(dirname(stateFile), 'active-conversation.json'),
  contextFile = contextSnapshotPath,
  readContext
} = {}) {
  const contextEngine = createContextEngine({ clock });

  function contextFor(hook, now) {
    if (readContext) return readContext(undefined, hook?.contextActivity);
    const activeHook = isConversationId(hook?.conversationId) ? hook : hook?.contextActivity;
    const foreground = readActiveConversation(activeConversationFile, undefined, now);
    const id = foreground !== undefined ? foreground : readActiveConversation(activeConversationFile, activeHook, now);
    const activity = activeHook?.eventId ?? activeHook?.updatedAt;
    const shared = readContextSnapshot(contextFile, now);
    const snapshotHost = typeof shared?.appDataDir === 'string' && isAbsolute(shared.appDataDir)
      ? shared.appDataDir : undefined;
    const hookHost = typeof activeHook?.appDataDir === 'string' && isAbsolute(activeHook.appDataDir) &&
      (!id || activeHook.conversationId === id) ? activeHook.appDataDir : undefined;
    const activeHost = readConversationAppData(activeConversationFile);
    const appDataDir = foreground !== undefined ? (activeHost ?? hookHost) : (hookHost ?? activeHost);
    const target = contextEngine.select(id, appDataDir ?? snapshotHost, activity);
    if (shared && shared.context.conversationId === target.id && shared.appDataDir === target.appDataDir &&
        shared.activity === activity) return shared.context;
    return contextEngine.read(target, activity);
  }

  const idleState = createIdleCycle(character.actions, random);
  const hookOneShots = createHookOneShots();
  let schedulePose = createPoseScheduler();
  let previousConversation;
  let activityAt = clock();
  let lastWorkAt = 0;
  let quotaBaseline;

  let rotation;
  let pickers;
  function setCharacter(pack) {
    character = pack;
    pickers = Object.fromEntries(Object.entries(pack.quoteBooks ?? { en: pack.quotes })
      .map(([language, quotes]) => [language, createQuotePicker(quotes, random)]));
    schedulePose = createPoseScheduler();
    setActions(pack.actions, pack.variants);
  }
  function setActions(actions, variants = []) {
    idleState.setActions(actions);
    rotation = character.characterId ? workRotation(character.characterId, [...actions, ...variants]) : undefined;
  }
  setCharacter(character);
  return {
    followLabel: 'Auto · Follow Antigravity',
    idleAction: 'idle',
    setActions, setCharacter,
    petAction: 'petting',
    pickQuote: (id, ambient, language) => (pickers[language] ?? pickers.en)(id, ambient),
    interact() { activityAt = clock(); },
    finishOneShot: token => hookOneShots.finish(token),
    coverPose() { schedulePose('idle', clock(), { covered: true }); },
    refreshQuotas() {
      writeJson(refreshFile, { id: randomUUID(), requestedAt: clock() });
    },
    snapshot(ambientChatter, quotaSelection = 'gemini:5h', showContext = true, covered = false, resolvePack) {
      const now = clock();
      const foreground = readActiveConversation(activeConversationFile, undefined, now);
      const hook = readHookState(stateFile, activeConversationFile, now, foreground);
      const conversationId = foreground === undefined ? hook?.conversationId : foreground;
      if (conversationId !== previousConversation) {
        previousConversation = conversationId;
        lastWorkAt = 0;
        schedulePose = createPoseScheduler();
      }
      const context = showContext || resolvePack ? contextFor(hook, now) : null;
      const pack = resolvePack?.(context, hook, conversationId);
      if (pack && pack !== character) setCharacter(pack);
      const hookWork = leasedWork(hook, now);
      const hookOneShot = hookOneShots.resolve(hook, now);
      const status = readJson(quotaFile);
      const recent = now - status?.updatedAt < 15_000 ? status : null;
      const quota = freshQuota(status?.quota, status?.quotaUpdatedAt, now);
      const { low: quotaLow, tier: quotaTier } = boundQuotaTier(quota, quotaSelection);
      const primaryPool = quotaPool(quota, quotaSelection);
      const step = trackQuotaStep(quotaBaseline, primaryPool);
      quotaBaseline = step.baseline;
      const globalBusy = foreground === undefined && recent?.activeCount > 0;
      const lastActivity = Math.max(activityAt, lastWorkAt, hook?.updatedAt || 0,
        foreground === undefined ? recent?.lastBusy || 0 : 0);
      let state;
      if (hook?.errorUntil > now) state = 'error';
      else if (hookOneShot) state = hookOneShot.state;
      else if (recent?.resetUntil > now) state = 'reset_hype';
      else if (hookWork) state = hookWork;
      else if (globalBusy && !(hook?.event === 'Stop' && hook.state === 'error' && now - hook.updatedAt < 6000)) state = 'thinking';
      else {
        state = idleState(now, lastActivity, ambientChatter, { quotaTier });
      }
      const work = isWorkPhase(state) ? state : null;
      const recovering = isWorkRecovering(hook, now);
      if (work) lastWorkAt = now;
      return {
        state, work, hasActiveWork: Boolean(hookWork || work), conversationId,
        pose: schedulePose(state, now, { work, recovering, covered, rotation }),
        hookOneShotToken: state === hookOneShot?.state ? hookOneShot.token : undefined,
        errorUntil: hook?.errorUntil, resetUntil: recent?.resetUntil, event: hook?.event, eventId: hook?.eventId, activityAt: lastActivity,
        turnId: hookWork ? hook.turnId : undefined,
        completedTurnId: hook?.until > now ? hook.completedTurnId : undefined,
        bubbleEvents: hook?.bubbleEvents,
        activityHookAt: hookWork || ['done', 'proud', 'spin', 'error'].includes(hook?.state)
          ? hook.updatedAt : undefined,
        context: showContext ? context : null,
        quota, primaryPool, quotaLow, quotaTier, recovering,
        duetChildConversation: hook?.mainConversation === false,
        parallelDuet: readParallelDuet(conversationId, now, stateFile),
        duetInferredConversation: foreground === undefined,
        duetInferredWork: foreground === undefined && hook?.mainConversation === true && Boolean(hookWork),
        exhaustedDuetFamilies: exhaustedQuotaFamilies(quota, now),
        quotaAlert: quotaLow ? step.alert : undefined
      };
    }
  };
}
