import { bindRoleDuet } from '../../scripts/role-duet.mjs';
import { createLruCache } from '../../scripts/lru-cache.mjs';
import { createLoopBoundary } from '../../scripts/loop-boundary.mjs';
import { actionLabel, normalizeLanguage, quotaName, t } from './i18n.mjs';
import { contextReadouts, contextTokenCount, renderContextBreakdown } from '../../scripts/context-display.mjs';
import { hasBubbleRoom, bubbleRemaining, createQuoteThrottle } from '../../desktop/quote-throttle.mjs';
import { createQuotePicker } from './quotes.mjs';
import { createSoundPlayer } from './sfx.mjs';
import { normalizeWeeklyQuotaDays, normalizeWeeklyQuotaSegments, quotaMeterCopy, renderQuotaMeter } from './quota-format.mjs';

const $ = id => document.getElementById(id);
const actions = new Map();
const actionButtons = new Map();
let claudeMenu = {};
const defaultIdleFrame = '/assets/states/idle_01.png';
const imageCache = createLruCache(12, promise => void promise.then(url => url && URL.revokeObjectURL(url)));
const videoCache = createLruCache(8);
const placeholder = $('sprite').querySelector('.placeholder').cloneNode(true);
const reducedMotionQuery = matchMedia('(prefers-reduced-motion: reduce)');
const motionListeners = new Set();
const motion = {
  get matches() { return !data?.display?.ignoreReducedMotion && reducedMotionQuery.matches; },
  addEventListener(type, listener) {
    if (type === 'change') motionListeners.add(listener);
    reducedMotionQuery.addEventListener?.(type, listener);
  },
  removeEventListener(type, listener) {
    if (type === 'change') motionListeners.delete(listener);
    reducedMotionQuery.removeEventListener(type, listener);
  }
};
const roleDuet = bindRoleDuet($('pet'), () => panelIsVisible() && !motion.matches, async path => {
  const blob = await videoBlob(path);
  const url = URL.createObjectURL(blob.type === 'video/webm' ? blob : new Blob([blob], { type: 'video/webm' }));
  return { url, dispose: () => URL.revokeObjectURL(url) };
});
motion.addEventListener('change', () => { if (motion.matches) roleDuet.stop(); });
document.addEventListener('visibilitychange', () => { if (document.hidden) roleDuet.stop(); });
const quotaRows = new Map();
let data;
let shown;
let language;
let pickers;
let pickersByCharacter;
const label = (key, values) => t(language, key, values);
const sound = createSoundPlayer(window.AudioContext, () => Boolean(data?.settings.sfxEnabled));
const displaySwitches = ['showPet', 'showQuotaRing', 'showContextRing'];
const settingSwitches = ['showPet', 'alwaysOnTop', 'showDockIcon', 'autoStartDesktop', 'showSidecarDesktopControls', 'showSidecarContextCard',
  'showSidecarQuotaCard', 'showAllModelQuotas', 'checkUpdates', 'showBubble', 'quietBubbles', 'sfxEnabled', 'ignoreReducedMotion'];
const settingChoices = ['sidebarPalette', 'quotaRingDisplay', 'contextRingDisplay', 'side', 'scale', 'edgeInset', 'contextRingMode', 'quotaSelection', 'language', 'skin', 'characterMode'];
const weeklyModeInput = $('pref-weeklyQuotaSegmentMode');
const weeklyDaysGroup = $('pref-weeklyQuotaDays');
const weeklySegmentsInput = $('pref-weeklyQuotaSegments');
let weeklyModeDraft;
let weeklyDaysDraft;
let editingEdgeInset = false;
let editingWeeklySegments = false;
let contextKey;
let apiValueKey;
let quoteTimer;
let clearVisual;
let cancelVideoLoad;
let frontVideo;
const loopBoundary = createLoopBoundary(({ action, token }) => animate(action, token));
let shownOneShot;
let revision = 0;
let pending = 0;
let mutations = Promise.resolve();

let noticeSeen = 0;
const quotes = createQuoteThrottle(showNoticeBubble);
let quoteFadeTimer;
let visibleNotice;
let copyReset;
let updateCopyReset;
let updateFeedback;
let lastQuota;
let quotaInteractive;

async function request(path, body, signal) {
  const fetcher = window.sidecar?.fetch?.bind(window.sidecar) || window.fetch.bind(window);
  return fetcher(path, body === undefined ? {} : {
    method: 'POST', signal,
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify(body)
  });
}

let hadConversation = false;

function currentConversationId() {
  const live = window.sidecar;
  if (live?.conversationId === '' && (hadConversation || live.isNewConversation === true || live.explicitEmpty === true)) {
    return null;
  }
  const uuid = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;
  const urlId = new URLSearchParams(location.search).get('conversationId');
  const isUuid = id => typeof id === 'string' && id.length === 36 && uuid.test(id);
  const id = isUuid(live?.conversationId) ? live.conversationId : urlId;
  if (isUuid(id)) {
    if (live?.conversationId !== '') hadConversation = true;
    return id;
  }
}

function conversationDetails(id) {
  if (id === null) return { conversationId: null, explicitEmpty: true };
  return id === undefined ? {} : { conversationId: id };
}

async function json(path, body, signal) {
  const response = await request(path, body === undefined ? undefined
    : { ...conversationDetails(currentConversationId()), ...body }, signal);
  if (!response.ok) throw new Error('Request failed');
  return response.json();
}

function spriteUrl(file) {
  const path = file.startsWith('/') ? file : '/assets/states/' + encodeURIComponent(file);
  const cached = imageCache.get(path);
  if (cached) return cached;
  const loading = request(path)
    .then(response => response.ok ? response.blob() : null)
    .then(blob => blob && URL.createObjectURL(blob))
    .catch(() => null)
    .then(url => {
      if (!url && imageCache.get(path) === loading) imageCache.delete(path);
      return url;
    });
  return imageCache.set(path, loading);
}

async function loadFrame(file) {
  const url = await spriteUrl(file);
  if (!url) return null;
  const img = new Image();
  img.alt = '';
  img.src = url;
  try {
    await img.decode();
    return img;
  } catch {
    return null;
  }
}

function videoBlob(path) {
  const cached = videoCache.get(path);
  if (cached) return cached;
  const loading = request(path).then(response => {
    if (!response.ok) throw new Error('Video unavailable');
    return response.blob();
  }).catch(error => {
    if (videoCache.get(path) === loading) videoCache.delete(path);
    throw error;
  });
  return videoCache.set(path, loading);
}

function swapVisual(layers, cleanup, video = false) {
  clearVisual?.();
  const sprite = $('sprite');
  sprite.replaceChildren(...layers);
  sprite.classList.toggle('video-sprite', video);
  clearVisual = cleanup;
}

async function animateFrames(action, ownRevision, token) {
  const idle = data?.characterId === 'claude' ? data.fallbackFrame : data?.fallbackFrame ?? defaultIdleFrame;
  const files = action.frames.length ? action.frames : idle ? [idle] : [];
  const frames = [];
  for (const file of files) {
    const frame = await loadFrame(file);
    if (ownRevision !== revision) return;
    frames.push(frame || (!idle || file === idle || file === 'idle_01.png' ? null : await loadFrame(idle)));
    if (ownRevision !== revision) return;
  }

  const layers = frames.map(frame => frame || placeholder.cloneNode(true));
  if (!layers.length) layers.push(placeholder.cloneNode(true));
  let frameIndex = 0;
  function showFrame() {
    for (const [index, layer] of layers.entries()) layer.classList.toggle('current', index === frameIndex);
  }
  function resetFrame() {
    if (motion.matches) {
      if (token === undefined) frameIndex = 0;
      showFrame();
    }
  }
  showFrame();
  const animation = setInterval(() => {
    if (motion.matches || document.hidden) return;
    if (action.oneShot === true && frameIndex === layers.length - 1) {
      clearInterval(animation);
      if (token !== undefined && ownRevision === revision) void update('/api/action/finished', { token });
      return;
    }
    frameIndex = (frameIndex + 1) % layers.length;
    showFrame();
  }, (action.frameMs || 450) / (action.playbackRate > 0 ? action.playbackRate : 1));
  motion.addEventListener('change', resetFrame);
  swapVisual(layers, () => {
    clearInterval(animation);
    motion.removeEventListener('change', resetFrame);
  });
}

function animate(action, token) {
  $('pet').toggleAttribute('data-bubble-room', hasBubbleRoom(action, data?.characterId));
  if (token !== undefined && action.oneShot !== true) action = { ...action, oneShot: true };
  cancelVideoLoad?.();
  const ownRevision = ++revision;
  const fallback = () => void animateFrames(action, ownRevision, token);
  if (!action.video) {
    fallback();
    return;
  }

  // The host serves plugin assets through its fetch bridge. A local blob URL
  // lets Chromium decode and seek without special media requests to the host.
  const video = document.createElement('video');
  video.autoplay = true;
  video.preload = 'auto';
  video.muted = true;
  video.playsInline = true;
  video.loop = action.oneShot !== true;
  video.playbackRate = Number.isFinite(action.playbackRate) && action.playbackRate > 0 ? action.playbackRate : 1;
  video.defaultPlaybackRate = video.playbackRate;
  let url;
  let committed = false;
  let cancelled = false;
  let fallingBack = false;
  let receiptSent = false;
  const deadline = setTimeout(useFrames, 4500);

  function dispose() {
    cancelled = true;
    clearTimeout(deadline);
    motion.removeEventListener('change', syncPlayback);
    document.removeEventListener('visibilitychange', syncPlayback);
    video.removeEventListener('error', useFrames);
    if (frontVideo?.element === video) frontVideo = undefined;
    video.pause();
    video.removeAttribute('src');
    if (url) URL.revokeObjectURL(url);
  }
  cancelVideoLoad = dispose;

  function useFrames() {
    if (cancelled || fallingBack || ownRevision !== revision) return;
    if (loopBoundary.finish(video)) return;
    fallingBack = true;
    if (!committed) dispose();
    else {
      frontVideo = undefined;
      video.removeEventListener('error', useFrames);
    }
    cancelVideoLoad = undefined;
    fallback();
  }

  function syncPlayback() {
    if (!url) return;
    video.autoplay = !motion.matches && !document.hidden;
    if (motion.matches || document.hidden) {
      loopBoundary.finish(video);
      video.pause();
      if (motion.matches && token === undefined && video.readyState > 0) video.currentTime = 0;
    } else if (!video.ended) {
      void video.play().catch(error => {
        if (error.name !== 'AbortError' && !motion.matches && !document.hidden) useFrames();
      });
    }
  }

  function commit() {
    if (cancelled || committed || ownRevision !== revision) return;
    committed = true;
    cancelVideoLoad = undefined;
    clearTimeout(deadline);
    syncPlayback();
    swapVisual([video], dispose, true);
    frontVideo = { element: video, action, token };
  }

  video.addEventListener('loadeddata', commit, { once: true });
  video.addEventListener('playing', commit, { once: true });
  video.addEventListener('error', useFrames);
  video.addEventListener('pause', () => {
    if (video.paused && !video.ended) loopBoundary.finish(video);
  });
  video.addEventListener('ended', () => {
    if (cancelled || fallingBack || ownRevision !== revision) return;
    if (loopBoundary.finish(video)) return;
    if (token !== undefined && !receiptSent) {
      receiptSent = true;
      void update('/api/action/finished', { token });
    }
  });
  motion.addEventListener('change', syncPlayback);
  document.addEventListener('visibilitychange', syncPlayback);

  void videoBlob(action.video).then(blob => {
    if (cancelled) return;
    url = URL.createObjectURL(blob.type === 'video/webm' ? blob : new Blob([blob], { type: 'video/webm' }));
    video.autoplay = !motion.matches && !document.hidden;
    video.src = url;
  }).catch(useFrames);
}

function hideQuote() {
  clearTimeout(quoteTimer);
  clearTimeout(quoteFadeTimer);
  visibleNotice = undefined;
  $('quote').hidden = true;
}

function showNoticeBubble(notice) {
  const { action, text, prefix, expiresAt, ambient, language: noticeLanguage } = notice;
  const remaining = bubbleRemaining(expiresAt);
  if (!remaining || document.hidden || noticeLanguage && noticeLanguage !== language ||
      !data.settings.showBubble && !notice.interactive || notice.dream && data.state !== 'sleeping') return false;
  const quote = text || pickers?.[language]?.(action, ambient);
  if (!quote) return false;
  visibleNotice = notice;
  const bubble = $('quote');
  $('quote-line').textContent = prefix ? prefix + ' · ' + quote : quote;
  bubble.dataset.bubbleStyle = actions.get(action)?.bubbleStyle || 'speech';
  bubble.hidden = false;
  bubble.classList.remove('popping', 'fading', 'is-popping');
  if (!motion.matches) {
    void bubble.offsetWidth;
    bubble.classList.add('popping');
  }
  clearTimeout(quoteTimer);
  clearTimeout(quoteFadeTimer);
  quoteFadeTimer = setTimeout(() => bubble.classList.add('fading'), Math.max(0, remaining - 220));
  quoteTimer = setTimeout(hideQuote, remaining);
}

function popQuote() {
  const bubble = $('quote');
  if (bubble.hidden || bubble.classList.contains('is-popping')) return;
  clearTimeout(quoteTimer);
  clearTimeout(quoteFadeTimer);
  visibleNotice = undefined;
  bubble.classList.remove('popping', 'fading');
  bubble.classList.add('is-popping');
  void sound.play('pop');
  if (motion.matches) hideQuote();
  else quoteTimer = setTimeout(hideQuote, 190);
}

$('quote').addEventListener('click', popQuote);
$('quote').addEventListener('keydown', event => {
  if (event.key !== 'Enter' && event.key !== ' ') return;
  event.preventDefault();
  popQuote();
});

function setText(id, value) {
  const element = $(id);
  if (element.textContent !== value) element.textContent = value;
}

function buildQuotaGroups(groups, interactive) {
  quotaRows.clear();
  quotaInteractive = interactive;
  const sections = [];
  for (const [index, group] of groups.entries()) {
    const section = document.createElement('section');
    section.className = 'quota-group';
    const firstId = String(group.rows?.[0]?.id ?? '');
    const provider = firstId.startsWith('claude:') || /claude|gpt/i.test(group.name ?? '')
      ? 'claude'
      : firstId.startsWith('gemini:') || /gemini/i.test(group.name ?? '')
        ? 'gemini'
        : '';
    if (provider) section.dataset.provider = provider;
    const heading = document.createElement('h3');
    heading.className = 'model-badge';
    heading.id = 'quota-group-' + index;
    heading.textContent = group.name;
    section.setAttribute('aria-labelledby', heading.id);
    section.append(heading);
    for (const { id, period } of group.rows) {
      const template = $('quota-row').content.firstElementChild.cloneNode(true);
      let row = template;
      if (!interactive) {
        row = document.createElement('div');
        row.className = 'pool';
        row.append(...template.children);
        row.querySelector('.pool-ring').remove();
      } else {
        row.addEventListener('click', () => {
          void update('/api/quota/selection', { id }, 'Could not change the desktop ring. Try again.');
        });
      }
      row.querySelector('.pool-period').textContent = label(period);
      quotaRows.set(id, row);
      section.append(row);
    }
    sections.push(section);
  }
  $('pools').replaceChildren(...sections);
}

// Browsing a provider is local to this view. Only a meter click changes the desktop ring.
let quotaPreview;
const quotaProviders = ['gemini', 'claude'];
const switches = { character: 'characterMode', api: 'apiProvider' };
for (const [prefix, key] of Object.entries(switches)) {
  for (const value of ['auto', ...quotaProviders]) {
    $(prefix + '-' + value).addEventListener('click', () => update('/api/presentation', { key, value }));
  }
}
function activeProvider(snapshot) {
  return snapshot && 'activeProvider' in snapshot ? snapshot.activeProvider : snapshot?.apiCycleId?.split(':')[0];
}
function renderQuotaView(snapshot) {
  const sections = Array.from($('pools').children);
  const single = !snapshot.display?.showAllModelQuotas &&
    quotaProviders.every(id => sections.some(section => section.dataset.provider === id));
  const model = activeProvider(snapshot) || snapshot.context?.model || snapshot.context?.modelLabel || '';
  const current = /^(claude|gpt)/i.test(model) ? 'claude'
    : /^(gemini|orchestrator)/i.test(model) ? 'gemini'
    : snapshot.quotaSelection?.startsWith('claude:') ? 'claude' : 'gemini';
  const visible = quotaPreview ?? current;
  $('quota-switch').hidden = !single;
  for (const id of quotaProviders) $('view-' + id).setAttribute('aria-pressed', String(id === visible));
  for (const section of sections) {
    section.hidden = single && section.dataset.provider !== visible;
    section.children[0].hidden = single;
  }
}
for (const id of quotaProviders) {
  $('view-' + id).addEventListener('click', () => {
    if (!data) return;
    quotaPreview = id;
    renderQuotaView(data);
  });
}

function updateQuota(quota, selection, interactive) {
  const serialized = JSON.stringify([quota, interactive ? selection : null, interactive, language]);
  if (serialized === lastQuota) return;
  lastQuota = serialized;
  const plan = $('plan');
  plan.hidden = !quota.plan;
  plan.textContent = quota.plan || '';
  $('quota-message').hidden = quota.available;
  setText('quota-message', label('Quota unavailable'));

  if (!quotaRows.size || quotaInteractive !== interactive) buildQuotaGroups(quota.groups, interactive);
  for (const [index, { name, rows }] of quota.groups.entries()) {
    setText('quota-group-' + index, label(name));
    for (const pool of rows) {
      const row = quotaRows.get(pool.id);
      const meterCopy = quotaMeterCopy(pool.meter, language);
      if (interactive) {
        row.setAttribute('aria-pressed', pool.id === selection);
        row.setAttribute('aria-label', [
          label(name), label(pool.period), pool.fraction === null ? label('Quota unavailable')
            : label('{percent} remaining', { percent: pool.percentage }),
          pool.countdown, meterCopy.status, meterCopy.guide
        ].filter(Boolean).join(', '));
        row.querySelector('.pool-ring').textContent = label('Ring');
      }
      row.querySelector('.pool-period').textContent = label(pool.period);
      row.querySelector('.pool-value').textContent = pool.percentage;
      renderQuotaMeter(row, pool.fraction, pool.meter, meterCopy, pool.countdown);
    }
  }
}

function setLanguage(value) {
  language = normalizeLanguage(value);
  document.documentElement.lang = language;
  for (const node of document.querySelectorAll('[data-text]')) node.textContent = label(node.dataset.text);
  for (const node of document.querySelectorAll('[data-label]')) node.setAttribute('aria-label', label(node.dataset.label));
  for (const node of document.querySelectorAll('[data-title]')) node.title = label(node.dataset.title);
}

function render(snapshot) {
  const previous = data;
  data = snapshot;
  const ignoreReducedMotion = Boolean(snapshot.display?.ignoreReducedMotion);
  const motionChanged = Boolean(previous?.display?.ignoreReducedMotion) !== ignoreReducedMotion;
  document.documentElement.toggleAttribute?.('data-ignore-reduced-motion', ignoreReducedMotion);
  if (motionChanged) for (const listener of motionListeners) listener();
  const newLanguage = normalizeLanguage(snapshot.language) !== language;
  if (newLanguage) {
    setLanguage(snapshot.language);
    quotes.reset();
    hideQuote();
  }
  const { state, settings, hook, activeCount, pinned, petCount, quota } = snapshot;
  const characterChanged = previous?.characterId !== snapshot.characterId;
  const skinChanged = characterChanged || previous?.activeSkinId !== snapshot.activeSkinId;
  if (characterChanged) {
    pickers = pickersByCharacter?.[snapshot.characterId] ?? pickersByCharacter?.gemini;
    quotes.reset();
    hideQuote();
  }
  if (previous && skinChanged) {
    videoCache.clear();
    imageCache.clear();
  }
  const action = snapshot.action ?? actions.get(state) ?? actions.get('idle');
  const changed = skinChanged || shown !== action?.id || shownOneShot !== snapshot.oneShotToken;
  const immediate = skinChanged || snapshot.immediateAction ||
    previous?.settings.autoMode !== settings.autoMode || !settings.autoMode;
  const streamChanged = previous?.noticeStream !== snapshot.noticeStream;
  if (streamChanged) noticeSeen = 0;
  if (streamChanged || previous?.conversationId !== snapshot.conversationId || !settings.showBubble) quotes.discardPending();
  if ((!settings.showBubble && visibleNotice && !visibleNotice.interactive) ||
      (state !== 'sleeping' && visibleNotice?.dream)) hideQuote();
  if (action && changed) {
    shown = action.id;
    shownOneShot = snapshot.oneShotToken;
    const target = { action: snapshot.ambientVideo ? { ...action, playbackRate: 1 } : action, token: shownOneShot };
    if (!loopBoundary.defer(frontVideo, target, {
      immediate, moving: !cancelVideoLoad && panelIsVisible() && !motion.matches
    })) animate(target.action, target.token);
  } else if (immediate || !panelIsVisible() || motion.matches) loopBoundary.finish();
  roleDuet.update(snapshot);
  if (!document.hidden && snapshot.notice?.id > noticeSeen) {
    noticeSeen = snapshot.notice.id;
    if (settings.showBubble || snapshot.notice.interactive) quotes.offer(snapshot.notice);
  }
  if (previous && petCount > previous.petCount) makeHearts();
  if (previous && snapshot.sleepyTapCount > previous.sleepyTapCount && !motion.matches) {
    $('pet').animate?.([{ translate: '-2px 0' }, { translate: '2px 0' }, { translate: '0 0' }], { duration: 220 });
  }
  if (snapshot.sfxCue) void sound.play(snapshot.sfxCue);
  else if (previous && snapshot.completion && snapshot.completion !== previous.completion &&
    !snapshot.desktopPet?.running && !document.hidden) void sound.play('done');

  const workLabel = snapshot.characterId === 'claude' && snapshot.work === 'wrench' ? 'running' : snapshot.work;
  const statusAction = actions.get(workLabel) ?? action;
  const showTool = settings.autoMode && hook?.tool &&
    (state === 'error' || (hook.relevant && statusAction?.group === 'work' && state !== 'done'));
  const mode = $('mode');
  mode.disabled = false;
  $('mode-dot').hidden = !settings.autoMode;
  $('mode-dot').toggleAttribute('data-busy', Boolean(activeCount || snapshot.work || showTool));
  $('mode-pin').hidden = settings.autoMode;
  $('resume-auto').hidden = settings.autoMode;
  const currentLabel = actionLabel(language, statusAction);
  const isClaude = snapshot.characterId === 'claude';
  const menuPin = isClaude ? claudeMenu[pinned] ?? pinned : pinned;
  const pinnedLabel = actionLabel(language, actions.get(menuPin));
  const activity = settings.autoMode
    ? [label('Auto'), currentLabel, ...(showTool ? [hook.tool] : [])].join(' · ')
    : pinnedLabel;
  setText('activity', activity);
  mode.title = (settings.autoMode ? '' : label('Manual') + ' · ') + activity + ' · ' + label('Choose an action');
  mode.setAttribute('aria-label', mode.title);
  $('active').hidden = !activeCount;
  setText('active', activeCount ? label('{count} active', { count: activeCount }) : '');
  $('pet-count').hidden = petCount === 0;
  setText('pet-count', '♡ ' + petCount);
  $('pet').setAttribute('aria-label', label('Pet {name}', { name: snapshot.characterId === 'claude' ? 'Claude-chan' : 'Gemini-chan' }) +
    (petCount ? ' (' + label('{count} pets', { count: petCount }) + ')' : ''));

  $('quota-card').hidden = snapshot.display?.showSidecarQuotaCard === false;
  $('auto').setAttribute('aria-pressed', settings.autoMode);
  setText('auto-check', settings.autoMode ? '✓' : '↺');
  $('pinned').hidden = settings.autoMode;
  setText('pinned', label('Pinned: {action}', { action: pinnedLabel }));
  for (const [prefix, key] of Object.entries(switches)) {
    const selected = snapshot.display?.[key] ?? 'auto';
    for (const id of ['auto', ...quotaProviders]) {
      $(prefix + '-' + id).setAttribute('aria-pressed', String(id === selected));
    }
  }
  if (characterChanged || newLanguage) {
    setText('action-character', isClaude ? 'Claude-chan' : 'Gemini-chan');
    $('actions').scrollTop = 0;
  }
  for (const [id, { button, text }] of actionButtons) {
    button.hidden = isClaude && Object.hasOwn(claudeMenu, id);
    text.textContent = actionLabel(language, actions.get(id));
    button.setAttribute('aria-pressed', !settings.autoMode && id === menuPin);
  }
  renderSettings(snapshot.display ?? {});
  renderUpdate(snapshot.display?.checkUpdates ? snapshot.update : null,
    previous?.display?.checkUpdates ? previous.update : null);
  renderUpdateFeedback();
  renderContext(snapshot.context);
  const provider = snapshot.display?.apiProvider;
  const scope = provider === 'gemini' ? 'Gemini' : provider === 'claude' ? 'Claude/GPT' : '';
  setText('api-value-scope', (scope ? scope + ' · ' : '') + label('Conversation total · API list-price estimate'));
  renderApiValue(snapshot.apiValue, snapshot.apiValueCycle, snapshot.apiCycleId, snapshot.display?.apiPeriod, Boolean(scope));
  const desktopHint = snapshot.desktopPet?.hint;
  $('desktop-notice').hidden = !desktopHint;
  setText('desktop-notice', desktopHint ? label(desktopHint) : '');
  $('desktop-setup').hidden = !snapshot.desktopPet?.setupCommand;
  if ($('desktop-setup').hidden) $('desktop-command').hidden = true;
  if (previous?.conversationId !== snapshot.conversationId ||
      activeProvider(previous) !== activeProvider(snapshot) ||
      previous?.context?.model !== snapshot.context?.model ||
      previous?.context?.modelLabel !== snapshot.context?.modelLabel ||
      snapshot.display?.showAllModelQuotas) quotaPreview = undefined;
  updateQuota(quota, snapshot.quotaSelection, snapshot.display?.showSidecarDesktopControls !== false);
  renderQuotaView(snapshot);
}

$('desktop-setup').addEventListener('click', async () => {
  const command = data?.desktopPet?.setupCommand;
  if (!command) return;
  const button = $('desktop-setup');
  try {
    if (!navigator.clipboard?.writeText) throw new Error('Clipboard unavailable');
    await navigator.clipboard.writeText(command);
    clearTimeout(copyReset);
    button.textContent = label('Copied. Run in a terminal.');
    copyReset = setTimeout(() => { button.textContent = label('Copy desktop install command'); }, 2500);
  } catch {
    const field = $('desktop-command');
    field.hidden = false;
    field.value = command;
    field.focus();
    field.select();
  }
});

function renderUpdate(update, previous) {
  $('update-banner').hidden = !update;
  if (update?.version !== previous?.version) {
    $('update-command').hidden = true;
    clearTimeout(updateCopyReset);
    updateCopyReset = undefined;
  }
  const release = $('update-release');
  if (update) release.setAttribute('href', update.releaseUrl);
  else release.removeAttribute('href');
  setText('update-version', update ? label('New version {version}', { version: update.version }) : '');
  setText('update-copy', label(updateCopyReset === undefined ? 'Copy command' : 'Copied'));
}

function renderUpdateFeedback() {
  const keys = {
    checking: 'Checking for updates…',
    latest: 'You’re up to date.',
    skipped: 'You’re up to date.',
    available: 'New version {version}',
    failed: 'Update check failed.'
  };
  setText('update-status', updateFeedback ? label(keys[updateFeedback.status] ?? keys.failed, updateFeedback) : '');
}

$('update-now').addEventListener('click', async () => {
  const button = $('update-now');
  if (button.disabled) return;
  button.disabled = true;
  updateFeedback = { status: 'checking' };
  renderUpdateFeedback();
  try {
    updateFeedback = await json('/api/updates/check', {});
    void poll();
  } catch {
    updateFeedback = { status: 'failed' };
  } finally {
    button.disabled = false;
    renderUpdateFeedback();
  }
});

$('update-copy').addEventListener('click', async () => {
  const update = data?.update;
  if (!data?.display?.checkUpdates || !update?.command) return;
  try {
    await navigator.clipboard.writeText(update.command);
    if (!data?.display?.checkUpdates || data.update?.version !== update.version) return;
    clearTimeout(updateCopyReset);
    setText('update-copy', label('Copied'));
    updateCopyReset = setTimeout(() => {
      updateCopyReset = undefined;
      setText('update-copy', label('Copy command'));
    }, 2500);
  } catch {
    if (!data?.display?.checkUpdates || data.update?.version !== update.version) return;
    const field = $('update-command');
    field.hidden = false;
    field.value = update.command;
    field.focus();
    field.select();
  }
});

$('update-dismiss').addEventListener('click', () => {
  if (data?.update) void update('/api/updates/dismiss', { version: data.update.version });
});

let outfitOptionsKey;
function renderWeeklySettings(config) {
  const mode = weeklyModeDraft?.value ?? config.weeklyQuotaSegmentMode ?? 'schedule';
  const days = weeklyDaysDraft ?? normalizeWeeklyQuotaDays(config.weeklyQuotaDays);
  weeklyModeInput.value = mode;
  weeklyDaysGroup.hidden = mode !== 'schedule';
  $('weekly-segment-count').hidden = mode !== 'custom';
  if (!editingWeeklySegments) weeklySegmentsInput.value = String(config.weeklyQuotaSegments ?? 7);
  for (const button of weeklyDaysGroup.children) {
    const selected = days.includes(Number(button.dataset.day));
    button.textContent = label(button.dataset.short).slice(0, 1);
    button.setAttribute('aria-pressed', selected);
    button.setAttribute('aria-disabled', selected && days.length === 1);
  }
}

function renderSettings(config) {
  const skins = data?.availableSkins?.filter(skin => skin.id !== 'default') ?? [];
  const outfit = $('pref-skin');
  const keyForOptions = JSON.stringify([language, skins]);
  if (outfitOptionsKey !== keyForOptions) {
    outfitOptionsKey = keyForOptions;
    outfit.replaceChildren(...[
      { id: 'auto', name: label('Auto · Follow Routine') },
      { id: 'default', name: label('Default') },
      ...skins
    ].map(({ id, name, names }) => {
      const option = document.createElement('option');
      option.value = id;
      option.textContent = names?.[language] ?? name;
      return option;
    }));
  }
  for (const key of settingSwitches) $('pref-' + key).checked = config[key] === true;
  renderWeeklySettings(config);
  for (const key of settingChoices) {
    if (key !== 'edgeInset' || !editingEdgeInset) $('pref-' + key).value = String(config[key] ?? '');
  }
  const selection = config[data?.characterId === 'claude' ? 'claudeSkin' : 'skin'];
  outfit.value = selection === 'auto' || skins.some(skin => skin.id === selection) ? selection : 'default';
  $('pref-quotaRingDisplay').value = config.showQuotaRing === false ? 'hidden' : config.quotaRingDisplay ?? 'always';
  $('pref-contextRingDisplay').value = config.showContextRing === false ? 'hidden' : config.contextRingDisplay ?? 'always';
  const edgeValue = $('pref-edgeInset-value');
  if (edgeValue && !editingEdgeInset) edgeValue.textContent = (config.edgeInset ?? 0) + 'px';
  document.documentElement.dataset.palette = config.sidebarPalette ?? 'google';
  document.documentElement.dataset.desktopControls = String(config.showSidecarDesktopControls !== false);
  const active = data?.desktopPet?.active === true;
  const visible = active && displaySwitches.some(key => config[key]);
  const desktop = $('desktop-pet');
  desktop.setAttribute('aria-pressed', visible);
  let desktopTooltip = 'Show the desktop overlay';
  if (visible) desktopTooltip = config.showPet ? 'Hide the desktop overlay temporarily' : 'Show the desktop pet';
  desktop.title = label(desktopTooltip);
  setText('desktop-status', label('Desktop Pet'));
  $('context-card').hidden = config.showSidecarContextCard === false;
  $('context-link').setAttribute('aria-pressed', active && config.showContextRing === true);
  for (const id of ['toy-feather', 'toy-yarn']) $(id).disabled = !config.showPet;
}

const cycleButton = $('api-value-cycle-badge');
cycleButton.addEventListener('click', () => {
  if (!data) return;
  return update('/api/presentation', () => ({
    key: 'apiPeriod', value: data.display?.apiPeriod === '5h' ? 'weekly' : '5h'
  }));
});

function renderApiValue(value, cycle, cycleId, period = 'weekly', manual = false) {
  const key = JSON.stringify([value, cycle, cycleId, period, language, manual]);
  if (key === apiValueKey) return;
  apiValueKey = key;
  const count = number => Number.isFinite(number) ? number.toLocaleString(language) : '—';
  const dollars = number => {
    if (!Number.isFinite(number)) return '—';
    const format = new Intl.NumberFormat(language, { minimumFractionDigits: 2, maximumFractionDigits: 2 });
    if (number > 0 && number < 0.01) return '< $' + format.format(0.01);
    return '$' + format.format(number);
  };
  const setAmount = (id, text) => {
    const node = $(id);
    if (text.startsWith('$')) {
      const prefix = document.createElement('span');
      prefix.className = 'api-value-approx';
      prefix.textContent = '≈';
      node.replaceChildren(prefix, document.createTextNode(text));
    } else {
      node.textContent = text;
    }
  };
  const percent = number => Number.isFinite(number)
    ? new Intl.NumberFormat(language, { style: 'percent', maximumFractionDigits: 1 }).format(number)
    : null;
  const family = cycleId?.split(':')[0];
  const provider = family === 'claude' ? 'Claude / GPT' : 'Gemini';
  const duration = period === '5h' ? '5h' : 'Weekly';
  const caption = family ? quotaName(language, provider + ' · ' + duration) : label(duration);
  cycleButton.hidden = false;
  cycleButton.dataset.family = family ?? '';
  cycleButton.textContent = manual ? label(duration) : caption.replace('Claude / GPT', 'Claude/GPT');
  cycleButton.title = label('Switch API period to {period}', { period: label(period === '5h' ? 'Weekly' : '5h') });
  cycleButton.setAttribute('aria-label', caption + '. ' + cycleButton.title);
  setAmount('api-value-cost', dollars(value?.costUsd));
  setAmount('api-value-cycle-cost', dollars(cycle?.costUsd));
  const rate = percent(value?.hitRate);
  for (const [prefix, usage] of [['api-value-cache', value], ['api-value-cycle-cache', cycle]]) {
    const summary = $(prefix + '-summary');
    const priced = Number.isFinite(usage?.savingsUsd);
    const tokens = Number.isFinite(usage?.readTokens) ? contextTokenCount(usage.readTokens) : null;
    summary.dataset.saved = String(priced && usage.savingsUsd > 0);
    summary.textContent = priced ? label('Saved {amount}', { amount: dollars(usage.savingsUsd) }) : '';
    setText(prefix + '-hits', tokens ? label('{tokens} cache hit', { tokens })
      : priced ? '' : label('Cache details unavailable'));
  }
  setText('api-value-input', count(value?.uncachedTokens));
  setText('api-value-cache', count(value?.readTokens) + (rate === null ? '' : ' · ' + rate));
  $('api-value-write-label').hidden = $('api-value-writes').hidden = !value?.writeTokens;
  setText('api-value-writes', count(value?.writeTokens));
  setText('api-value-output', count(value?.outputTokens));
  setText('api-value-total', count(value?.totalTokens));
  setText('api-value-read-cost', dollars(value?.cacheReadUsd));
  setText('api-value-full-price', dollars(value?.fullInputUsd));
  const cycleSection = $('api-value-cycle-section');
  cycleSection.hidden = !cycle;
  if (cycle) {
    const pool = quotaName(language, cycle.name);
    const chats = cycle.conversations === 1 ? label('{pool} cycle · 1 chat', { pool })
      : label('{pool} cycle · {count} chats', { pool, count: count(cycle.conversations ?? 0) });
    const cycleRate = percent(cycle.hitRate);
    setText('api-value-cycle-scope', chats);
    setText('api-value-cycle-saved', dollars(cycle.savingsUsd));
    setText('api-value-cycle-cache', count(cycle.readTokens) + (cycleRate === null ? '' : ' · ' + cycleRate));
    setText('api-value-cycle-total', count(cycle.totalTokens));
    setText('api-value-cycle-full-price', dollars(cycle.fullInputUsd));
  }
  const note = value?.unpricedCalls || cycle?.unpricedCalls ? label('Some model calls have no list price') : '';
  setText('api-value-note', note);
  $('api-value-note').hidden = !note;
}

function renderContext(context) {
  const key = JSON.stringify([context?.etag ?? context, language]);
  if (key === contextKey) return;
  contextKey = key;
  const { percent, tokens, usedPct } = contextReadouts(context);
  $('context-model').hidden = !context?.modelLabel;
  setText('context-model', context?.modelLabel ? label(context.modelLabel) : '');
  $('context-model').title = $('context-model').textContent;
  setText('context-percent', percent);
  setText('context-tokens', tokens);
  setText('context-cache', usedPct === null ? '—' : label('Last call cache hit {percent}% ({tokens})', {
    percent: Math.round(context.cacheHitRate ?? 0), tokens: contextTokenCount(context.cacheReadTokens)
  }));
  setText('context-capacity', usedPct === null ? '—' : context.compactionCount
    ? label('Compacted {count} · Saved {tokens}', {
      count: context.compactionCount, tokens: contextTokenCount(context.compactionSavedTokens)
    })
    : label('{tokens} free', { tokens: contextTokenCount(context.freeTokens) }));
  renderContextBreakdown(document, $('context-bar'), $('context-buckets'), context, label);
  setText('context-extensions', label('{skills} skills · {mcp} MCP', {
    skills: context?.skillsCount ?? 0, mcp: context?.mcpCount ?? 0
  }));
  $('context-tools').replaceChildren(...(context?.topTools ?? []).slice(0, 5).map(({ name, tokens }) => {
    const row = document.createElement('li');
    const title = document.createElement('span');
    title.textContent = name;
    title.title = name;
    const value = document.createElement('strong');
    value.textContent = contextTokenCount(tokens, 1);
    value.title = tokens.toLocaleString(language);
    row.append(title, value);
    return row;
  }));
}

$('desktop-pet').addEventListener('click', () => {
  if (!data) return;
  const id = currentConversationId();
  const report = activateConversation(id);
  void update('/api/desktop-pet/toggle', report ?? { conversationId: id, activatedAt: lastActivatedAt });
});

function showNotice(text) {
  setText('notice', label(text));
  $('notice').hidden = !text;
}

let pollTimer;
let polling = false;
let pollAgain = false;
let panelIntersects = false;
let activation;
let lastActivatedAt = 0;
const panel = document.querySelector('main');

function activateConversation(id) {
  lastActivatedAt = Math.max(Date.now(), lastActivatedAt + 1);
  activation = id === undefined ? undefined : { ...conversationDetails(id), activatedAt: lastActivatedAt };
  return activation;
}

function panelIsVisible() {
  if (!panelIntersects || document.hidden || document.visibilityState === 'hidden' ||
      panel.offsetParent === null || panel.checkVisibility?.({ opacityProperty: true, visibilityProperty: true }) === false) return false;
  const { width, height } = panel.getBoundingClientRect();
  return width > 0 && height > 0;
}

function watchPanelVisibility() {
  // The implicit root clips through the host's iframe even across origins.
  // Chromium's visibility tracking also handles a host overlay or visibility:hidden.
  const tracksVisibility = 'isVisible' in IntersectionObserverEntry.prototype;
  const observer = new IntersectionObserver(([entry]) => {
    const visible = entry.isIntersecting && entry.intersectionRatio > 0 &&
      (!tracksVisibility || entry.isVisible);
    if (visible === panelIntersects) return;
    panelIntersects = visible;
    if (!visible) {
      activation = undefined;
      roleDuet.stop();
      loopBoundary.finish();
    }
    void poll();
  }, tracksVisibility ? { trackVisibility: true, delay: 100 } : {});
  observer.observe(panel);
  document.addEventListener('visibilitychange', () => {
    if (document.hidden) activation = undefined;
    else {
      if (document.visibilityState === 'visible' && panelIsVisible()) activateConversation(currentConversationId());
      void poll();
    }
  });
  window.addEventListener('focus', () => {
    if (!document.hasFocus() || !panelIsVisible()) return;
    activateConversation(currentConversationId());
    void poll();
  });
}

async function poll() {
  clearTimeout(pollTimer);
  if (polling) {
    pollAgain = true;
    return;
  }
  polling = true;
  const before = revisionOfData;
  try {
    const conversationId = currentConversationId();
    const visible = panelIsVisible();
    if (!visible || conversationId === undefined) activation = undefined;
    else if (!activation || activation.conversationId !== conversationId) activateConversation(conversationId);
    const query = conversationId === null ? '?explicitEmpty=true'
      : conversationId === undefined ? '' : '?conversationId=' + encodeURIComponent(conversationId);
    const snapshot = activation
      ? await json('/api/conversation/visible', activation)
      : await json('/api/state' + query);
    if (!pending && before === revisionOfData && conversationId === currentConversationId()) {
      render(snapshot);
      if (connectionFailed) showNotice('');
      connectionFailed = false;
    }
  } catch {
    if (!pending) {
      connectionFailed = true;
      showNotice('Reconnecting to Gemini-chan…');
    }
  } finally {
    polling = false;
    if (pollAgain) {
      pollAgain = false;
      void poll();
    } else {
      pollTimer = setTimeout(poll, document.hidden ? 4000 : panelIntersects ? 250 : 1000);
    }
  }
}

let revisionOfData = 0;
let connectionFailed = false;

async function quotaMutation(path, body) {
  const controller = new AbortController();
  let timer;
  try {
    const deadline = new Promise((_resolve, reject) => {
      // An active plus one trailing refresh can each try both bounded CLI commands.
      timer = setTimeout(() => {
        controller.abort();
        reject(new Error('Quota refresh timed out'));
      }, 125_000);
    });
    return await Promise.race([json(path, body, controller.signal), deadline]);
  } finally {
    clearTimeout(timer);
  }
}

function update(path, body, failure = 'Gemini-chan could not save the change.') {
  pending++;
  revisionOfData++;
  mutations = mutations.then(async () => {
    try {
      const payload = typeof body === 'function' ? body() : body;
      render(await (path === '/api/quota/refresh' ? quotaMutation(path, payload) : json(path, payload)));
      showNotice('');
    } catch {
      showNotice(failure);
    } finally {
      revisionOfData++;
      pending--;
    }
  });
  return mutations;
}

function makeHearts() {
  for (const [index, drift] of [-42, -3, 31].entries()) {
    const heart = document.createElement('span');
    heart.className = 'heart';
    heart.textContent = '♥';
    heart.style.setProperty('--drift', drift + 'px');
    heart.style.animationDelay = index * 55 + 'ms';
    $('hearts').append(heart);
    setTimeout(() => heart.remove(), 1000);
  }
}

function pet() {
  void sound.unlock();
  void update('/api/action', { action: 'pet' });
}

function closeActions() {
  if ($('actions').matches(':popover-open')) $('actions').hidePopover();
}

function positionActions(x, y, context) {
  const menu = $('actions');
  menu.scrollTop = 0;
  menu.style.left = Math.min(Math.max(8, x), Math.max(8, innerWidth - menu.offsetWidth - 8)) + 'px';
  menu.style.top = Math.min(Math.max(8, y), Math.max(8, innerHeight - menu.offsetHeight - 8)) + 'px';
  if (context) $('auto').focus();
}

$('actions').addEventListener('toggle', event => {
  if (event.newState !== 'open') return;
  if (data) void update('/api/activity', {});
  if (contextMenu) return;
  const anchor = event.source || actionsAnchor;
  const { left, right, bottom } = anchor.getBoundingClientRect();
  positionActions(anchor === $('mode') ? left : right - $('actions').offsetWidth, bottom + 5, false);
});

let contextMenu = false;
let actionsAnchor = $('actions-button');
function openContextMenu(x, y) {
  contextMenu = true;
  if (!$('actions').matches(':popover-open')) $('actions').showPopover();
  positionActions(x, y, true);
}
for (const button of [$('actions-button'), $('mode')]) {
  button.addEventListener('click', () => {
    contextMenu = false;
    actionsAnchor = button;
  });
}
$('pet').addEventListener('contextmenu', event => {
  event.preventDefault();
  const rect = $('pet').getBoundingClientRect();
  openContextMenu(event.clientX || rect.left + rect.width / 2, event.clientY || rect.top + rect.height / 2);
});
$('pet').addEventListener('keydown', event => {
  if (event.key !== 'ContextMenu' && !(event.shiftKey && event.key === 'F10')) return;
  event.preventDefault();
  const rect = $('pet').getBoundingClientRect();
  openContextMenu(rect.left + rect.width / 2, rect.top + rect.height / 2);
});
$('pet').addEventListener('click', pet);

function selectAction(action) {
  closeActions();
  void update('/api/action', { action });
}

async function refreshQuota() {
  closeActions();
  const button = $('refresh');
  if (button.disabled) return;
  button.disabled = true;
  try {
    await update('/api/quota/refresh', {}, 'Quota refresh could not reach Gemini-chan.');
  } finally {
    button.disabled = false;
  }
}

$('auto').addEventListener('click', () => selectAction('auto'));
$('resume-auto').addEventListener('click', () => {
  selectAction('auto');
  $('mode').focus();
});
$('context-link').addEventListener('click', () => {
  if (data?.display) void update('/api/presentation', () => ({
    key: 'showContextRing', value: !(data.desktopPet?.active && data.display.showContextRing)
  }));
});
$('settings-button').addEventListener('click', () => {
  closeActions();
  $('settings').showModal();
});
for (const key of [...settingSwitches, ...settingChoices]) {
  const control = $('pref-' + key);
  if (key === 'edgeInset') {
    control.addEventListener('input', () => {
      editingEdgeInset = true;
      const edgeValue = $('pref-edgeInset-value');
      if (edgeValue) edgeValue.textContent = control.value + 'px';
    });
    control.addEventListener('pointercancel', () => {
      editingEdgeInset = false;
      if (data?.display) renderSettings(data.display);
    });
  }
  control.addEventListener('change', () => {
    if (key === 'edgeInset') editingEdgeInset = false;
    const value = settingSwitches.includes(key) ? control.checked : key === 'scale' || key === 'edgeInset' ? Number(control.value) : control.value;
    if (key === 'sfxEnabled' && value) void sound.unlock();
    void update('/api/presentation', { key: key === 'skin' && data?.characterId === 'claude' ? 'claudeSkin' : key, value }).then(() => {
      if (data?.display) renderSettings(data.display);
      if (key === 'characterMode' && data?.display?.characterMode === value && $('settings').open) $('settings').close();
      if (key === 'sfxEnabled' && value && data?.display?.sfxEnabled) void sound.play('pet');
    });
  });
}
weeklyModeInput.addEventListener('change', () => {
  if (!data?.display) return;
  const draft = { key: 'weeklyQuotaSegmentMode', value: weeklyModeInput.value };
  weeklyModeDraft = draft;
  renderWeeklySettings(data.display);
  void update('/api/presentation', draft).then(() => {
    if (weeklyModeDraft !== draft) return;
    weeklyModeDraft = undefined;
    renderWeeklySettings(data.display);
  });
});
for (const button of weeklyDaysGroup.children) {
  button.addEventListener('click', () => {
    if (!data?.display || weeklyDaysGroup.hidden) return;
    const days = weeklyDaysDraft ?? normalizeWeeklyQuotaDays(data.display.weeklyQuotaDays);
    const day = Number(button.dataset.day);
    if (days.length === 1 && days.includes(day)) return;
    const next = normalizeWeeklyQuotaDays(days.includes(day) ? days.filter(value => value !== day) : [...days, day]);
    weeklyDaysDraft = next;
    renderWeeklySettings(data.display);
    void update('/api/presentation', { key: 'weeklyQuotaDays', value: next }).then(() => {
      if (weeklyDaysDraft !== next) return;
      weeklyDaysDraft = undefined;
      renderWeeklySettings(data.display);
    });
  });
}
weeklySegmentsInput.addEventListener('input', () => { editingWeeklySegments = true; });
function commitWeeklySegments() {
  if (!editingWeeklySegments) return;
  editingWeeklySegments = false;
  const value = normalizeWeeklyQuotaSegments(weeklySegmentsInput.valueAsNumber);
  weeklySegmentsInput.value = String(value);
  void update('/api/presentation', { key: 'weeklyQuotaSegments', value }).then(() => {
    if (data?.display) renderSettings(data.display);
  });
}
weeklySegmentsInput.addEventListener('change', commitWeeklySegments);
weeklySegmentsInput.addEventListener('blur', commitWeeklySegments);
weeklySegmentsInput.addEventListener('keydown', event => {
  if (event.key === 'Enter') {
    event.preventDefault();
    commitWeeklySegments();
  }
});
for (const [id, kind] of [['toy-feather', 'feather'], ['toy-yarn', 'yarn'], ['toy-away', null]]) {
  $(id).addEventListener('click', () => {
    closeActions();
    void update('/api/desktop-pet/toy', { kind }, 'Could not change the desktop toy.');
  });
}
$('refresh').addEventListener('click', refreshQuota);

async function start() {
  try {
    const response = await json('/api/actions');
    const { actions: catalog, quoteBooks, claudeQuotes, fallbackFrame } = response;
    claudeMenu = response.claudeMenu ?? {};
    const makePickers = books => Object.fromEntries(Object.entries(books ?? {})
      .map(([id, book]) => [id, createQuotePicker(book)]));
    pickersByCharacter = { gemini: makePickers(quoteBooks), claude: makePickers(claudeQuotes) };
    pickers = pickersByCharacter.gemini;
    for (const action of catalog) {
      actions.set(action.id, action);
      const button = document.createElement('button');
      button.type = 'button';
      button.className = 'menu-button';
      button.setAttribute('aria-pressed', 'false');
      const icon = document.createElement('span');
      icon.setAttribute('aria-hidden', 'true');
      icon.className = 'menu-icon';
      icon.textContent = action.icon;
      const text = document.createElement('span');
      text.textContent = actionLabel(language, action);
      button.append(icon, text);
      button.addEventListener('click', () => selectAction(action.id));
      $(action.group).append(button);
      actionButtons.set(action.id, { button, text });
    }
    watchPanelVisibility();
    void spriteUrl(fallbackFrame ?? defaultIdleFrame);
    void poll();
  } catch {
    showNotice('Gemini-chan could not load its actions. Reopen the panel to try again.');
  }
}

void start();
