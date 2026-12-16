import { evaluateRoutine, pickRoutineAmbient } from '../scripts/routine.mjs';
import { createLoopBoundary } from '../scripts/loop-boundary.mjs';
import { clipTimeoutMs, createSleepEdges, oneShotMs, quietPeriod } from '../sidecars/gemini_chan/idle.mjs';

const previewMs = 12_000;
const videoFadeMs = 140;

export function createTokenReward() {
  let baseline;
  return ({ turnId, completedTurnId, conversationId, context, state }) => {
    if (baseline?.conversationId !== conversationId) baseline = undefined;
    if (!conversationId || context?.conversationId !== conversationId || !Number.isFinite(context.usedTokens)) return false;
    if (turnId && baseline?.turnId !== turnId) {
      baseline = { turnId, conversationId, tokens: context.usedTokens };
    }
    if (!completedTurnId || baseline?.turnId !== completedTurnId || state === 'error' ||
        context.usedTokens - baseline.tokens < 15_000) return false;
    baseline = undefined;
    return true;
  };
}

export function dragAction(drag, currentAction) {
  return drag?.character && drag.moving ? 'dangling' : currentAction;
}

export function dragInteracts(drag) {
  return Boolean(drag?.moving && (drag.before !== 'sleeping' || drag.character));
}

export function createActionPlayback(settings, clock = Date.now, { actions = [], random = Math.random } = {}) {
  let choices, availableActionIds;
  function setActions(actions) {
    const ambientActions = actions.filter(action => action.idleAmbient);
    const videoActions = ambientActions.filter(action => action.video);
    choices = videoActions.length
      ? ambientActions.filter(action => action.video || action.id === 'low_quota')
      : ambientActions;
    // Keep the edge candidate first so the low end of the draw favors peeking near the edge.
    choices = [...choices.filter(action => action.id === 'edge_peek'), ...choices.filter(action => action.id !== 'edge_peek')];
    availableActionIds = new Set(actions.map(action => action.id));
  }
  setActions(actions);
  let preview;
  let ambient;
  let nextAmbientAt;
  let lastAmbient;
  let token = 0;
  let hookToken;
  let sleepEdgeToken;
  const sleepEdges = createSleepEdges();

  function clearAmbient() {
    ambient = undefined;
    nextAmbientAt = undefined;
  }

  return {
    setActions,
    get selected() { return preview?.id ?? settings.pinned ?? null; },
    get oneShotToken() { return preview?.token ?? ambient?.token ?? sleepEdgeToken ?? hookToken; },
    get sleepEdgeToken() { return sleepEdgeToken; },
    get ambientToken() { return ambient?.token; },
    get ambientVideoToken() { return ambient?.video ? ambient.token : undefined; },
    select(id, { oneShot = false } = {}) {
      clearAmbient();
      const startedAt = clock();
      if (oneShot) {
        preview = { id, until: startedAt + oneShotMs, startedAt, token: ++token };
      } else {
        settings.pinned = settings.lockAction ? id : null;
        preview = id !== null && !settings.lockAction
          ? { id, until: startedAt + previewMs, startedAt } : undefined;
      }
    },
    setLocked(locked) {
      clearAmbient();
      settings.lockAction = locked;
      if (!locked) {
        settings.pinned = null;
        preview = undefined;
      }
    },
    interrupt() {
      clearAmbient();
      if (preview?.token) preview = undefined;
    },
    finishOneShot(finishedToken) {
      if (!finishedToken) return false;
      if (preview?.token === finishedToken) preview = undefined;
      else if (ambient?.token === finishedToken) clearAmbient();
      else return false;
      return true;
    },
    headpat() {
      clearAmbient();
      preview = undefined;
    },
    resolve({ state, pose = state, activityHookAt, hookOneShotToken, work, hasActiveWork = Boolean(work), recovering, quotaTier }, {
      canIdle = true, nearEdge = false, allowSleepEdge = true, routine
    } = {}) {
      const now = clock();
      hookToken = sleepEdgeToken = undefined;
      if (preview && (now >= preview.until || activityHookAt > preview.startedAt)) preview = undefined;
      if (state === 'error' && preview?.token) preview = undefined;
      routine ??= evaluateRoutine(new Date(now));
      const canRest = canIdle && !settings.lockAction && !this.selected && !hasActiveWork && !recovering &&
        !hookOneShotToken && ['idle', 'sleeping'].includes(state);
      const sleepEdge = sleepEdges(state, { routine, hasActiveWork, availableActionIds,
        eligible: canRest && allowSleepEdge });
      if (sleepEdge) {
        clearAmbient();
        sleepEdgeToken = ++token;
        return sleepEdge;
      }

      if (!canRest || state === 'sleeping' || pose !== state || !choices.length) {
        clearAmbient();
        if (!this.selected) hookToken = hookOneShotToken;
        return this.selected ?? pose;
      }
      if (ambient && (now >= ambient.until || activityHookAt > ambient.startedAt)) clearAmbient();
      nextAmbientAt ??= now + quietPeriod(random);
      if (!ambient && now >= nextAmbientAt) {
        const action = pickRoutineAmbient(choices, { routine, nearEdge, quotaTier, lastActionId: lastAmbient }, random);
        if (!action) {
          nextAmbientAt = now + quietPeriod(random);
          return pose;
        }
        const { id, oneShot, video } = action;
        lastAmbient = id;
        ambient = { id, video, until: now + (video ? clipTimeoutMs : oneShot ? oneShotMs : 8000), startedAt: now,
          token: video || oneShot ? ++token : undefined };
      }
      return ambient?.id ?? pose;
    }
  };
}

export function actionPlaybackRate({ playbackRate }) {
  return Number.isFinite(playbackRate) && playbackRate > 0 ? playbackRate : 1;
}

export function createVideoSlots(slots, { showFallback, hideFallback, onEnded }) {
  const firstFrameReady = 2; // HTMLMediaElement.HAVE_CURRENT_DATA
  let front;
  let pending;
  let retiring;
  let retirementTimer;
  let visible = false;
  let animate = false;
  let requested;
  const loopBoundary = createLoopBoundary(({ action, token }) => load(action, token));

  function release(slot) {
    if (!slot) return;
    clearTimeout(slot.timeout);
    const { element } = slot;
    element.onloadeddata = element.onerror = element.onpause = element.onended = null;
    element.classList.remove('current');
    element.pause();
    element.removeAttribute('src');
    element.load();
  }

  function releaseRetiring() {
    clearTimeout(retirementTimer);
    release(retiring);
    retiring = undefined;
  }

  function fallback(slot) {
    if (loopBoundary.finish(slot.element)) return;
    if (pending === slot) {
      showFallback(slot.action, slot.token);
      release(pending);
      pending = undefined;
    } else if (front === slot) {
      if (pending) showFallback(pending.action);
      else showFallback(slot.action, slot.token);
    } else return;
    releaseRetiring();
    release(front);
    front = undefined;
  }

  function play(slot) {
    const { element } = slot;
    if (!element.ended && element.paused) {
      void element.play().catch(error => {
        if (error.name !== 'AbortError' && visible && animate) fallback(slot);
      });
    }
  }

  function commit(slot) {
    const { element } = slot;
    if (pending !== slot || !visible || element.currentSrc !== element.src ||
        element.readyState < firstFrameReady) return;
    const previous = front;
    front = slot;
    pending = undefined;
    clearTimeout(slot.timeout);
    // Keep the previous frame available while the fully decoded back slot fades in.
    element.classList.add('current');
    hideFallback();
    if (previous) {
      previous.element.classList.remove('current');
      retiring = previous;
      retirementTimer = setTimeout(releaseRetiring, videoFadeMs);
    }
    if (animate) play(slot);
  }

  function sync() {
    if (pending) {
      if (visible) {
        const slot = pending;
        slot.timeout ??= setTimeout(() => fallback(slot), 2000);
        commit(slot);
      } else {
        clearTimeout(pending.timeout);
        pending.timeout = undefined;
      }
    }
    if (front) {
      if (visible && animate) play(front);
      else {
        front.element.pause();
        if (visible && !animate && front.token === undefined && front.element.currentTime !== 0) front.element.currentTime = 0;
      }
    }
  }

  function load(action, token) {
    if (token !== undefined && action.oneShot !== true) action = { ...action, oneShot: true };
    release(pending);
    releaseRetiring();
    pending = undefined;
    if (!action.video) {
      showFallback(action, token);
      release(front);
      front = undefined;
      return;
    }
    if (!front) showFallback(action);
    const element = slots.find(element => element !== front?.element);
    const slot = { element, action, token };
    pending = slot;
    element.loop = action.oneShot !== true;
    element.playbackRate = actionPlaybackRate(action);
    element.defaultPlaybackRate = element.playbackRate;
    element.onloadeddata = () => commit(slot);
    element.onerror = () => fallback(slot);
    element.onpause = () => {
      if (element.paused && !element.ended) loopBoundary.finish(element);
    };
    element.onended = () => {
      if (front !== slot || !element.ended) return;
      if (loopBoundary.finish(element)) return;
      if (!pending && token !== undefined && !slot.finished) {
        slot.finished = true;
        onEnded(token);
      }
    };
    element.src = action.video;
    sync();
  }

  return {
    get hasVideo() { return !!front; },
    flush() {
      loopBoundary.finish();
    },
    load(action, token, refresh = false, immediate = false) {
      if (!refresh && !immediate && requested?.id === action.id && requested.video === action.video && requested.token === token) return;
      requested = { id: action.id, video: action.video, token };
      if (!loopBoundary.defer(front, { action, token }, {
        moving: visible && animate && !pending, immediate: refresh || immediate
      })) load(action, token);
    },
    sync(show, moving) {
      visible = show;
      animate = moving;
      if (!visible || !animate) loopBoundary.finish();
      sync();
    }
  };
}
