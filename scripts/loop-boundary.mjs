const immediateActions = new Set(['error', 'reset_hype', 'petting', 'pet_nuzzle', 'pout_turn', 'dangling']);

export function createLoopBoundary(switchTo) {
  let waiting;
  let timer;

  function clear() {
    clearTimeout(timer);
    waiting = undefined;
  }

  function finish(element = waiting?.element) {
    if (!waiting || waiting.element !== element) return false;
    const { target } = waiting;
    clear();
    switchTo(target);
    return true;
  }

  return {
    clear,
    finish,
    defer(front, target, { moving, immediate = false }) {
      const element = front?.element;
      if (waiting && element === waiting.element && moving && !immediate &&
          front.action.id === target.action.id && front.action.video === target.action.video &&
          front.token === target.token && !element.ended) {
        clear();
        element.loop = true;
        return true;
      }
      if (!moving || immediate || immediateActions.has(target.action.id) || !element ||
          front.action.id === 'idle' || front.action.id === 'dangling' || front.action.id === 'sleeping' ||
          element.paused || element.ended ||
          !(element.loop || waiting?.element === element)) {
        clear();
        return false;
      }
      if (waiting?.element === element) {
        waiting.target = target;
        return true;
      }
      // The scheduler and the video can reach the boundary in either order.
      // If the opening frames have just repeated, keep that boundary instead of waiting another cycle.
      const { played, duration, currentTime } = element;
      if (currentTime < 0.4 && Number.isFinite(duration) && played?.length &&
          played.end(played.length - 1) >= duration - 0.1) return false;
      element.loop = false;
      waiting = { element, target };
      const remaining = (element.duration - element.currentTime) / element.playbackRate;
      timer = setTimeout(() => finish(element), Number.isFinite(remaining)
        ? Math.max(0, remaining) * 1000 + 1500 : 6500);
      return true;
    }
  };
}
