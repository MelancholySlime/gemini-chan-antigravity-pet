const duetCooldown = 15_000;
const duetLength = 5_200;

export function roleDuetMedia(assets) {
  return Object.fromEntries(['wave', 'done'].map(id => [
    id, assets.actions.find(action => action.id === id)?.video
  ]));
}

function pairIncludesConversation(key, id) {
  const [gemini, , claude] = JSON.parse(key);
  return id === gemini || id === claude;
}

export function createRoleDuetTracker() {
  let previous;
  let known;
  let lastPlayed = -Infinity;
  let lastScene;
  let seenPairs = new Set();
  const relieved = new Set();

  return function observe(next, eligible, now = Date.now()) {
    const { characterId, characterMode, characterEvidence, conversationId } = next;
    const sameConversation = Boolean(conversationId && conversationId === previous?.conversationId);
    if (!sameConversation || previous?.characterMode !== 'auto' || characterMode !== 'auto') known = undefined;
    const autoKnown = characterMode === 'auto' && conversationId && !next.duetChildConversation &&
      (characterEvidence === 'hook' || characterEvidence === 'conversation');
    const from = characterMode === 'auto' ? autoKnown ? known : undefined
      : previous?.characterMode !== characterMode ? previous?.characterId : undefined;
    if (autoKnown) known = characterId;
    // A confirmed third-party model breaks the handoff chain. A missing sample does not.
    if (!next.duetChildConversation && characterEvidence === 'other-model') known = undefined;

    const pairs = next.parallelDuet ? JSON.parse(next.parallelDuet) : [];
    const started = pairs.find(([key, related]) => related && !seenPairs.has(key) &&
      (sameConversation || next.duetInferredConversation && previous?.duetInferredWork &&
        pairIncludesConversation(key, previous.conversationId)));
    seenPairs = new Set(pairs.map(([key]) => key));
    previous = next;

    const exhausted = next.exhaustedDuetFamilies?.split(',');
    if (exhausted) for (const family of relieved) {
      if (!exhausted.includes(family)) relieved.delete(family);
    }
    if (!eligible || next.duetChildConversation) return;
    const switched = Boolean(from && from !== characterId);
    const relief = switched && autoKnown && exhausted?.includes(from) && !exhausted.includes(characterId) && !relieved.has(from);
    const afterCooldown = now - lastPlayed >= duetCooldown;
    let scene;
    if (relief) {
      scene = 'relief';
      relieved.add(from);
    } else if (switched && (afterCooldown || lastScene === 'parallel')) scene = 'highfive';
    else if (!switched && started && afterCooldown && next.combinedDuets?.parallel) scene = 'parallel';
    if (!scene) return;

    lastPlayed = now;
    lastScene = scene;
    return { scene, ...(scene === 'relief' && { departing: from }),
      ...(scene === 'parallel' && { pairKey: started[0] }) };
  };
}

export function resolveDuetFilm(event, films) {
  if (event.scene === 'relief') {
    const name = event.departing === 'claude' ? 'relief_claude' : 'relief';
    if (films?.[name]) return { scene: 'relief', url: films[name] };
    return { scene: 'highfive', url: films?.highfive };
  }
  return { scene: event.scene, url: films?.[event.scene] };
}

export function bindRoleDuet(stage, canPlay, loadMedia = async url => ({ url })) {
  const layer = stage.querySelector('.role-duet');
  const pair = [...layer.querySelectorAll('video')].filter(video => !video.classList?.contains('role-duet-film'));
  const film = layer.querySelector?.('.role-duet-film');
  const observe = createRoleDuetTracker();
  let controller;
  let timer;
  let conversation;
  let characterId;
  let playingPair;
  let release = [];
  let players = [];

  function stop() {
    if (!controller) return;
    controller.abort();
    controller = undefined;
    clearTimeout(timer);
    layer.hidden = true;
    delete layer.dataset.scene;
    delete layer.dataset.fallback;
    stage.removeAttribute('data-role-duet');
    for (const video of players) {
      video.pause();
      video.removeAttribute('src');
      video.load();
    }
    for (const dispose of release) dispose?.();
    release = [];
    players = [];
    playingPair = undefined;
  }

  function update(state) {
    const withinInferredPair = playingPair && state.duetInferredConversation &&
      pairIncludesConversation(playingPair, state.conversationId);
    const eligible = canPlay() && !state.immediateAction && state.state !== 'error' &&
      !['error', 'dangling', 'petting'].includes(state.action?.id);
    if (!eligible || !withinInferredPair &&
        (conversation !== state.conversationId || characterId !== state.characterId)) stop();
    conversation = state.conversationId;
    characterId = state.characterId;
    const event = observe(state, !controller && eligible);
    if (!event) return;
    const { scene, url } = resolveDuetFilm(event, state.combinedDuets);
    const combined = film && url;
    const fallback = characterId === 'claude' ? 'wave' : 'done';
    const urls = combined ? [combined] : ['gemini', 'claude'].map(id => state.roleDuetMedia?.[id]?.[fallback]);
    if (urls.some(url => !url) || (!combined && (scene === 'parallel' || pair.length !== 2))) return;
    players = combined ? [film] : pair;
    playingPair = event.pairKey;
    if (film) film.hidden = !combined;
    for (const video of pair) video.hidden = Boolean(combined);
    controller = new AbortController();
    const { signal } = controller;
    const options = { signal };
    timer = setTimeout(stop, 3500);

    function startWhenReady() {
      if (signal.aborted || layer.dataset.scene || players.some(video => video.readyState < 2)) return;
      if (!canPlay()) return stop();
      clearTimeout(timer);
      layer.dataset.scene = scene;
      if (!combined) layer.dataset.fallback = fallback;
      layer.hidden = false;
      stage.setAttribute('data-role-duet', '');
      timer = setTimeout(stop, duetLength);
      for (const video of players) void video.play().catch(() => { if (!signal.aborted) stop(); });
    }

    for (const [index, video] of players.entries()) {
      video.addEventListener('loadeddata', startWhenReady, options);
      video.addEventListener('error', stop, options);
      video.addEventListener('ended', stop, options);
      void loadMedia(urls[index]).then(({ url, dispose }) => {
        if (signal.aborted) {
          dispose?.();
          return;
        }
        release.push(dispose);
        video.src = url;
        startWhenReady();
      }).catch(() => { if (!signal.aborted) stop(); });
    }
  }

  return { update, stop };
}
