export const minDisplayMs = 5000;
export const bubbleDurationMs = 6200;

// Most bundled clips leave 15% above the hair. Jumping poses need that space.
const raisedPoses = new Set(['done', 'petting', 'reset_hype', 'brainstorm', 'pet_nuzzle',
  'sleeping', 'eat_tokens', 'thinking_chin', 'dangling']);
export function hasBubbleRoom(action, characterId) {
  return Boolean(action.video) && (characterId === 'claude' || !raisedPoses.has(action.id));
}

export function bubbleRemaining(expiresAt, now = Date.now()) {
  return expiresAt > now ? Math.max(minDisplayMs, expiresAt - now) : 0;
}

export function createQuoteThrottle(display, {
  now = () => performance.now(), schedule = setTimeout, cancel = clearTimeout
} = {}) {
  let unlockAt = -Infinity;
  let pending;
  let timer;

  function discardPending() {
    if (timer !== undefined) cancel(timer);
    timer = pending = undefined;
  }

  function reset() {
    discardPending();
    unlockAt = -Infinity;
  }

  function show(quote) {
    discardPending();
    if (display(quote) !== false) unlockAt = now() + minDisplayMs;
  }

  function flush() {
    const remaining = unlockAt - now();
    if (remaining > 0) timer = schedule(flush, remaining);
    else show(pending);
  }

  return {
    offer(quote) {
      const remaining = unlockAt - now();
      if (quote.interactive || remaining <= 0) show(quote);
      else {
        pending = quote;
        timer ??= schedule(flush, remaining);
      }
    },
    discardPending,
    reset
  };
}
