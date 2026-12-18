import { readFileSync, realpathSync } from 'node:fs';
import { randomUUID } from 'node:crypto';
import { dirname, join } from 'node:path';
import { fileURLToPath } from 'node:url';
import { createLogger } from '../desktop/logger.mjs';
import { resolveHookAppDataDir } from './context-engine.mjs';
import {
  claimAutoStartAttempt, desktopAutoStartPath, desktopMask, desktopPidPath, desktopRuntimeDir,
  isConversationId, readUnifiedConfig, updateHookState
} from './runtime-paths.mjs';
import { launchDesktopDetached, liveDesktopInstance, recordedDesktopHost } from './desktop-pet.mjs';
import { hookWorkPhase, toolWorkPhase, workPoseMs } from './pose-scheduler.mjs';

import { normalizeCharacterModel } from './character-selection.mjs';

const errorMs = 3200;
const doneMs = 6000;

function failed(payload) {
  const exitCode = payload.exitCode ?? payload.exitStatus ?? payload.toolResult?.exitCode;
  return Boolean(payload.error || payload.toolResult?.error ||
    payload.canceled === true || payload.cancelled === true ||
    (exitCode != null && exitCode !== '' && Number.isFinite(Number(exitCode)) && Number(exitCode) !== 0));
}

const contextEvents = new Set(['SessionStart', 'PreInvocation', 'PreToolUse', 'PostToolUse', 'PostInvocation', 'Stop']);

function nextState(payload, previous, now) {
  const event = payload.hookEventName;
  const id = payload.conversationId ?? payload.conversation_id;
  const conversationId = isConversationId(id) ? id : null;
  const eventId = randomUUID();
  const old = previous?.conversationId === conversationId ? previous : null;
  const appDataDir = resolveHookAppDataDir(payload) ?? old?.appDataDir ?? null;
  const contextActivity = conversationId && contextEvents.has(event)
    ? { conversationId, updatedAt: now, eventId, ...(appDataDir && { appDataDir }) } : previous?.contextActivity;
  const rawTool = payload.toolCall?.name;
  const tool = typeof rawTool === 'string' && /^[\w.:/-]{1,160}$/.test(rawTool)
    ? rawTool.toLowerCase().replace(/^(?:client:|mcp:[^:]+:|default_api:|cortex_step_type_)+/, '') : null;
  const relevantTool = tool || (event === 'PreToolUse' ? null : old?.tool) || null;
  const previousWork = hookWorkPhase(old);
  const work = relevantTool ? toolWorkPhase(relevantTool)
    : (event !== 'PreToolUse' && previousWork) || 'thinking';
  const stopReason = String(payload.terminationReason || '').toUpperCase()
    .replace(/^EXECUTOR_TERMINATION_REASON_/, '');
  const rootId = payload.rootConversationId ?? payload.root_conversation_id;
  const parentId = payload.parentConversationId ?? payload.parent_conversation_id;
  const isChild = Boolean(parentId || payload.isSubagent === true || (rootId && rootId !== conversationId));
  const mainConversation = isChild ? false : isConversationId(rootId) && rootId === conversationId ? true : old?.mainConversation;
  const modelEvent = event === 'SessionStart' || event === 'PreInvocation';
  const modelSlug = mainConversation === false ? undefined : modelEvent
    ? normalizeCharacterModel(payload.modelName) : (old?.appDataDir ?? null) === appDataDir ? old?.modelSlug : undefined;
  const state = {
    ...(conversationId && modelSlug && { modelSlug }),
    ...(conversationId && mainConversation !== undefined && { mainConversation }),
    conversationId, ...(appDataDir && { appDataDir }), contextActivity, event, state: 'idle', tool: null, updatedAt: now, eventId,
    turnId: old?.turnId ?? null,
    turnStartedAt: old?.turnStartedAt ?? null,
    turnToolCount: old?.turnToolCount ?? 0,
    bubbleEvents: (old?.bubbleEvents ?? []).filter(item => item.until > now).slice(-7),
    until: null, errorUntil: old?.errorUntil > now ? old.errorUntil : null,
    errorTool: old?.errorUntil > now ? old.errorTool : null,
    recoveryUntil: old?.turnId && old.recoveryUntil > now ? old.recoveryUntil : null,
    welcome: false
  };

  const turnId = state.turnId ?? state.eventId;
  const record = (id, start = false) => {
    const eventId = start ? state.eventId + ':start' : state.eventId;
    state.bubbleEvents.push({ id, eventId, until: now + doneMs, ...(start && { turnId }) });
  };
  const start = id => {
    if (!old?.turnId) {
      record(id, true);
      state.turnStartedAt = now;
      state.turnToolCount = 0;
      state.errorUntil = state.errorTool = state.recoveryUntil = null;
    }
  };

  switch (event) {
    case 'SessionStart':
      return { ...state, turnId: null, turnStartedAt: null, turnToolCount: 0, bubbleEvents: [], welcome: true, state: 'wave', until: now + doneMs, errorUntil: null, errorTool: null, recoveryUntil: null };
    case 'PreInvocation':
      start('thinking');
      return { ...state, turnId, state: (old?.turnId && previousWork) || 'thinking', tool: old?.turnId ? old.tool : null };
    case 'PreToolUse':
      start(work);
      return { ...state, turnId, state: work, tool, turnToolCount: state.turnToolCount + 1 };
    case 'PostToolUse':
    case 'PostInvocation': {
      start(work);
      const error = failed(payload);
      if (error) record('error');
      return {
        ...state, turnId, state: work, tool: relevantTool,
        ...(error && {
          state: 'error', resumeState: work, errorUntil: now + errorMs, errorTool: relevantTool,
          recoveryUntil: now + errorMs + workPoseMs
        })
      };
    }
    case 'Stop': {
      if (old?.event === 'Stop' && now - old.updatedAt < doneMs) return null;
      state.lastStopEvent = { id: eventId, at: now, conversationId };
      if (failed(payload) || /ERROR|CANCEL|FAIL|^MAX_|TERMINAL_CUSTOM_HOOK/.test(stopReason)) {
        record('error');
        return { ...state, turnId: null, recoveryUntil: null, state: 'error', resumeState: 'idle', errorUntil: now + errorMs, errorTool: relevantTool };
      }
      const reward = old?.turnId && state.turnToolCount >= 4 ? 'spin'
        : old?.turnId && state.turnStartedAt !== null && now - state.turnStartedAt >= 20_000 ? 'proud' : 'done';
      record(reward);
      return { ...state, turnId: null, recoveryUntil: null, completedTurnId: state.errorUntil ? undefined : old?.turnId,
        state: reward, until: now + doneMs };
    }
    default:
      return null;
  }
}

export function maybeAutoStartDesktop(event, now = Date.now(), {
  env = process.env, configPath, autoStartPath = desktopAutoStartPath, pidPath = desktopPidPath,
  sibling = fileURLToPath(new URL('../desktop/', import.meta.url)),
  launcher = launchDesktopDetached, signal = process.kill, onError, hostPid, hostPath,
  platform = process.platform
} = {}) {
  if (event !== 'SessionStart' && event !== 'PreInvocation') return false;
  if (env.GEMINI_CHAN_DISABLE_AUTOSTART === '1') return false;
  const config = readUnifiedConfig(configPath);
  if (!config.autoStartDesktop || desktopMask(config) === 0) return false;
  if (liveDesktopInstance(pidPath, signal)) return false;
  // On Windows, hooks run under a short-lived cmd.exe, so bind to the host recorded by the sidecar.
  // Skip auto-start if no live host is recorded yet (the sidecar will launch the pet on startup).
  const host = hostPid ?? (platform === 'win32' ? recordedDesktopHost(hostPath, signal) : process.ppid);
  if (!host) return false;
  if (!claimAutoStartAttempt(autoStartPath, now, undefined, {
    signal, currentHostPid: host, respectDismissal: true,
    dismissGuardMs: event === 'SessionStart' ? 5000 : 0
  })) return false;
  // Bind the pet to the Antigravity host so its watchdog exits the Electron
  // window if the host dies. The hook process is short-lived, so its own PID
  // would be a poor parent.
  return launcher(sibling, {
    pidPath, signal, hostPid: host,
    onError: onError ?? createLogger(join(dirname(desktopRuntimeDir), 'desktop.log'))
  });
}

const isDirectCli = (() => {
  if (!process.argv[1]) return false;
  try {
    return realpathSync(process.argv[1]) === realpathSync(fileURLToPath(import.meta.url));
  } catch {
    return false;
  }
})();

if (isDirectCli) {
  // Observer only. Stdin is consumed but prompt text, tool args and results
  // are never persisted, and every execution exits without stdout.
  try {
    const payload = JSON.parse(readFileSync(0, 'utf8'));
    if (contextEvents.has(payload.hookEventName)) {
      const now = Date.now();
      updateHookState(payload.conversationId ?? payload.conversation_id, previous => nextState(payload, previous, now), now);
      try { maybeAutoStartDesktop(payload.hookEventName, now); } catch {}
    }
  } catch {
    // Hooks remain silent even when input is invalid or storage is unavailable.
  }
}
