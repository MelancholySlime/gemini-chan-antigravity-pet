import { BrowserWindow, Menu, Tray, app, globalShortcut, ipcMain, nativeImage, protocol, screen } from 'electron';
import { watchHostFocus } from './host-focus.mjs';
import { watchFile } from 'node:fs';
import { dirname, join } from 'node:path';
import { fileURLToPath } from 'node:url';
import {
  claimRoutineGreeting, clearAutoStartDismissed, desktopHostPath, desktopMask, desktopPidPath, desktopPositionKeys, desktopQuitPath, desktopScales, desktopToyPath,
  markAutoStartDismissed, unifiedConfigPath, readJson, readUnifiedConfig, resetDesktopPositions, setUnifiedConfig, watchUnifiedConfig, writeJson
} from '../scripts/runtime-paths.mjs';
import { clearDesktopRecord, currentDesktopHost, desktopHeartbeatIntervalMs, sameDesktopInstance, watchDesktopParent } from '../scripts/desktop-pet.mjs';
import { createCompactionTracker } from '../scripts/context-engine.mjs';
import { discoverDuetVideos } from '../scripts/duet-assets.mjs';
import { roleDuetMedia } from '../scripts/role-duet.mjs';
import { characterForConversation } from '../scripts/character-selection.mjs';
import { getCharacter } from '../scripts/character-registry.mjs';
import { readSkinMedia } from '../scripts/asset-resolver.mjs';
import { evaluateRoutine } from '../scripts/routine.mjs';
import { contextTokenCount } from '../scripts/context-display.mjs';
import { createActionPlayback, createTokenReward, dragAction, dragInteracts } from './action-playback.mjs';
import { loadCharacter } from './character-loader.mjs';
import { usesWindowShape } from './hit-test.mjs';
import { createOverlayInput, popupOverlayMenu } from './overlay-input.mjs';
import { connectX11InputShape } from './x11-input-shape.mjs';
import { createTaskbarHost } from './taskbar-host.mjs';
import { baseSize, desktopAnchorPoint, dockedRingPoint, petNearHorizontalEdge, placeDesktopWindow,
  placeRingPair, placeRingWindow, sidebarWidth, visibleDesktopElements } from './layout.mjs';
import { createLogger } from './logger.mjs';
import { characterPack, createAntigravityAdapter } from './adapters/antigravity.mjs';
import { formatQuotaAlert, formatQuotaReport } from './quota.mjs';
import { createDesktopQuotaPoller } from './quota-fallback.mjs';
import { createConversationBubbles, createPetPokes, createSleepTaps, createToyPlay, isPetting, isWorking } from '../sidecars/gemini_chan/interactions.mjs';
import { bubbleDurationMs, minDisplayMs } from './quote-throttle.mjs';
import { actionLabel, languages, quotaName, t } from '../sidecars/gemini_chan/i18n.mjs';
import { createClipPlayback, oneShotMs } from '../sidecars/gemini_chan/idle.mjs';
import { completionCue, soundForAction } from '../sidecars/gemini_chan/sfx.mjs';
import { quotaEntries } from '../sidecars/gemini_chan/quota.mjs';

const localFile = path => fileURLToPath(new URL(path, import.meta.url));
const log = createLogger(join(dirname(unifiedConfigPath), 'desktop.log'));
const mac = process.platform === 'darwin';
const win = process.platform === 'win32';
const x11 = process.platform === 'linux';
const shapedInput = usesWindowShape(process.platform, process.env);
const isWindowVisible = window => !window.isDestroyed() && window.isVisible();
const validScreenPoint = point => Number.isFinite(point?.x) && Number.isFinite(point?.y) &&
  Math.abs(point.x) <= 1_000_000 && Math.abs(point.y) <= 1_000_000;
const visibilityShortcut = 'CommandOrControl+Shift+G';
const sides = [['Left', 'left'], ['Right', 'right']];
const sizeLabels = ['Small (60%)', 'Compact (80%)', 'Normal (100%)', 'Large (120%)', 'Extra Large (140%)'];
const groups = [
  ['Work States', 'work'], ['Reactions & Specials', 'reaction'], ['Chill & Vibes', 'vibe']
];

protocol.registerSchemesAsPrivileged([{ scheme: 'gemini-skin', privileges: { standard: true, stream: true } }]);
app.commandLine.appendSwitch('autoplay-policy', 'no-user-gesture-required');
if (x11) app.commandLine.appendSwitch('ozone-platform', 'x11');
if (mac && !readUnifiedConfig().showDockIcon) app.dock?.hide();
if (!app.requestSingleInstanceLock()) app.quit();
else {
  process.on('uncaughtExceptionMonitor', (error, origin) => log(origin, error));
  process.on('SIGTERM', () => app.quit());
  app.whenReady().then(start).catch(error => {
    log('Desktop pet failed to start', error);
    console.error('Desktop pet failed to start:', error);
    app.exit(1);
  });
}

async function start() {
  let presentation = readUnifiedConfig();
  if (!desktopMask(presentation)) {
    app.quit();
    return;
  }
  const loadedCharacters = new Map();
  function loadPack(id) {
    if (!loadedCharacters.has(id)) loadedCharacters.set(id,
      loadCharacter({ ...characterPack, characterId: id, skin: presentation[getCharacter(id).skinKey] }, log));
    return loadedCharacters.get(id);
  }
  let character = loadPack(characterForConversation(presentation).id);
  const duetMedia = Object.fromEntries(['gemini', 'claude'].map(id =>
    [id, roleDuetMedia(loadPack(id).assetsFor('default'))]));
  const combinedDuets = discoverDuetVideos({ target: 'desktop' }).urls;
  let assets = character;
  const source = createAntigravityAdapter(character);
  const quotaPoller = createDesktopQuotaPoller();
  let actions = new Map([...character.actions, ...character.variants].map(action => [action.id, action]));
  const actionIds = new Set(actions.keys());
  const settings = {
    lockAction: !presentation.autoMode,
    pinned: presentation.autoMode ? null : presentation.pinned ?? source.idleAction,
    alwaysOnTop: presentation.alwaysOnTop,
    quietBubbles: presentation.quietBubbles,
    showBubble: presentation.showBubble
  };
  let quotaSelection = presentation.quotaSelection;
  let configMonitor;
  let lastToyRequest;
  let lastCompletion;
  const playback = createActionPlayback(settings, Date.now, { actions: character.actions });
  const conversationBubbles = createConversationBubbles((greetingDateKey, scene) =>
    claimRoutineGreeting('desktop', greetingDateKey, scene));
  let visibleConversation;
  const petPokes = createPetPokes();
  const clips = createClipPlayback();
  let actionSelectionRevision = 0;
  const toy = createToyPlay();
  const sleepTaps = createSleepTaps();
  const trackCompaction = createCompactionTracker();
  const tokenReward = createTokenReward();
  let compactionUntil = 0;
  let finishedReset;
  let finishedError;
  let pendingFeeding = false;
  let compaction;
  let position;
  let layoutSide = presentation.side;
  let windowScale;
  let petAnchor;
  let placementPending = false;
  let overlayHidden = false;
  let hostActive = false;
  let stopFocus;
  function syncFocusMode() {
    stopFocus?.();
    hostActive = false;
    stopFocus = !settings.alwaysOnTop ? watchHostFocus(active => {
      if (exiting || active === hostActive) return;
      hostActive = active;
      if (active === null) setAlwaysOnTop();
      if (!active && drag) endDrag();
      syncVisibility();
    }, error => log('Antigravity focus monitor', error)) : undefined;
  }
  let lastUpdate = 0;
  let ringsRevealed = false;
  let nearEdge = false;
  let drag;
  let dragMoveTimer;
  let lastDragMoveAt = 0;
  const dragFrameMs = 16;
  const x11CalibrateMs = 80;
  let patCount = 0;
  let sleepyTapCount = 0;
  let current;
  let currentQuote;
  let quoteId = 0;
  let quoteReadyAt = 0;
  let quotaRowsKey;
  let quotaRows;
  let tray;
  let trayMenuKey;
  let updateTimer;
  let inputTimer;
  let inputInterval;
  let dockHideTimer;
  let heartbeatTimer;
  let quitTimer;
  let desktopPublished = false;
  let lastDockShow = -Infinity;
  let taskbarHost;
  const instance = { pid: process.pid, startedAt: Date.now() };
  let exiting = false;
  const inputShape = shapedInput ? await connectX11InputShape() : null;
  const ringKinds = ['quota', 'context'];
  const overlays = new Map();
  let windowsReady = false;

  for (const kind of ['character', ...ringKinds]) {
    const window = new BrowserWindow({
      ...baseSize, title: character.name, icon: character.logoPath,
      transparent: true, backgroundColor: '#00000000', frame: false, hasShadow: false,
      resizable: false, maximizable: false, fullscreenable: false,
      focusable: false, thickFrame: false, skipTaskbar: win || !presentation.showDockIcon, show: false,
      ...(mac && { type: 'panel', enableLargerThanScreen: true }),
      webPreferences: { preload: localFile('./preload.cjs'), partition: 'overlay-' + kind,
        sandbox: true, contextIsolation: true, nodeIntegration: false }
    });
    const page = window.webContents;
    const input = createOverlayInput(window, inputShape);
    const overlay = { kind, window, page, input, loading: true, reloadAttempts: 0, calibrationPending: false };
    overlays.set(kind, overlay);
    page.on('will-navigate', event => event.preventDefault());
    page.setWindowOpenHandler(() => ({ action: 'deny' }));
    page.on('render-process-gone', (_event, details) => {
      log('render-process-gone', { kind, ...details });
      overlay.rejectLoad?.(new Error('Renderer exited during load'));
      if (windowsReady && !exiting && !overlay.loading && !overlay.failed) void loadWindow(overlay, true);
    });
    page.on('did-fail-load', (_event, code, description, url, isMainFrame) => {
      log('did-fail-load', { kind, code, description, url, isMainFrame });
    });
    page.on('console-message', ({ level, message, sourceId, lineNumber }) => {
      if (level === 'error') log('Renderer error', { kind, message, sourceId, lineNumber });
    });
    window.setMenuBarVisibility(false);
    if (mac) window.setWindowButtonVisibility(false);
    syncWindowLevel(window);
    input.poll();
    window.on('close', event => {
      if (exiting) return;
      event.preventDefault();
      if (window.isVisible()) hideElement(kind);
    });
    window.on('show', () => {
      if (x11 && overlay.calibrationPending && !drag) scheduleOverlayCalibration(overlay);
      input.invalidate();
      input.poll(screen.getCursorScreenPoint());
    });
    window.on('hide', () => {
      stopOverlayCalibrationTimer(overlay);
      if (drag?.overlay === overlay) endDrag();
      input.poll();
    });
    window.on('closed', () => {
      clearOverlayCalibration(overlay);
      input.dispose();
      if (drag?.overlay === overlay) endDrag({ windowClosed: true });
    });
  }

  const pet = overlays.get('character');
  const { window, page } = pet;
  page.session.protocol.handle('gemini-skin', request => {
    const asset = request.method === 'GET' && assets.staticRoutes.get(request.url);
    if (asset) {
      try {
        return new Response(readSkinMedia(asset), { headers: {
          'Content-Type': request.url.endsWith('.webm') ? 'video/webm' : 'image/png',
          'Cache-Control': 'no-store'
        } });
      } catch {
        // The allowlisted file may have changed since discovery.
      }
    }
    return new Response(null, { status: 404 });
  });

  async function loadOverlay(overlay) {
    const ready = new Promise(resolve => { overlay.completeLoad = resolve; });
    const aborted = new Promise((_resolve, reject) => { overlay.rejectLoad = reject; });
    const timeout = setTimeout(() => overlay.rejectLoad(new Error('Renderer did not become ready')), 5000);
    try {
      await Promise.race([Promise.all([overlay.window.loadFile(localFile('./index.html')), ready]), aborted]);
    } finally {
      clearTimeout(timeout);
      overlay.completeLoad = overlay.rejectLoad = undefined;
    }
  }

  async function loadWindow(overlay, recovering = false) {
    const { kind, window, page, input } = overlay;
    overlay.loading = true;
    if (recovering) {
      input.setRegions([]);
      if (drag?.overlay === overlay) endDrag();
      input.poll();
      window.hide();
    }
    try {
      if (!recovering) {
        try {
          await loadOverlay(overlay);
          if (!page.isCrashed()) return;
        } catch (error) { log('Could not load desktop renderer', { kind, error }); }
      }
      while (!exiting && !window.isDestroyed() && overlay.reloadAttempts < 2) {
        overlay.reloadAttempts++;
        try {
          await loadOverlay(overlay);
          if (!page.isCrashed()) return;
        } catch (error) { log('Could not reload desktop renderer', { kind, attempt: overlay.reloadAttempts, error }); }
      }
      overlay.failed = true;
    } finally {
      overlay.loading = false;
      if (!exiting && !overlay.failed && !page.isCrashed() && !window.isDestroyed()) {
        page.setZoomFactor(overlay.scale);
        page.send('pet:update', stateFor(kind));
        if (overlay.ring) page.send('pet:ring-layout', overlay.ring);
        page.send('pet:measure');
      }
      syncVisibility();
    }
  }

  function publishDesktopStatus() {
    if (desktopPublished) return;
    desktopPublished = true;
    try { clearAutoStartDismissed(); } catch {}
    const heartbeat = () => {
      try { writeJson(desktopPidPath, { ...instance, heartbeatAt: Date.now() }); }
      catch (error) { log('Could not publish desktop pet status', error); }
    };
    heartbeat();
    heartbeatTimer = setInterval(heartbeat, desktopHeartbeatIntervalMs).unref();
    quitTimer = setInterval(() => {
      if (sameDesktopInstance(readJson(desktopQuitPath), instance)) app.quit();
    }, 200).unref();
    process.once('exit', () => {
      clearDesktopRecord(desktopPidPath, instance);
      clearDesktopRecord(desktopQuitPath, instance);
    });
  }

  function syncWindowLevel(target) {
    if (mac) target.setVisibleOnAllWorkspaces(true, { visibleOnFullScreen: true, skipTransformProcessType: true });
    if (settings.alwaysOnTop) target.setAlwaysOnTop(true, 'screen-saver', 1);
    else if (hostActive !== null) target.setAlwaysOnTop(true, 'floating');
    else target.setAlwaysOnTop(false);
  }

  function setAlwaysOnTop() {
    for (const { window } of overlays.values()) if (!window.isDestroyed()) syncWindowLevel(window);
  }

  // Record a user-initiated close so auto-start does not immediately relaunch the pet.
  function quitByUser() {
    try {
      const hostPid = currentDesktopHost(process.env.GEMINI_CHAN_HOST_PID);
      if (hostPid) markAutoStartDismissed(hostPid);
    } catch {}
    app.quit();
  }

  function syncTaskbarHost(show) {
    if (show && !exiting) {
      taskbarHost ??= createTaskbarHost(BrowserWindow, {
        title: character.name, icon: character.logoPath,
        // Clicking the taskbar button toggles the pet overlays.
        onClick: toggleVisibility,
        // Closing the taskbar window quits the app.
        onClose: quitByUser
      });
    } else {
      taskbarHost?.destroy();
      taskbarHost = undefined;
    }
  }

  async function syncDockVisibility(show) {
    if (win) {
      syncTaskbarHost(show);
      return;
    }
    if (!mac) {
      for (const { window } of overlays.values()) if (!window.isDestroyed()) window.setSkipTaskbar(!show);
      return;
    }
    clearTimeout(dockHideTimer);
    if (show) {
      if (!app.dock?.isVisible()) {
        lastDockShow = Date.now();
        try { await app.dock?.show(); }
        catch (error) { log('Could not show Dock icon', error); }
      }
      if (!exiting && presentation.showDockIcon) setAlwaysOnTop();
      return;
    }
    const hide = () => {
      if (exiting || presentation.showDockIcon) return;
      app.dock?.hide();
      setAlwaysOnTop();
    };
    // Electron ignores Dock hide requests for one second after a show.
    const wait = 1100 - (Date.now() - lastDockShow);
    if (wait > 0) dockHideTimer = setTimeout(hide, wait);
    else hide();
  }

  function pushCursor(cursor) {
    if (current?.toy !== 'feather' || !position || !window.isVisible() || page.isCrashed()) return;
    page.send('pet:cursor', {
      x: (cursor.x - position.x) / windowScale,
      y: (cursor.y - position.y) / windowScale
    });
  }

  function pollInput() {
    if (!windowsReady || exiting) return;
    const feather = isWindowVisible(window) && !drag?.character && current?.toy === 'feather';
    let cursor;
    for (const { window, input } of overlays.values()) {
      if (!input.nativeShapeActive && !window.isDestroyed() && window.isVisible()) {
        input.poll(cursor ??= screen.getCursorScreenPoint());
      }
    }
    if (feather) pushCursor(cursor ?? screen.getCursorScreenPoint());
  }

  function syncInputTimer() {
    if (!windowsReady || exiting) return;
    const feather = isWindowVisible(window) && !drag?.character && current?.toy === 'feather';
    const needsCursor = [...overlays.values()].some(({ window, input }) =>
      !window.isDestroyed() && window.isVisible() && !input.nativeShapeActive);
    const interval = feather || needsCursor ? 15 : 250;
    if (interval === inputInterval) return;
    clearInterval(inputTimer);
    inputInterval = interval;
    inputTimer = setInterval(pollInput, interval);
  }

  function stopOverlayCalibrationTimer(overlay) {
    clearTimeout(overlay.calibrateTimer);
    overlay.calibrateTimer = undefined;
  }

  function clearOverlayCalibration(overlay) {
    stopOverlayCalibrationTimer(overlay);
    overlay.calibrationPending = false;
  }

  function calibrateOverlayBounds(overlay) {
    overlay.calibrateTimer = undefined;
    // The active gesture will reschedule any pending calibration when it ends.
    if (exiting || drag || overlay.window.isDestroyed() || !overlay.window.isVisible()) return;
    const requested = overlay.requestedBounds;
    if (!requested) return;
    const live = overlay.window.getBounds();
    overlay.calibrationPending = false;
    if (!Number.isFinite(live?.x) || !Number.isFinite(live?.y)) return;
    // Ignore <= 1 DIP fractional-scale pixel rounding; calibrate only when the WM clamped the window.
    if (Math.abs(live.x - requested.x) <= 1 && Math.abs(live.y - requested.y) <= 1) return;
    const calibrated = { x: live.x, y: live.y, width: requested.width, height: requested.height };
    overlay.actualBounds = calibrated;
    overlay.requestedBounds = calibrated;
    const scale = overlay.scale ?? windowScale ?? 1;
    const display = screen.getDisplayNearestPoint({ x: calibrated.x, y: calibrated.y });
    overlay.input.place(calibrated, scale, display.scaleFactor || 1);
    overlay.input.poll(screen.getCursorScreenPoint());
    if (overlay.kind === 'character') {
      position = calibrated;
      const config = { ...presentation, showPet: true, showQuotaRing: false, showContextRing: false, contourEdges: true };
      petAnchor = desktopAnchorPoint(calibrated, layoutSide, scale, config);
    } else if (overlay.ringTargetBounds && overlay.ringBase) {
      const nextRing = {
        x: overlay.ringBase.x + (overlay.ringTargetBounds.x - calibrated.x) / scale,
        y: overlay.ringBase.y + (overlay.ringTargetBounds.y - calibrated.y) / scale
      };
      const ringChanged = !overlay.ring || overlay.ring.x !== nextRing.x || overlay.ring.y !== nextRing.y;
      overlay.ring = nextRing;
      if (ringChanged && !overlay.loading && !overlay.page.isCrashed()) {
        overlay.page.send('pet:ring-layout', overlay.ring);
      }
    }
  }

  function scheduleOverlayCalibration(overlay) {
    if (!x11) return;
    stopOverlayCalibrationTimer(overlay);
    overlay.calibrationPending = true;
    if (drag) return;
    overlay.calibrateTimer = setTimeout(() => calibrateOverlayBounds(overlay), x11CalibrateMs);
    overlay.calibrateTimer.unref?.();
  }

  function placeOverlay(overlay, bounds, scale, display) {
    const { window, page, input } = overlay;
    let actual;
    if (x11) {
      const prev = overlay.requestedBounds;
      const sameBounds = Boolean(prev && overlay.displayId === display.id &&
        prev.x === bounds.x && prev.y === bounds.y && prev.width === bounds.width && prev.height === bounds.height);
      actual = overlay.actualBounds;
      if (!sameBounds || !actual) {
        const normalized = { x: bounds.x, y: bounds.y, width: bounds.width, height: bounds.height };
        overlay.requestedBounds = normalized;
        overlay.displayId = display.id;
        window.setBounds(normalized);
        // On X11, ConfigureNotify is asynchronous so a synchronous getBounds() right after
        // setBounds() returns the previous frame's position and rounds fractional-DPI sizes up.
        actual = normalized;
        overlay.actualBounds = actual;
        scheduleOverlayCalibration(overlay);
      }
    } else {
      window.setBounds(bounds);
      actual = window.getBounds();
    }
    input.place(actual, scale, display.scaleFactor || 1);
    if (overlay.scale !== scale) {
      page.setZoomFactor(scale);
      overlay.scale = scale;
      if (!overlay.loading && !page.isCrashed()) page.send('pet:measure');
    }
    input.poll(screen.getCursorScreenPoint());
    return actual;
  }

  function placeRing(kind, target, display, placement = placeRingWindow(target, display.workArea,
    presentation.scale, presentation.edgeInset)) {
    const overlay = overlays.get(kind);
    const { bounds, center, scale, ring } = placement;
    overlay.ringTargetBounds = bounds;
    overlay.ringBase = ring;
    const actual = placeOverlay(overlay, bounds, scale, display);
    overlay.center = center;
    const nextRing = { x: ring.x + (bounds.x - actual.x) / scale, y: ring.y + (bounds.y - actual.y) / scale };
    const ringChanged = !overlay.ring || overlay.ring.x !== nextRing.x || overlay.ring.y !== nextRing.y;
    overlay.ring = nextRing;
    if ((!x11 || ringChanged) && !overlay.loading && !overlay.page.isCrashed()) {
      overlay.page.send('pet:ring-layout', overlay.ring);
    }
  }

  function place(target = presentation.characterPosition, display, dragging = false) {
    const petDisplay = display ?? (target ? screen.getDisplayNearestPoint(target) : screen.getPrimaryDisplay());
    const workArea = petDisplay.workArea;
    const lockSide = x11 && dragging;
    const config = {
      ...presentation, showPet: true, showQuotaRing: false, showContextRing: false, contourEdges: true,
      ...(lockSide && { lockSide: true })
    };
    const referenceSide = lockSide ? layoutSide : config.side;
    // A saved point is the stage anchor in screen DIPs. Convert it using the
    // destination zoom so changing size or display does not shift the anchor.
    const { scale } = placeDesktopWindow(null, workArea, config, referenceSide);
    const offset = desktopAnchorPoint({ x: 0, y: 0 }, referenceSide, scale, config);
    const origin = target && { x: target.x - offset.x, y: target.y - offset.y };
    const { side, ...bounds } = placeDesktopWindow(origin, workArea, config, referenceSide);
    const changedSide = layoutSide !== side;
    layoutSide = side;
    windowScale = bounds.scale;
    const { x, y, width, height } = bounds;
    if (!window.isDestroyed()) position = placeOverlay(pet, { x, y, width, height }, windowScale, petDisplay);
    petAnchor = desktopAnchorPoint(position, side, windowScale, config);
    nearEdge = petNearHorizontalEdge(position, side, windowScale, config, workArea);
    const rings = ringKinds.flatMap(kind => {
      const saved = presentation[desktopPositionKeys[kind]];
      if (overlays.get(kind).window.isDestroyed() || drag?.overlay.kind === kind || (dragging && saved)) return [];
      const target = saved ?? dockedRingPoint(kind, position, side, windowScale, presentation);
      const display = saved ? screen.getDisplayNearestPoint(saved) : petDisplay;
      return [{ kind, target, display, displayId: display.id, workArea: display.workArea }];
    });
    const placements = rings.length === 2 && presentation.showQuotaRing && presentation.showContextRing
      ? placeRingPair(...rings, presentation.scale, presentation.edgeInset) : [];
    for (const [index, { kind, target, display }] of rings.entries()) {
      placeRing(kind, target, display, placements[index]);
    }
    return changedSide;
  }

  function syncVisibility() {
    if (!windowsReady || exiting) return;
    const visible = visibleDesktopElements(presentation, ringsRevealed);
    const requested = [...overlays.values()].filter(({ kind }) => visible[kind]);
    if (requested.length && requested.every(({ failed, window }) => failed || window.isDestroyed())) {
      app.quit();
      return;
    }
    for (const [kind, overlay] of overlays) {
      const { window, page, input, loading, failed } = overlay;
      if (loading || failed || window.isDestroyed() || page.isCrashed()) continue;
      // A ready pet can start in the background and must still accept stop requests.
      if (visible[kind]) publishDesktopStatus();
      const show = visible[kind] && !overlayHidden && (settings.alwaysOnTop || hostActive !== false);
      if (show && !window.isVisible()) {
        input.poll(screen.getCursorScreenPoint());
        window.showInactive();
        page.send('pet:update', { ...stateFor(kind), overlayRestored: true });
      } else if (!show && window.isVisible()) {
        page.send('pet:dismiss-report');
        window.hide();
      }
    }
    syncInputTimer();
  }

  function syncConfig(force) {
    const previous = presentation;
    presentation = configMonitor?.read(force) ?? readUnifiedConfig();
    if (previous === presentation) {
      if (windowsReady && !drag && placementPending) {
        placementPending = false;
        place();
      }
      return;
    }
    if (previous.language !== presentation.language || !presentation.showPet ||
        (!presentation.showBubble && !currentQuote?.interactive)) currentQuote = undefined;
    if (previous.showPet && !presentation.showPet) toy.select(null);
    if (previous.showPet !== presentation.showPet || hasClickRings(previous) !== hasClickRings(presentation)) ringsRevealed = false;
    if (previous.side !== presentation.side || previous.scale !== presentation.scale ||
        previous.edgeInset !== presentation.edgeInset || previous.showPet !== presentation.showPet ||
        previous.showQuotaRing !== presentation.showQuotaRing || previous.showContextRing !== presentation.showContextRing ||
        Object.values(desktopPositionKeys).some(key => previous[key]?.x !== presentation[key]?.x ||
          previous[key]?.y !== presentation[key]?.y)) placementPending = true;
    if (windowsReady && !drag && placementPending) {
      placementPending = false;
      place();
    }
    if (previous.autoMode !== presentation.autoMode || previous.pinned !== presentation.pinned) {
      actionSelectionRevision++;
      clips.cancel(Date.now());
      playback.setLocked(!presentation.autoMode);
      playback.select(presentation.autoMode ? null : presentation.pinned ?? source.idleAction);
    }
    if (settings.alwaysOnTop !== presentation.alwaysOnTop) {
      settings.alwaysOnTop = presentation.alwaysOnTop;
      syncFocusMode();
      setAlwaysOnTop();
    }
    syncVisibility();
    if (previous.showDockIcon !== presentation.showDockIcon) {
      syncDockVisibility(presentation.showDockIcon);
    }
    settings.showBubble = presentation.showBubble;
    settings.quietBubbles = presentation.quietBubbles;
    quotaSelection = presentation.quotaSelection;
  }

  function syncToy() {
    const request = readJson(desktopToyPath);
    if (!request?.id || request.id === lastToyRequest) return;
    lastToyRequest = request.id;
    if (Date.now() - request.requestedAt >= 10_000 ||
        ![null, 'feather', 'yarn'].includes(request.kind) ||
        (request.kind && !presentation.showPet)) return;
    toy.select(request.kind);
    if (request.kind && clips.active?.routineAmbient) clips.cancel(Date.now());
    playback.interrupt();
    source.interact();
  }

  function update({ interactive = false, forceConfig = false } = {}) {
    if (exiting || window.isDestroyed()) return;
    lastUpdate = Date.now();
    syncConfig(forceConfig);
    if (!desktopMask(presentation)) {
      app.quit();
      return;
    }
    syncToy();
    const { showPet, showQuotaRing, showContextRing: showContext, language, sfxEnabled, contextRingMode, ignoreReducedMotion } = presentation;
    const now = Date.now();
    const routine = evaluateRoutine(new Date(now));
    clips.expire(now);
    // Desktop playback schedules its own idle actions while the adapter tracks work and quotas.
    let characterEvidence;
    const snapshot = source.snapshot(false, quotaSelection, true, Boolean(clips.active),
      (context, hook, conversationId) => {
        if (drag?.character || (clips.active && presentation.characterMode === 'auto' &&
            conversationId === visibleConversation)) return character;
        const selected = characterForConversation(presentation, context, hook, conversationId);
        characterEvidence = selected.reason;
        const pack = loadPack(selected.id);
        if (pack !== character) {
          clips.cancel(now);
          playback.interrupt();
          sleepTaps.reset();
          currentQuote = undefined;
          actionSelectionRevision++;
          character = pack;
          tray?.setToolTip(character.name);
        }
        return pack;
      });
    const nextAssets = clips.active ? assets :
      character.assetsFor(presentation[getCharacter(character.characterId).skinKey], routine);
    if (assets !== nextAssets) {
      assets = nextAssets;
      actions = new Map([...assets.actions, ...assets.variants].map(action => [action.id, action]));
      source.setActions(assets.actions, assets.variants);
      playback.setActions(assets.actions);
    }
    const compressed = trackCompaction(snapshot.context);
    if (snapshot.conversationId !== visibleConversation) {
      pendingFeeding = false;
      visibleConversation = snapshot.conversationId;
      sleepTaps.reset();
      petPokes.reset();
      lastCompletion = undefined;
    }
    if (compaction && compaction.id !== snapshot.context?.conversationId) {
      compaction = undefined;
      compactionUntil = 0;
    }
    if (compressed && (window.isVisible() || isWindowVisible(overlays.get('context').window))) {
      compaction = compressed;
      compactionUntil = now + oneShotMs;
      playSound('compaction');
      if (showPet && settings.showBubble) sendQuote({
        text: '-' + contextTokenCount(compressed.savedTokens) + ' ' + t(language, 'CTX') + ' ✦',
        style: 'thought'
      });
    }
    const error = snapshot.state === 'error';
    const canPlay = showPet && window.isVisible() && !(drag?.character && drag.moving);
    const canFeed = canPlay && !settings.lockAction && !playback.selected;
    if (tokenReward(snapshot) && canFeed) pendingFeeding = true;
    if (error) {
      pendingFeeding = false;
      petPokes.reset();
    }
    if (pendingFeeding && canFeed && !clips.active && !snapshot.hookOneShotToken) {
      playback.select('eat_tokens', { oneShot: true });
      pendingFeeding = false;
    }
    const consumed = snapshot.state === 'reset_hype' && snapshot.resetUntil === finishedReset ||
      error && snapshot.errorUntil === finishedError;
    const normalState = consumed ? { ...snapshot, state: 'idle', pose: 'idle' } : snapshot;
    let normal = playback.resolve(normalState, {
      canIdle: canPlay && !toy.kind, nearEdge, routine,
      allowSleepEdge: !clips.active && !petPokes.resolve(snapshot.work, now)
    });
    if (normal === 'sleeping' && snapshot.work) normal = snapshot.pose;
    const work = snapshot.work || (playback.selected && isWorking(normal) ? normal : null);
    const poke = petPokes.resolve(work, now);
    const toyEligible = !work && !poke && !playback.selected && normal === 'idle' && normalState.state === 'idle';
    const playingToy = toy.playbackToken !== undefined && clips.active?.key === toy.playbackToken;
    const toyAction = playingToy ? clips.active.id : toy.resolve(toyEligible ? 'idle' : 'busy', now);
    let candidate;
    if (canPlay && error && !consumed && (!settings.lockAction || clips.active)) {
      const until = snapshot.errorUntil;
      candidate = { id: 'error', key: 'error:' + until, complete: () => { finishedError = until; } };
    } else if (canPlay && !error) {
      if (poke) {
        candidate = { id: poke.id, key: poke.token, interactive: true, complete: () => petPokes.finish(poke.token) };
      } else if (toyAction) {
        const token = toy.playbackToken;
        candidate = { id: toyAction, key: token, interactive: true, complete: at => toy.finish(token, at) };
      } else if (playback.oneShotToken !== undefined) {
        const token = playback.oneShotToken;
        const sleepEdge = token === playback.sleepEdgeToken;
        candidate = { id: normal, key: token, sleepEdge, routineAmbient: token === playback.ambientToken,
          ambientVideo: token === playback.ambientVideoToken, complete: () => {
            if (!sleepEdge && !playback.finishOneShot(token)) source.finishOneShot(token);
          } };
      } else if (normal === 'reset_hype' && snapshot.resetUntil > now && !playback.selected) {
        const reset = snapshot.resetUntil;
        candidate = { id: normal, key: 'reset:' + reset, complete: () => { finishedReset = reset; } };
      } else if (now < compactionUntil && !playback.selected && normal !== 'sleeping') {
        const celebration = compaction;
        candidate = { id: 'magic', key: celebration, complete: () => {
          if (compaction === celebration) compactionUntil = 0;
        } };
      }
    }
    const previousClip = clips.active;
    const clip = clips.resolve(candidate, now, {
      interrupt: candidate?.id === 'error' && previousClip?.key !== candidate.key ||
        drag?.character && drag.moving ||
        candidate?.interactive && previousClip?.key !== candidate.key ||
        previousClip?.routineAmbient && (settings.lockAction || normal === 'reset_hype') ||
        previousClip?.sleepEdge && (snapshot.hasActiveWork || snapshot.recovering || playback.selected || settings.lockAction ||
          snapshot.hookOneShotToken || normal === 'reset_hype')
    });
    if (clip && clip !== previousClip) source.coverPose();
    const toyState = toyEligible && !clip ? 'idle' : 'busy';
    const id = dragAction(drag, clip?.id ?? (candidate?.id === normal ? 'idle' : normal));
    const normalAction = actions.get(id) ?? actions.get(source.idleAction) ?? assets.actions[0];
    const action = clip?.ambientVideo && normalAction.playbackRate !== undefined
      ? (clip.playbackAction ??= { ...normalAction, playbackRate: 1 }) : normalAction;
    const rows = formatQuotaReport(snapshot.quota);
    const rowsKey = JSON.stringify(rows);
    if (rowsKey !== quotaRowsKey) {
      quotaRowsKey = rowsKey;
      quotaRows = rows;
    }
    const next = { action, characterId: assets.characterId, activeSkinId: assets.activeSkinId, availableSkins: assets.availableSkins,
      characterEvidence, characterMode: presentation.characterMode, roleDuetMedia: duetMedia, combinedDuets,
      duetChildConversation: snapshot.duetChildConversation, parallelDuet: snapshot.parallelDuet,
      exhaustedDuetFamilies: snapshot.exhaustedDuetFamilies,
      duetInferredConversation: snapshot.duetInferredConversation, duetInferredWork: snapshot.duetInferredWork,
      fallbackFrame: assets.fallbackFrame, side: layoutSide, conversationId: visibleConversation, showBubble: settings.showBubble,
      showPet, showQuotaRing, language, sfxEnabled, ignoreReducedMotion, patCount, sleepyTapCount, compaction,
      quotaRingDisplay: presentation.quotaRingDisplay, contextRingDisplay: presentation.contextRingDisplay,
      playbackToken: clip?.token, immediateAction: clip?.interactive === true, actionSelectionRevision,
      quotaFraction: snapshot.primaryPool?.fraction,
      quotaResetTime: snapshot.primaryPool?.resetTime,
      quotaSelection,
      quotaLabel: snapshot.primaryPool?.name ?? quotaEntries.find(entry => entry.id === quotaSelection)?.name, quotaRows,
      weeklyQuotaSegmentMode: presentation.weeklyQuotaSegmentMode,
      weeklyQuotaDays: presentation.weeklyQuotaDays,
      weeklyQuotaSegments: presentation.weeklyQuotaSegments,
      showContext, contextRingMode, context: showContext ? snapshot.context : null,
      toy: showPet && !drag?.character && (toyEligible || playingToy && !error) ? toy.kind : null,
      toyBurst: toy.burst };
    if (!current || Object.keys(next).some(key => current[key] !== next[key])) {
      current = next;
      for (const overlay of overlays.values()) {
        if (!overlay.loading && isWindowVisible(overlay.window) && !overlay.page.isCrashed()) {
          overlay.page.send('pet:update', stateFor(overlay.kind));
        }
      }
    }
    const completion = completionCue(snapshot.state, snapshot.state === 'reset_hype'
      ? snapshot.resetUntil : snapshot.eventId, !!snapshot.hookOneShotToken);
    if (lastCompletion !== undefined && completion && completion !== lastCompletion) playSound('done');
    lastCompletion = completion;
    if (window.isVisible()) {
      const feeding = id === 'eat_tokens' && next.playbackToken !== undefined;
      const announcement = conversationBubbles(visibleConversation).nextEvent({
        ...snapshot, routine, work: work || snapshot.hasActiveWork, autoMode: !settings.lockAction,
        quotaLabel: next.quotaLabel && quotaName(language, next.quotaLabel),
        availableActionIds: actionIds,
        quotaAlert: formatQuotaAlert(language, snapshot.quotaAlert),
        idleEligible: !drag?.character && !toy.kind && !playback.selected && !clip && !isPetting(normal)
      }, now, settings.quietBubbles, {
        enabled: next.showPet && next.showBubble,
        ready: !feeding && !poke?.token && !interactive && now >= quoteReadyAt
      });
      if (announcement) {
        const eventAction = actions.get(announcement.id);
        const text = announcement.text ?? source.pickQuote(announcement.id, announcement.ambient, language);
        if (text) sendQuote({ text: announcement.prefix ? announcement.prefix + ' · ' + text : text,
          style: eventAction?.bubbleStyle });
      }
    }
    if (tray && x11) {
      const key = JSON.stringify([settings, presentation, assets.characterId, quotaSelection, playback.selected, toy.kind, overlayHidden]);
      if (key !== trayMenuKey) {
        tray.setContextMenu(buildMenu());
        trayMenuKey = key;
      }
    }
    syncInputTimer();
    return { ...snapshot, work, toyState };
  }

  function sendQuote(quote) {
    if (page.isCrashed() || !presentation.showPet || !quote.text) return;
    const now = Date.now();
    if (!quote.interactive && (!presentation.showBubble || now < quoteReadyAt)) return;
    quoteReadyAt = now + minDisplayMs;
    currentQuote = { ...quote, id: ++quoteId, expiresAt: now + bubbleDurationMs };
    page.send('pet:quote', currentQuote);
  }

  function selectToy(kind) {
    if (kind && !presentation.showPet) return;
    toy.select(kind);
    if (kind && clips.active?.routineAmbient) clips.cancel(Date.now());
    playback.interrupt();
    source.interact();
    update();
  }

  function selectAction(id) {
    if (actions.get(id)?.oneShot !== true && (id === null || settings.lockAction)) {
      if (!setUnifiedConfig({ autoMode: id === null, pinned: id })) return;
    }
    clips.cancel(Date.now());
    actionSelectionRevision++;
    petPokes.reset();
    playback.select(id, { oneShot: actions.get(id)?.oneShot });
    source.interact();
    update({ forceConfig: true });
    const sound = soundForAction(id);
    if (sound) playSound(sound);
  }

  function playSound(scene) {
    if (!presentation.sfxEnabled) return;
    const visible = [...overlays.values()].find(({ window, page }) => isWindowVisible(window) && !page.isCrashed());
    visible?.page.send('pet:chime', scene);
  }

  function changePresentation(key, value) {
    try {
      if (!setUnifiedConfig({ [key]: value })) return;
      const config = readUnifiedConfig();
      if (!desktopMask(config)) writeJson(desktopQuitPath, instance);
      update({ forceConfig: true });
      if (key === 'sfxEnabled' && value) playSound('pet');
    } catch (error) { log('Could not save shared preferences', error); }
  }

  function toggleVisibility() {
    overlayHidden = !overlayHidden;
    if (overlayHidden) {
      syncVisibility();
      update();
    } else {
      if (!drag) place();
      update();
      syncVisibility();
    }
  }

  function resetPositions() {
    if (drag || !resetDesktopPositions()) return;
    placementPending = true;
    update({ forceConfig: true });
  }

  const hideSettings = {
    character: ['Hide Gemini-chan', 'showPet'], quota: ['Hide Quota Ring', 'showQuotaRing'],
    context: ['Hide Context Ring', 'showContextRing']
  };
  function hideElement(kind) {
    changePresentation(hideSettings[kind][1], false);
  }

  function buildMenu(kind) {
    const prefs = readUnifiedConfig();
    const selected = actions.get(playback.selected)?.mediaId ?? playback.selected;
    const { language } = prefs;
    const label = key => t(language, key);
    const skinKey = getCharacter(assets.characterId).skinKey;
    const selectedSkin = prefs[skinKey] === 'auto' || assets.availableSkins.some(skin => skin.id === prefs[skinKey])
      ? prefs[skinKey] : 'default';
    const shared = (key, setting) => ({
      label: label(key), type: 'checkbox', checked: prefs[setting],
      click: item => changePresentation(setting, item.checked)
    });
    return Menu.buildFromTemplate([
      ...(kind ? [{ label: label(kind === 'character' && assets.characterId === 'claude' ? 'Hide Claude-chan' : hideSettings[kind][0]), click: () => hideElement(kind) }, { type: 'separator' }] : []),
      { label: label('Character'),
        submenu: [[label('Automatic'), 'auto'],
          ['Gemini-chan', 'gemini'], ['Claude-chan', 'claude']].map(([name, id]) => ({
          label: name, type: 'radio', checked: prefs.characterMode === id,
          click: () => changePresentation('characterMode', id)
        })) },
      { label: label(source.followLabel), type: 'checkbox', checked: selected === null,
        click: () => selectAction(null) },
      { label: label('Lock Selected Action'), type: 'checkbox', checked: settings.lockAction,
        click: item => {
          const selectedAction = actions.get(playback.selected);
          const pinned = item.checked ? selectedAction && !selectedAction.oneShot ? playback.selected : source.idleAction : null;
          if (setUnifiedConfig({ autoMode: !item.checked, pinned })) update({ forceConfig: true });
        } },
      { label: character.name, enabled: false },
      ...groups.map(([key, group]) => ({
        label: label(key),
        submenu: assets.actions.filter(action => action.group === group && action.id === action.mediaId).map(action => ({
          label: actionLabel(language, action), type: 'checkbox', checked: selected === action.id,
          click: () => selectAction(action.id)
        }))
      })).filter(entry => entry.submenu.length),
      { type: 'separator' },
      { label: label('Feed Tokens'), enabled: prefs.showPet, click: () => {
        if (update({ interactive: true })?.state === 'error') return;
        selectAction('eat_tokens');
        if (current?.action.id === 'eat_tokens' && settings.showBubble) {
          sendQuote({ text: source.pickQuote('eat_tokens', false, language), style: 'love', interactive: true });
        }
      } },
      { label: label('Outfit'), submenu: [
        { id: 'auto', name: label('Auto · Follow Routine') },
        ...assets.availableSkins.map(skin => skin.id === 'default' ? { ...skin, name: label('Default') } : skin)
      ].map(({ id, name, names }) => ({
        label: names?.[language] ?? name, type: 'radio', checked: selectedSkin === id,
        click: () => changePresentation(skinKey, id)
      })) },
      shared('Show Pet', 'showPet'),
      ...[['Show Quota Ring', 'quotaRingDisplay', 'showQuotaRing'],
        ['Show Context Ring', 'contextRingDisplay', 'showContextRing']].map(([key, setting, enabled]) => ({
        label: label(key), submenu: [['Always Show', 'always'], ['Click to Show', 'click'], ['Hide', 'hidden']].map(([text, mode]) => ({
          label: label(text), type: 'radio', checked: (prefs[enabled] ? prefs[setting] : 'hidden') === mode,
          click: () => changePresentation(setting, mode)
        }))
      })),
      shared(mac ? 'Show Dock Icon' : 'Show Taskbar Icon', 'showDockIcon'),
      shared('Auto-Start with Antigravity', 'autoStartDesktop'),
      { label: label('Quota Ring'), submenu: quotaEntries.map(({ id, name }) => ({
        label: quotaName(language, name), type: 'radio', checked: prefs.quotaSelection === id,
        click: () => changePresentation('quotaSelection', id)
      })) },
      { label: label('Context Ring Readout'), submenu: [['Percentage', 'percent'], ['Tokens', 'tokens']].map(([key, mode]) => ({
        label: label(key), type: 'radio', checked: prefs.contextRingMode === mode,
        click: () => changePresentation('contextRingMode', mode)
      })) },
      shared('Always on Top', 'alwaysOnTop'),
      shared('Quiet Bubbles', 'quietBubbles'),
      { label: label('Play Toy'), enabled: prefs.showPet, submenu: [
        { label: label('Feather Wand'), type: 'radio', checked: toy.kind === 'feather', click: () => selectToy('feather') },
        { label: label('Yarn Ball'), type: 'radio', checked: toy.kind === 'yarn', click: () => selectToy('yarn') },
        { type: 'separator' },
        { label: label('Put Away'), enabled: Boolean(toy.kind), click: () => selectToy(null) }
      ] },
      shared('Automatic Bubbles', 'showBubble'),
      shared('Sound Effects', 'sfxEnabled'),
      shared('Ignore Reduced Motion', 'ignoreReducedMotion'),
      { label: label('Language'), submenu: Object.entries(languages).map(([id, name]) => ({
        label: name, type: 'radio', checked: id === language, click: () => changePresentation('language', id)
      })) },
      { label: label('Layout Side'), submenu: sides.map(([key, side]) => ({
        label: label(key), type: 'radio', checked: prefs.side === side,
        click: () => changePresentation('side', side)
      })) },
      { label: label('Size'), submenu: desktopScales.map((scale, index) => ({
        label: label(sizeLabels[index]), type: 'radio', checked: prefs.scale === scale,
        click: () => changePresentation('scale', scale)
      })) },
      { label: label('Reset Desktop Positions'), click: resetPositions },
      { label: label(overlayHidden ? 'Show Desktop Window' : 'Hide Desktop Window'),
        accelerator: visibilityShortcut, click: toggleVisibility },
      { type: 'separator' },
      { label: label('Close All Desktop Windows'), click: quitByUser }
    ]);
  }

  function resolveDragSample(point) {
    if (validScreenPoint(point)) {
      return { cursor: point, dx: point.x - drag.cursor.x, dy: point.y - drag.cursor.y, hostSample: false };
    }
    if (point === undefined && x11) {
      const live = screen.getCursorScreenPoint();
      if (!validScreenPoint(live)) return null;
      return { cursor: live, dx: live.x - drag.hostCursor.x, dy: live.y - drag.hostCursor.y, hostSample: true };
    }
    return null;
  }

  function applyDragMove(overlay, point) {
    if (drag?.overlay !== overlay) return;
    const sample = resolveDragSample(point);
    if (!sample) return;
    const { cursor, dx, dy, hostSample } = sample;
    const started = !drag.moving && (hostSample || Math.hypot(dx, dy) >= 5);
    if (started) inputShape?.setPaused?.(true);
    drag.moving ||= started;
    if (!drag.moving) return;
    lastDragMoveAt = Date.now();
    const target = { x: Math.round(drag.position.x + dx), y: Math.round(drag.position.y + dy) };
    const display = screen.getDisplayNearestPoint({ x: Math.round(cursor.x), y: Math.round(cursor.y) });
    if (drag.character) {
      const changedSide = place(target, display, true);
      if (started || changedSide) update({ interactive: true });
    } else placeRing(overlay.kind, target, display);
  }

  function moveDrag(overlay, point) {
    if (drag?.overlay !== overlay) return;
    if (!x11) {
      applyDragMove(overlay, point);
      return;
    }
    if (point !== undefined && !validScreenPoint(point)) return;
    const elapsed = Date.now() - lastDragMoveAt;
    if (!drag.moving || elapsed >= dragFrameMs) {
      clearTimeout(dragMoveTimer);
      dragMoveTimer = undefined;
      drag.hasPendingPoint = false;
      drag.pendingPoint = undefined;
      applyDragMove(overlay, point);
      return;
    }
    drag.pendingPoint = point;
    drag.hasPendingPoint = true;
    if (!dragMoveTimer) {
      dragMoveTimer = setTimeout(() => {
        dragMoveTimer = undefined;
        if (!drag || drag.overlay !== overlay || !drag.hasPendingPoint) return;
        const nextPoint = drag.pendingPoint;
        drag.hasPendingPoint = false;
        drag.pendingPoint = undefined;
        applyDragMove(overlay, nextPoint);
      }, dragFrameMs - elapsed);
    }
  }

  function resumeOverlayCalibrations() {
    if (!x11 || exiting) return;
    for (const overlay of overlays.values()) {
      if (overlay.calibrationPending && !overlay.window.isDestroyed() && overlay.window.isVisible()) {
        scheduleOverlayCalibration(overlay);
      }
    }
  }

  function endDrag({ windowClosed = false } = {}) {
    const finished = drag;
    if (!finished) return false;
    clearTimeout(dragMoveTimer);
    dragMoveTimer = undefined;
    drag = null;
    inputShape?.setPaused?.(false);
    if (windowClosed) {
      resumeOverlayCalibrations();
      return false;
    }
    finished.overlay.input.capture(false);
    finished.overlay.input.poll(screen.getCursorScreenPoint());
    if (finished.moving) {
      if (x11 && finished.character) placementPending = true;
      const { kind, center } = finished.overlay;
      try {
        if (!setUnifiedConfig({ [desktopPositionKeys[kind]]: finished.character ? petAnchor : center })) {
          log('Could not save desktop position', { kind });
        }
      } catch (error) { log('Could not save desktop position', error); }
      if (dragInteracts(finished)) {
        if (finished.before === 'sleeping' && playback.selected === 'sleeping') selectAction(null);
        else source.interact();
      }
    }
    if (finished.moving || placementPending) update({ interactive: finished.character, forceConfig: true });
    resumeOverlayCalibrations();
    return finished.moving;
  }

  function sender(event) {
    return [...overlays.values()].find(overlay => overlay.page === event.sender && !overlay.window.isDestroyed() &&
      event.senderFrame === overlay.page.mainFrame);
  }

  function listen(channel, callback, kind = 'character') {
    ipcMain.on(channel, (event, ...args) => {
      const overlay = sender(event);
      if (overlay && (!kind || kind === overlay.kind)) callback(overlay, ...args);
    });
  }
  function handle(channel, callback) {
    ipcMain.handle(channel, (event, ...args) => {
      const overlay = sender(event);
      if (overlay) return callback(overlay, ...args);
    });
  }

  function hasClickRings(config) {
    return config.showPet && (config.showQuotaRing && config.quotaRingDisplay === 'click' ||
      config.showContextRing && config.contextRingDisplay === 'click');
  }

  function stateFor(kind) {
    return {
      ...current,
      showPet: kind === 'character' && presentation.showPet,
      showQuotaRing: kind === 'quota' && presentation.showQuotaRing,
      showContext: kind === 'context' && presentation.showContextRing,
      showCompactionOnPet: kind === 'character' && !isWindowVisible(overlays.get('context').window),
      hasClickRings: hasClickRings(presentation)
    };
  }

  handle('pet:init', ({ kind, ring }) => {
    update();
    return { ...stateFor(kind), kind, ring, hostDragCursor: x11, name: character.name, sidebarWidth,
      actions: kind === 'character' ? assets.actions : [],
      quote: kind === 'character' && currentQuote?.expiresAt > Date.now() ? currentQuote : undefined };
  });
  listen('pet:ready', overlay => overlay.completeLoad?.(), null);
  listen('pet:headpat', () => {
    const snapshot = update({ interactive: true });
    if (!snapshot || !presentation.showPet) return;
    if (hasClickRings(presentation)) {
      ringsRevealed = !ringsRevealed;
      syncVisibility();
    }
    if (current?.action.id === 'sleeping' && !sleepTaps.tap(Date.now())) {
      sleepyTapCount++;
      update({ interactive: true });
      sendQuote({ text: source.pickQuote('sleeping', false, presentation.language), style: 'thought', interactive: true, dream: true });
      return;
    }
    source.interact();
    const language = presentation.language;
    const reaction = petPokes.react(snapshot.work, Date.now(), language, actionIds);
    if (!reaction) return;
    if (!isPetting(reaction.id)) {
      const text = reaction.reason ? (character.quoteBooks[language] ?? character.quoteBooks.en).pout?.[reaction.reason]
        : character.characterId === 'claude' ? source.pickQuote(snapshot.work, false, language) : reaction.text;
      update({ interactive: true });
      if (text) sendQuote({ text, style: 'burst', interactive: true });
      playSound('poke');
      return;
    }
    playback.headpat();
    patCount++;
    update({ interactive: true });
    sendQuote({ text: source.pickQuote(reaction.id, false, language),
      style: 'love', interactive: true });
    playSound('pet');
  });
  listen('pet:one-shot-ended', (_overlay, token) => {
    if (clips.finish(token, Date.now())) update();
  });
  listen('pet:toy-near', (_overlay, manual) => {
    const snapshot = update({ interactive: true });
    if (!snapshot || !window.isVisible() || drag?.character || !presentation.showPet) return;
    const reaction = toy.approach(snapshot.toyState, Date.now(), manual === true, presentation.language);
    if (!reaction) return;
    update({ interactive: true });
    if (toy.kind === 'feather') playSound('bell');
    if (reaction.text) {
      sendQuote({ text: reaction.text, style: 'love', interactive: manual === true });
      if (toy.kind === 'yarn') playSound('pet');
    }
  });
  listen('pet:toy-away', () => selectToy(null));
  listen('pet:report-quota', () => {
    if (!presentation.showQuotaRing) return;
    try { source.refreshQuotas(); }
    catch (error) { log('Could not request quota refresh', error); }
    void quotaPoller.refresh({ force: true });
  }, 'quota');
  let lastReport;
  listen('pet:report-open', overlay => {
    if (overlay.kind === 'character' || !overlay.window.isVisible()) return;
    if (lastReport && lastReport !== overlay && !lastReport.page.isCrashed()) {
      lastReport.page.send('pet:dismiss-report');
    }
    lastReport = overlay;
  }, null);
  let contextMenu;
  listen('pet:menu', ({ window, kind }) => {
    if (window.isDestroyed() || contextMenu) return;
    contextMenu = buildMenu(kind);
    try {
      popupOverlayMenu(contextMenu, window, () => { contextMenu = undefined; }, process.platform, {
        tray, position: screen.getCursorScreenPoint(), showTaskbarIcon: () => !win && presentation.showDockIcon
      });
    }
    catch (error) { log('Could not open desktop menu', error); }
  }, null);
  listen('pet:hit-regions', ({ input }, regions) => {
    if (!Array.isArray(regions) || regions.length > 24 || !regions.every(rect =>
      rect && [rect.x, rect.y, rect.width, rect.height].every(value => Number.isFinite(value) && Math.abs(value) <= 2048) &&
      rect.width > 0 && rect.height > 0 &&
      (rect.circle === undefined || rect.circle === true) &&
      (rect.cornerRadius === undefined || (Number.isFinite(rect.cornerRadius) && rect.cornerRadius >= 0)))) return;
    input.setRegions(regions);
    input.poll(screen.getCursorScreenPoint());
  }, null);
  listen('pet:drag-start', (overlay, cursor) => {
    if (drag || !overlay.window.isVisible() || !validScreenPoint(cursor)) return;
    const character = overlay.kind === 'character';
    const hostStart = x11 ? screen.getCursorScreenPoint() : null;
    drag = {
      overlay, cursor,
      hostCursor: validScreenPoint(hostStart) ? hostStart : cursor,
      position: character ? petAnchor : overlay.center,
      moving: false, character, before: current?.action.id
    };
    overlay.input.capture(true);
    overlay.input.poll(drag.cursor);
  }, null);
  listen('pet:drag-move', moveDrag, null);
  listen('pet:drag-cancel', overlay => { if (drag?.overlay === overlay) endDrag(); }, null);
  handle('pet:drag-end', (overlay, point) => {
    if (drag?.overlay !== overlay) return false;
    clearTimeout(dragMoveTimer);
    dragMoveTimer = undefined;
    drag.hasPendingPoint = false;
    drag.pendingPoint = undefined;
    applyDragMove(overlay, point);
    return endDrag();
  });

  const restore = () => {
    if (overlayHidden) toggleVisibility();
    else syncVisibility();
  };
  app.on('activate', restore);
  app.on('second-instance', restore);
  const stopWatchdog = watchDesktopParent(process.env.GEMINI_CHAN_HOST_PID, () => app.quit(), { hostPath: desktopHostPath });
  app.on('before-quit', () => {
    exiting = true;
    globalShortcut.unregisterAll();
    clearInterval(updateTimer);
    clearInterval(inputTimer);
    clearTimeout(dockHideTimer);
    taskbarHost?.destroy();
    taskbarHost = undefined;
    clearTimeout(dragMoveTimer);
    for (const overlay of overlays.values()) clearOverlayCalibration(overlay);
    clearInterval(heartbeatTimer);
    clearInterval(quitTimer);
    stopWatchdog?.();
    inputShape?.close();
  });
  for (const event of ['display-added', 'display-removed', 'display-metrics-changed']) {
    screen.on(event, () => {
      for (const overlay of overlays.values()) {
        clearOverlayCalibration(overlay);
        overlay.requestedBounds = undefined;
      }
      if (!windowsReady || exiting) return;
      if (drag) placementPending = true;
      else place();
    });
  }
  const image = nativeImage.createFromPath(character.logoPath);
  const traySize = mac ? 18 : 22;
  const trayIcon = image.resize({ width: traySize, height: traySize });
  if (mac) {
    trayIcon.addRepresentation({
      scaleFactor: 2, buffer: image.resize({ width: traySize * 2, height: traySize * 2 }).toPNG()
    });
  }
  tray = new Tray(trayIcon);
  tray.setToolTip(character.name);
  if (x11) {
    tray.on('click', () => {
      const anchor = [...overlays.values()].find(({ window }) => isWindowVisible(window))?.window;
      buildMenu().popup(anchor ? { window: anchor } : {});
    });
  } else {
    const popup = () => {
      const menu = buildMenu();
      if (process.platform === 'win32') tray.popUpContextMenu(menu, screen.getCursorScreenPoint());
      else tray.popUpContextMenu(menu);
    };
    tray.on('click', popup);
    tray.on('right-click', popup);
  }

  place();
  syncFocusMode();
  app.once('before-quit', () => stopFocus?.());
  windowsReady = true;
  log('Desktop pet started', { platform: process.platform, scale: windowScale, position });
  void syncDockVisibility(presentation.showDockIcon);
  syncVisibility();
  configMonitor = watchUnifiedConfig(() => update());
  update();
  // Only background reconciliation is throttled. Config and toy watchers
  // still call update directly, even while the overlays are hidden.
  updateTimer = setInterval(() => {
    if (!overlayHidden || Date.now() - lastUpdate >= 2000) update();
  }, 300);
  const toyWatcher = watchFile(desktopToyPath, { interval: 100, persistent: false }, () => update());
  quotaPoller.start();
  app.once('before-quit', () => {
    configMonitor.close();
    toyWatcher.stop();
    quotaPoller.stop();
  });

  try {
    if (!globalShortcut.register(visibilityShortcut, toggleVisibility)) {
      console.warn('Desktop pet shortcut unavailable:', visibilityShortcut);
      log('Desktop pet shortcut unavailable', visibilityShortcut);
    }
  } catch (error) {
    console.warn('Could not register desktop pet shortcut:', error);
    log('Could not register desktop pet shortcut', error);
  }

  for (const overlay of overlays.values()) void loadWindow(overlay);
}
