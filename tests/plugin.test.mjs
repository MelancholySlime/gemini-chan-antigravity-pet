import assert from 'node:assert/strict';
import { spawn, spawnSync } from 'node:child_process';
import { EventEmitter } from 'node:events';
import { chmodSync, copyFileSync, cpSync, existsSync, linkSync, mkdirSync, mkdtempSync, readdirSync, readFileSync, realpathSync, rmSync, statSync, symlinkSync, utimesSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { basename, dirname, join } from 'node:path';
import { test } from 'node:test';
import { fileURLToPath } from 'node:url';
import { compareVersions, createUpdateChecker, updateCacheMs } from '../sidecars/gemini_chan/update-checker.mjs';
import { runInNewContext } from 'node:vm';
import { createLruCache } from '../scripts/lru-cache.mjs';
import { createLoopBoundary } from '../scripts/loop-boundary.mjs';
import { resolveCharacterAssets } from '../scripts/asset-resolver.mjs';
import { contextReadouts, contextTokenCount, renderContextBreakdown } from '../scripts/context-display.mjs';
import { createPoseScheduler, leasedWork, minPoseDwellMs, workLeaseMs, workPoseMs, workToIdleHoldMs } from '../scripts/pose-scheduler.mjs';
import { createCycleApiValueReader, matchesPoolFamily, poolCycleWindow } from '../scripts/api-value.mjs';
import { createCompactionTracker, createContextEngine, findAppDataDirs, modelSlug } from '../scripts/context-engine.mjs';
import { createContextReader, parseContext } from '../sidecars/gemini_chan/context.mjs';
import { createConversationBubbles, createEventBubbles, createSleepTaps, createToyPlay, createPetPokes, toyCooldownMs } from '../sidecars/gemini_chan/interactions.mjs';
import { clipTimeoutMs, createClipPlayback, createHookOneShots, createIdleCycle, oneShotMs } from '../sidecars/gemini_chan/idle.mjs';
import { resolveVideo } from '../sidecars/gemini_chan/video-assets.mjs';
import { clearDesktopRecord, createDesktopController, currentDesktopHost, electronArgs, electronExecutable, launchDesktopDetached, liveDesktopInstance, watchDesktopParent } from '../scripts/desktop-pet.mjs';
import { discoverT3CodeConfigDirs, installPlugin, parseInstallArgs, registerPluginInConfig } from '../scripts/install.mjs';
import { parseDesktopCliArgs, runDesktopCli } from '../scripts/start-desktop.mjs';
import { desktopMask, desktopPositionKeys, desktopScales, displayKeys, readActiveConversation, readHookState, readJson, readParallelDuet, readPresentation, readUnifiedConfig,
  reportVisibleConversation, resetDesktopPositions, resolveRuntimeDirectory, setPresentation, setUnifiedConfig, toggleDesktopMask, watchUnifiedConfig, weeklyQuotaDefaults, withFileLock, writeJson } from '../scripts/runtime-paths.mjs';
import { actionLabel, contextTooltip, languages, normalizeLanguage, t as translate } from '../sidecars/gemini_chan/i18n.mjs';
import { completionCue, createSoundPlayer, soundForAction } from '../sidecars/gemini_chan/sfx.mjs';
import { createQuotePicker, mergeLocalizedQuotes, mergeQuotes } from '../sidecars/gemini_chan/quotes.mjs';
import { boundQuotaTier, emptyQuota, exhaustedQuotaFamilies, freshQuota, lowQuotaThreshold, parseQuota, quotaPool, quotaSignals, quotaSnapshotMaxAgeMs } from '../sidecars/gemini_chan/quota.mjs';
import { fetchAgyQuota, resolveAgyExecutable } from '../sidecars/gemini_chan/quota-client.mjs';
import { formatCountdown, formatPercent, normalizeWeeklyQuotaDays, normalizeWeeklyQuotaSegments, quotaMeterCopy, renderQuotaMeter, weeklyQuotaMeter } from '../sidecars/gemini_chan/quota-format.mjs';
import { characterPack, createAntigravityAdapter } from '../desktop/adapters/antigravity.mjs';
import { resolveHookAppDataDir } from '../scripts/context-engine.mjs';
import { createDesktopQuotaPoller, hasActiveSidecarQuota, preferredActiveUsageHome } from '../desktop/quota-fallback.mjs';
import { actionPlaybackRate, createActionPlayback, createTokenReward, createVideoSlots, dragAction, dragInteracts } from '../desktop/action-playback.mjs';
import { createToyRenderer, createWandPhysics, featherGesture } from '../desktop/toy-renderer.mjs';
import { loadCharacter } from '../desktop/character-loader.mjs';
import { hitsInteractiveRegion, measureVisibleHitRegions, usesWindowShape, windowHitShape } from '../desktop/hit-test.mjs';
import { connectX11InputShape, encodeQueryExtension, encodeResetInputShape, encodeSetupRequest, encodeShapeInputRectangles, parseX11Display, parseXauthority, selectXauthority } from '../desktop/x11-input-shape.mjs';
import { bindRingPopover, contextRingReadout } from '../desktop/ring-popover.mjs';
import { characterHitRegions, desktopWindowSize, dockedRingPoint, petNearHorizontalEdge, placeDesktopWindow,
  placeRingWindow, positionForSideChange, ringRadius, ringReportPlacement, sidebarWidth, visibleDesktopElements } from '../desktop/layout.mjs';
import { createOverlayInput, popupOverlayMenu } from '../desktop/overlay-input.mjs';
import { createTaskbarHost } from '../desktop/taskbar-host.mjs';
import { createLogger } from '../desktop/logger.mjs';
import { formatQuotaAlert, formatQuotaReport, trackQuotaStep } from '../desktop/quota.mjs';
import { hasBubbleRoom, bubbleRemaining, createQuoteThrottle, minDisplayMs } from '../desktop/quote-throttle.mjs';

const root = fileURLToPath(new URL('../', import.meta.url));
const read = file => JSON.parse(readFileSync(join(root, file), 'utf8'));

test('plugin metadata and sidecar entry point match the native schemas', () => {
  const plugin = read('plugin.json');
  assert.equal(plugin.$schema, 'https://antigravity.google/schemas/v1/plugin.json');
  assert.equal(plugin.name, 'gemini-chan');
  assert.equal(plugin.displayName, 'Gemini-chan');
  assert.equal(plugin.version, '2.0.0');
  assert.match(plugin.description, /English \/ 简体中文 \/ 繁體中文 \/ 日本語/);
  assert.equal(read('package.json').version, plugin.version);
  assert.equal(read('desktop/package.json').version, plugin.version);
  const desktopLock = read('desktop/package-lock.json');
  assert.equal(desktopLock.version, plugin.version);
  assert.equal(desktopLock.packages[''].version, plugin.version);
  assert.equal(plugin.logo, 'assets/logo.png');
  assert.deepEqual(plugin.author, { name: 'OrangeOrcaDraws', url: 'https://x.com/OrangeOrcaDraws' });
  assert.match(plugin.repository, /^https:\/\/github.com\//);
  assert.equal(plugin.suggestedPrompts.length, 3);
  assert.ok(plugin.suggestedPrompts.every(prompt => typeof prompt === 'string' && prompt.trim()));

  const sidecar = read('sidecars/gemini_chan/sidecar.json');
  assert.equal(sidecar.command, 'node');
  assert.match(sidecar.description, /English \/ 简体中文 \/ 繁體中文 \/ 日本語/);
  assert.deepEqual(sidecar.args, ['--disable-warning=ExperimentalWarning', 'main.mjs']);
  assert.equal(sidecar.has_web_ui, true);
  assert.equal(sidecar.agent_permissions.allows_user_interactions, false);
  assert.deepEqual(sidecar.ui_config.views, [
    { path: '/', entrypoint: 'SIDECAR_UI_ENTRYPOINT_AUX_PANE', title: 'Gemini-chan' }
  ]);
});

test('desktop compensates the character anchor in both directions at each window scale', () => {
  const left = { x: -320, y: 75 };
  for (const scale of [...desktopScales, 0.65]) {
    const right = positionForSideChange(left, 'right', scale);
    assert.equal(right.x, left.x + Math.round(250 * scale));
    assert.equal(right.y, left.y);
    assert.ok(Math.abs(right.x - (left.x + sidebarWidth * scale)) <= 0.5);
    assert.deepEqual(positionForSideChange(right, 'left', scale), left);
  }
});

test('all five desktop sizes appear in the drawer and size the window and its zoom together', () => {
  assert.deepEqual(desktopScales, [0.6, 0.8, 1, 1.2, 1.4]);
  const html = readFileSync(join(root, 'sidecars/gemini_chan/index.html'), 'utf8');
  const picker = html.match(/<select id="pref-scale">([\s\S]*?)<\/select>/)[1];
  const options = [...picker.matchAll(/<option value="([\d.]+)" data-text="([^"]+)"/g)];
  assert.deepEqual(options.map(option => Number(option[1])), desktopScales);
  const main = readFileSync(join(root, 'desktop/main.mjs'), 'utf8');
  assert.match(main, /submenu: desktopScales\.map/);
  for (const [index, [, scale, label]] of options.entries()) {
    assert.ok(main.includes("'" + label + "'"));
    for (const language of ['zh', 'zh-TW', 'ja']) assert.notEqual(translate(language, label), label);
    assert.deepEqual(desktopWindowSize(Number(scale), { width: 1024, height: 768 }), {
      scale: Number(scale), width: 384 + index * 128, height: 192 + index * 64
    });
  }
  assert.deepEqual(desktopWindowSize(1.4, { width: 756, height: 400 }), {
    scale: 756 / 640, width: 756, height: 378
  });
});

function runSidecarTest(t, script, { scopedHost = false, controlledClock = false, simulateWindows = false, beforeImport = '', allowAutoStart = false, copyPlugin = false } = {}) {
  const runtime = mkdtempSync(join(tmpdir(), 'gemini-side-'));
  t.after(() => rmSync(runtime, { recursive: true }));
  let pluginDir = root;
  if (process.platform === 'win32' || simulateWindows || copyPlugin) {
    // Startup can rewrite hooks.json on Windows. Run it against a fixture.
    pluginDir = join(runtime, 'plugin');
    mkdirSync(pluginDir);
    for (const entry of ['assets', 'desktop', 'hooks.json', 'plugin.json', 'scripts', 'sidecars']) {
      cpSync(join(root, entry), join(pluginDir, entry), {
        recursive: true, filter: path => basename(path) !== 'node_modules'
      });
    }
  }
  // The Antigravity host provides the SDK. Capture route registrations here
  // so the test invokes the production handlers with a temporary data directory.
  const sdk = `
    export class SidecarApp {
      config = globalThis.sidecarConfig;
      page() {}
      api(path, handler, method = 'POST') { globalThis.routes.set(method + ' ' + path, handler); }
      async run() {}
    }
    export const Response = globalThis.Response;
  `;
  // Keep route tests independent of any real Electron installation.
  const desktopController = `
    export function createDesktopController() {
      let running = false;
      globalThis.desktopOperations = [];
      return {
        status: () => ({ available: true, running }),
        async ensureRunning() {
          globalThis.beforeDesktopStart?.();
          globalThis.desktopOperations.push('start');
          running = true;
          return { running };
        },
        async ensureStopped() { globalThis.desktopOperations.push('stop'); running = false; return { running }; }
      };
    }
  `;
  const quotaClient = `
    export async function fetchAgyQuota() {
      return typeof globalThis.mockQuota === 'function'
        ? await globalThis.mockQuota()
        : (globalThis.mockQuota ?? { available: false, windows: {} });
    }
  `;
  const loader = `
    export function resolve(name, context, next) {
      if (name === '../../scripts/desktop-pet.mjs' && context.parentURL &&
          new URL(context.parentURL).pathname.endsWith('/sidecars/gemini_chan/main.mjs')) {
        return { url: ${JSON.stringify('data:text/javascript,' + encodeURIComponent(desktopController))}, shortCircuit: true };
      }
      if (name === './quota-client.mjs' && context.parentURL &&
          new URL(context.parentURL).pathname.endsWith('/sidecars/gemini_chan/main.mjs')) {
        return { url: ${JSON.stringify('data:text/javascript,' + encodeURIComponent(quotaClient))}, shortCircuit: true };
      }
      if (name !== 'sidecar_sdk') return next(name, context);
      return { url: ${JSON.stringify('data:text/javascript,' + encodeURIComponent(sdk))}, shortCircuit: true };
    }
  `;
  const result = spawnSync(process.execPath, ['--input-type=module', '--eval', `
    import assert from 'node:assert/strict';
    import { register } from 'node:module';
    import https from 'node:https';
    import { EventEmitter } from 'node:events';
    import { Readable } from 'node:stream';
    import { desktopSettingsPath, readJson, readQuotaSelection, setQuotaSelection, writeJson } from './scripts/runtime-paths.mjs';
    register(${JSON.stringify('data:text/javascript,' + encodeURIComponent(loader))});
    globalThis.releaseRequests = [];
    https.get = (url, options, respond) => {
      releaseRequests.push({ url, options });
      const request = new EventEmitter();
      queueMicrotask(() => {
        if (globalThis.mockRelease === undefined) {
          request.emit('error', new Error('Simulated offline GitHub'));
          return;
        }
        const response = Readable.from([JSON.stringify(globalThis.mockRelease)]);
        response.statusCode = globalThis.releaseStatus ?? 200;
        respond(response);
      });
      return request;
    };
    globalThis.routes = new Map();
    globalThis.sidecarConfig = {};
    globalThis.advanceClock = 0;
    if (${controlledClock}) {
      const clock = Date.now;
      Date.now = () => clock() + globalThis.advanceClock;
    }
    if (${simulateWindows}) Object.defineProperty(process, 'platform', { value: 'win32' });
    ${beforeImport}
    await import('./sidecars/gemini_chan/main.mjs');
    ${script}
  `], {
    cwd: pluginDir,
    env: { ...process.env, HOME: runtime, USERPROFILE: runtime,
      GEMINI_CHAN_DATA_DIR: runtime, GEMINI_CHAN_DISABLE_AUTOSTART: allowAutoStart ? '0' : '1',
      ANTIGRAVITY_EXECUTABLE_DATA_DIR: scopedHost ? join(runtime, 'host', 'sidecar_data', 'gemini-chan') : '' },
    encoding: 'utf8',
    timeout: 5000
  });
  assert.equal(result.status, 0, result.stderr || result.error?.message);
}

test('sidecar records its Node path and migrates Windows hooks once', t => {
  runSidecarTest(t, `
    const { readFileSync, statSync, utimesSync } = await import('node:fs');
    const { join } = await import('node:path');
    const nodePath = join(process.env.GEMINI_CHAN_DATA_DIR, 'node-path');
    assert.equal(readFileSync(nodePath, 'utf8'), process.execPath + '\\n');
    const hooks = readFileSync('hooks.json', 'utf8');
    assert.doesNotMatch(hooks, /run-hook\\.sh/);
    assert.equal(hooks.split('node ./scripts/hook-bridge.mjs').length - 1, 6);
    utimesSync('hooks.json', 1, 1);
    const migratedAt = statSync('hooks.json').mtimeMs;
    await import('./sidecars/gemini_chan/main.mjs?restart');
    assert.equal(readFileSync('hooks.json', 'utf8'), hooks);
    assert.equal(statSync('hooks.json').mtimeMs, migratedAt);
  `, { simulateWindows: true });
});

test('sidecar and desktop share layout and quota settings and reject unknown choices', t => {
  runSidecarTest(t, `
    const state = routes.get('GET /api/state');
    const setSide = routes.get('POST /api/desktop-pet/side');
    const desktop = { side: 'left', position: { x: 100, y: 90 }, scale: 1.2, showQuotaRing: false, quotaWindow: '7d' };
    writeJson(desktopSettingsPath, desktop);
    assert.equal(state().desktopSide, 'left');
    assert.equal(state().display.scale, 1.2);
    assert.equal(setSide({ side: 'right' }).desktopSide, 'right');
    assert.deepEqual(readJson(desktopSettingsPath), desktop);
    for (const side of [undefined, null, 'RIGHT', 'center', true]) {
      assert.equal(setSide({ side }).status, 400);
      assert.equal(state().desktopSide, 'right');
    }
    writeJson(desktopSettingsPath, { ...desktop, positionSide: 'left', side: 'invalid' });
    assert.equal(state().desktopSide, 'right');
    const selectQuota = routes.get('POST /api/quota/selection');
    assert.equal(state().quotaSelection, 'gemini:weekly');
    assert.deepEqual(state().quota.groups.map(({ name, rows }) => [name, rows.map(row => row.id)]), [
      ['Gemini Models', ['gemini:weekly', 'gemini:5h']],
      ['Claude and GPT models', ['claude:weekly', 'claude:5h']]
    ]);
    const choices = ['gemini:weekly', 'gemini:5h', 'claude:weekly', 'claude:5h'];
    for (const id of choices) {
      assert.equal(selectQuota({ id }).quotaSelection, id);
      assert.equal(readQuotaSelection(), id);
    }
    for (const id of [undefined, 'weekly', 'other:5h', true]) {
      assert.equal(selectQuota({ id }).status, 400);
      assert.equal(state().quotaSelection, 'claude:5h');
    }
    assert.equal(setQuotaSelection('claude:weekly'), true);
    assert.equal(state().quotaSelection, 'claude:weekly');
    writeJson(desktopSettingsPath, { ...desktop, quotaWindow: '5h', scale: 1 });
    assert.equal(state().quotaSelection, 'claude:weekly');
    const select = routes.get('POST /api/action');
    assert.equal(state().state, 'idle');
    assert.equal(select({ action: 'sleeping' }).settings.autoMode, false);
    assert.equal(state().pinned, 'sleeping');
    assert.equal(select({ action: 'idle' }).state, 'idle');
    assert.equal(state().settings.autoMode, false);
    assert.equal(select({ action: 'auto' }).settings.autoMode, true);
  `);
});

test('sidebar arbitrates query, host config, foreground lease, hook and mtime in order', t => {
  runSidecarTest(t, `
    const { mkdirSync, utimesSync, writeFileSync } = await import('node:fs');
    const { spawnSync } = await import('node:child_process');
    const { dirname, join } = await import('node:path');
    const { createAntigravityAdapter } = await import('./desktop/adapters/antigravity.mjs');
    const runtime = process.env.GEMINI_CHAN_DATA_DIR;
    const activeFile = join(runtime, 'active-conversation.json');
    const appData = join(runtime, 'host');
    // The desktop must discover this path from the lease when it has no SDK env.
    delete process.env.ANTIGRAVITY_EXECUTABLE_DATA_DIR;
    function transcript(id, usedTokens, mtime) {
      const path = join(appData, 'brain', id, '.system_generated', 'logs', 'transcript.jsonl');
      mkdirSync(dirname(path), { recursive: true });
      writeFileSync(path, JSON.stringify({ type: 'PLANNER_RESPONSE', input_tokens: usedTokens }));
      utimesSync(path, mtime, mtime);
    }
    transcript('current-chat', 61500, 100);
    transcript('previous-chat', 186000, 200);
    const state = routes.get('GET /api/state');
    const visible = routes.get('POST /api/conversation/visible');
    const setSide = routes.get('POST /api/desktop-pet/side');
    const start = Date.now();
    let advance = 0;
    const desktop = createAntigravityAdapter({ actions: [], quotes: {} }, { clock: () => Date.now() + advance });
    const usage = () => desktop.snapshot(false).context.usedTokens;
    const report = (conversationId, time, extra = {}) => visible({
      conversationId, activatedAt: start + time, ...extra
    }).context;
    function hook(hookEventName, conversation_id) {
      const result = spawnSync(process.execPath, ['scripts/hook-bridge.mjs'], {
        input: JSON.stringify({ hookEventName, conversation_id }), encoding: 'utf8'
      });
      assert.equal(result.status, 0, result.stderr);
    }

    assert.equal(state().context.usedTokens, 186000);
    assert.equal(usage(), 186000); // A fresh snapshot can locate the host before the first lease.
    assert.equal(readJson(activeFile), null);
    assert.equal(visible({ activatedAt: start }).context.usedTokens, 186000);
    assert.equal(visible({ conversationId: null, activatedAt: start }).context.usedTokens, 186000);
    assert.equal(readJson(activeFile), null);
    assert.equal(report('previous-chat', 100).usedTokens, 186000);
    assert.equal(report('current-chat', 200).usedTokens, 61500);
    const current = readJson(activeFile);
    assert.equal(current.appDataDir, appData);
    assert.equal(usage(), 61500);
    globalThis.sidecarConfig.conversationId = 'previous-chat';
    assert.equal(state().context.usedTokens, 186000);
    assert.equal(state({ conversationId: 'current-chat' }).context.usedTokens, 61500);
    assert.equal(state({ explicitEmpty: 'true' }).context.isEmpty, true);
    delete globalThis.sidecarConfig.conversationId;

    assert.equal(state().context.usedTokens, 61500);
    assert.equal(state({ conversationId: '../previous-chat' }).context.usedTokens, 61500);
    assert.equal(setSide({ side: 'left', conversationId: 'previous-chat' }).context.usedTokens, 186000);
    assert.equal(report('previous-chat', 100).usedTokens, 186000);
    assert.equal(usage(), 61500);
    assert.deepEqual(readJson(activeFile), current);

    const blank = report(null, 400, { explicitEmpty: true });
    assert.deepEqual(blank.details, ['0 / 512k (0.0%)']);
    assert.equal(blank.isEmpty, true);
    assert.equal(usage(), 0);
    assert.equal(state({ conversationId: 'current-chat' }).context.usedTokens, 61500);
    assert.equal(report('current-chat', 200).usedTokens, 61500);
    assert.equal(readJson(activeFile).conversationId, null);

    advance = 5000;
    assert.equal(usage(), 186000);
    advance = 0;
    hook('PreToolUse', 'previous-chat');
    assert.equal(usage(), 0);
    assert.equal(report('unsent-chat', 500).usedTokens, 0);
    assert.equal(report('current-chat', 600, { observedAt: start - 600000 }).usedTokens, 61500);
    assert.equal(usage(), 61500);
    advance = 5000;
    assert.equal(usage(), 186000);
    hook('Stop', 'current-chat');
    assert.equal(readJson(join(runtime, 'state.json')).sessions['current-chat'].contextActivity.conversationId, 'current-chat');
    assert.equal(usage(), 61500);
  `, { scopedHost: true });
});

test('foreground lease uses server time and expires at five seconds even for a blank selection', t => {
  const { runtime } = bridge(t);
  const path = join(runtime, 'active-conversation.json');
  const now = 20_000;
  const hook = { conversationId: 'hook-chat', updatedAt: 100 };
  assert.equal(readActiveConversation(path, null, now), undefined);
  assert.equal(reportVisibleConversation({ conversationId: null, activatedAt: 1000 }, path, now), false);
  assert.equal(readJson(path), null);
  const blank = { conversationId: null, explicitEmpty: true, activatedAt: 1000, observedAt: -10_000 };
  assert.equal(reportVisibleConversation(blank, path, now), true);
  assert.equal(readJson(path).updatedAt, now);
  assert.equal(readActiveConversation(path, hook, now + 4999), null);
  assert.equal(readActiveConversation(path, hook, now + 5000), 'hook-chat');
  assert.equal(readActiveConversation(path, null, now + 5000), undefined);
  // The same client heartbeat can re-establish a lease after waking.
  assert.equal(reportVisibleConversation(blank, path, now + 3600_000), true);
  assert.equal(readJson(path).updatedAt, now + 3600_000);
  const idReport = { conversationId: 'visible-chat', activatedAt: 2000, observedAt: 9_000_000 };
  assert.equal(reportVisibleConversation(idReport, path, now + 3600_001), true);
  assert.equal(readActiveConversation(path, hook, now + 3600_001), 'visible-chat');
  assert.equal(reportVisibleConversation(blank, path, now + 3600_002), false);
  assert.equal(readActiveConversation(path, hook, now + 3605_001), 'hook-chat');
});

test('alternating sidebar heartbeats keep each conversation notice stable until its hold ends', t => {
  runSidecarTest(t, `
    const { updateHookState } = await import('./scripts/runtime-paths.mjs');
    const state = routes.get('GET /api/state');
    const foreground = routes.get('POST /api/conversation/visible');
    const pet = routes.get('POST /api/action');
    const now = Date.now();
    const active = { conversationId: 'active-chat', activatedAt: now };
    const background = { conversationId: 'background-chat' };
    const hook = (id, fields) => updateHookState(id, old => ({ ...old, ...fields,
      conversationId: id, updatedAt: Date.now() }));
    hook(active.conversationId, { state: 'coding', turnId: 'active-turn', eventId: 'start' });
    hook(background.conversationId, { state: 'reading', turnId: 'background-turn', eventId: 'read' });
    const original = foreground(active).notice;
    assert.equal(original.action, 'coding');
    const other = state(background).notice;
    assert.equal(other.action, 'reading');
    assert.deepEqual(foreground(active).notice, original);
    hook(active.conversationId, { state: 'error', eventId: 'error', errorUntil: now + 8000,
      bubbleEvents: [{ id: 'error', eventId: 'error', until: now + 6000 }] });
    for (const offset of [250, 1000, 2000, 3000, 4000]) {
      globalThis.advanceClock = offset;
      assert.deepEqual(state(background).notice, other);
      assert.deepEqual(foreground(active).notice, original);
    }
    globalThis.advanceClock = 5100;
    const error = foreground(active).notice;
    assert.equal(error.action, 'error');
    assert.notEqual(error.id, original.id);
    globalThis.advanceClock = 5350;
    assert.equal(pet({ ...background, action: 'pet' }).notice.interactive, true);
    assert.deepEqual(foreground(active).notice, error);
  `, { controlledClock: true });
});

test('sidecar status selects actions in both modes and restores Auto with its own button', async t => {
  const html = readFileSync(join(root, 'sidecars/gemini_chan/index.html'), 'utf8');
  assert.match(html, /<button id="mode"[^>]+popovertarget="actions"/);
  assert.match(html, /<button id="resume-auto"[^>]+hidden>/);
  assert.match(html, /<script src="\/app\.js"><\/script>/);

  function element() {
    const events = new Map();
    const classes = new Set();
    return {
      dataset: {}, style: {}, children: [], classList: {
        toggle() {}, remove(...names) { names.forEach(name => classes.delete(name)); },
        add(name) { classes.add(name); }, contains(name) { return classes.has(name); }
      },
      addEventListener(name, callback) { events.set(name, callback); },
      removeEventListener(name) { events.delete(name); },
      click() { return events.get('click')?.(); },
      fire(name) { return events.get(name)?.(); },
      focus() {}, matches: () => false, setAttribute() {}, toggleAttribute() {}, removeAttribute() {},
      pause() {}, async play() {},
      append(...children) { this.children.push(...children); },
      replaceChildren(...children) { this.children = children; },
      querySelectorAll: () => [], querySelector: element, cloneNode: element
    };
  }
  const dom = new Map();
  const get = id => {
    if (!dom.has(id)) dom.set(id, element());
    return dom.get(id);
  };
  const catalog = [
    { id: 'coding', label: 'Coding', group: 'work', frames: [], video: '/assets/videos/coding.webm', playbackRate: 1.18 },
    { id: 'sleeping', label: 'Napping', group: 'reaction', frames: [] },
    { id: 'holo_desk', label: 'Holographic Desk', group: 'work', frames: [] }
  ];
  const requests = [];
  const reports = [];
  const toggles = [];
  let width = 300;
  let observation;
  const panel = { offsetParent: {}, getBoundingClientRect: () => ({ width, height: 400 }) };
  const videos = [];
  const document = { ...element(), documentElement: { dataset: {} }, querySelector: () => panel, getElementById: get,
    createElement(tag) {
      const node = element();
      if (tag === 'video') {
        node.paused = true;
        node.duration = 5;
        node.currentTime = 0;
        node.pause = () => { node.paused = true; };
        node.play = async () => { node.paused = false; };
        videos.push(node);
      }
      return node;
    }, hidden: false };
  const visibility = new EventTarget();
  const windowEvents = new EventTarget();
  document.hasFocus = () => true;
  document.addEventListener = visibility.addEventListener.bind(visibility);
  document.removeEventListener = visibility.removeEventListener.bind(visibility);
  const firstId = '11111111-1111-4111-8111-111111111111';
  const backgroundId = '22222222-2222-4222-8222-222222222222';
  const secondId = '33333333-3333-4333-8333-333333333333';
  const urlId = '44444444-4444-4444-8444-444444444444';
  const location = { search: '' };
  const sidecar = {};
  const snapshot = {
    state: 'coding', pinned: 'idle', hook: { relevant: true, tool: 'edit_file' },
    settings: { autoMode: true, showBubble: true }, quota: { available: false, plan: null, groups: [] },
    display: { showPet: true, showContextRing: true }, desktopPet: { active: false }
  };
  let uiTime = 0;
  let flushQuote;
  let quotePicks = 0;
  const mediaMotion = { ...element(), matches: true };
  const fetch = async (path, options) => {
    requests.push(path);
    if (path === '/api/conversation/visible') reports.push(JSON.parse(options.body));
    if (path === '/api/desktop-pet/toggle') {
      toggles.push(JSON.parse(options.body));
      if (snapshot.desktopPet.active && !snapshot.display.showPet) snapshot.display.showPet = true;
      else snapshot.desktopPet.active = !snapshot.desktopPet.active;
    }
    if (path === '/api/actions') return Response.json({ actions: catalog, claudeMenu: { holo_desk: 'coding' }, quoteBooks: { en: {} } });
    if (path.startsWith('/assets/videos/')) return new Response('video');
    if (path === '/assets/states/idle_01.png') return new Response(null, { status: 404 });
    if (path === '/api/action') {
      const { action } = JSON.parse(options.body);
      snapshot.settings.autoMode = action === 'auto';
      snapshot.state = snapshot.settings.autoMode ? 'coding' : action;
      if (!snapshot.settings.autoMode) snapshot.pinned = action;
    }
    return Response.json(snapshot);
  };
  const browserScript = readFileSync(join(root, 'sidecars/gemini_chan/app.js'), 'utf8')
    .replace(/^import .+;$/gm, '');
  runInNewContext(browserScript, {
    hasBubbleRoom,
    createLruCache, createLoopBoundary, bindRoleDuet: () => ({ update() {}, stop() {} }),
    actionLabel, contextTooltip, normalizeLanguage, t: translate, createSoundPlayer,
    createQuotePicker: () => () => 'Picked ' + ++quotePicks,
    contextReadouts, contextTokenCount, renderContextBreakdown, bubbleRemaining, normalizeWeeklyQuotaDays,
    createQuoteThrottle: display => createQuoteThrottle(display, {
      now: () => uiTime,
      schedule(callback) { flushQuote = callback; return callback; },
      cancel() { flushQuote = undefined; }
    }),
    document, window: { fetch, sidecar, addEventListener: windowEvents.addEventListener.bind(windowEvents) }, performance,
    IntersectionObserverEntry: class { get isVisible() { return true; } },
    IntersectionObserver: class {
      constructor(callback, options) {
        assert.equal(options.trackVisibility, true);
        observation = callback;
      }
      observe(target) { assert.equal(target, panel); }
    },
    location, URLSearchParams, URL, Blob,
    matchMedia: () => mediaMotion,
    setTimeout() {}, clearTimeout() {}, setInterval() {}, clearInterval() {}
  });
  const flush = () => new Promise(resolve => setImmediate(resolve));
  await flush();
  const tick = () => visibility.dispatchEvent(new Event('visibilitychange'));
  const show = (isIntersecting, isVisible = isIntersecting) =>
    observation([{ isIntersecting, intersectionRatio: isIntersecting ? 1 : 0, isVisible }]);
  assert.ok(requests.includes('/api/state'));
  assert.equal(reports.length, 0);
  show(true);
  await flush();
  assert.equal(requests.at(-1), '/api/state');
  assert.equal(reports.length, 0);
  sidecar.conversationId = '';
  tick();
  await flush();
  assert.equal(requests.at(-1), '/api/state');
  assert.equal(reports.length, 0);
  sidecar.isNewConversation = true;
  tick();
  await flush();
  assert.equal(reports.at(-1).explicitEmpty, true);
  assert.equal(reports.at(-1).conversationId, null);
  delete sidecar.isNewConversation;
  sidecar.conversationId = firstId;
  location.search = '?conversationId=' + urlId;
  tick();
  await flush();
  assert.equal(reports.at(-1).conversationId, firstId);
  assert.equal('observedAt' in reports.at(-1), false);
  const firstActivation = reports.at(-1).activatedAt;
  tick();
  await flush();
  assert.equal(reports.at(-1).activatedAt, firstActivation);

  width = 0;
  sidecar.conversationId = backgroundId;
  tick();
  await flush();
  assert.equal(requests.at(-1), '/api/state?conversationId=' + backgroundId);
  width = 300;
  panel.offsetParent = null;
  tick();
  await flush();
  assert.equal(requests.at(-1), '/api/state?conversationId=' + backgroundId);
  panel.offsetParent = {};
  show(true, false); // CSS-hidden iframe, document.hidden remains false.
  await flush();
  assert.equal(requests.at(-1), '/api/state?conversationId=' + backgroundId);
  assert.equal(reports.length, 3);

  sidecar.conversationId = '';
  show(true);
  await flush();
  assert.equal(reports.at(-1).conversationId, null); // Ignore a stale URL ID.
  assert.ok(reports.at(-1).activatedAt > firstActivation);
  sidecar.conversationId = secondId;
  tick();
  await flush();
  assert.equal(reports.at(-1).conversationId, secondId);
  delete sidecar.conversationId;
  tick();
  await flush();
  assert.equal(reports.at(-1).conversationId, urlId);
  location.search = '';
  tick();
  await flush();
  assert.equal(requests.at(-1), '/api/state');
  assert.equal(reports.length, 6);
  document.hidden = true;
  tick();
  await flush();
  assert.equal(reports.length, 6);
  assert.equal(get('activity').textContent, 'Auto · Coding · edit_file');
  assert.equal(get('resume-auto').hidden, true);
  assert.equal(get('desktop-status').textContent, 'Desktop Pet');
  assert.equal(get('desktop-pet').title, 'Show the desktop overlay');
  sidecar.conversationId = secondId;
  document.hidden = false;
  document.visibilityState = 'visible';
  tick();
  await flush();
  const visibleReport = reports.at(-1);
  assert.equal(visibleReport.conversationId, secondId);
  windowEvents.dispatchEvent(new Event('focus'));
  await flush();
  const focusReport = reports.at(-1);
  assert.equal(focusReport.conversationId, secondId);
  assert.ok(focusReport.activatedAt > visibleReport.activatedAt);
  get('desktop-pet').click();
  await flush();
  assert.equal(get('desktop-status').textContent, 'Desktop Pet');
  assert.equal(get('desktop-pet').title, 'Hide the desktop overlay temporarily');
  assert.equal(toggles.at(-1).conversationId, secondId);
  assert.ok(toggles.at(-1).activatedAt > focusReport.activatedAt);
  snapshot.display.showPet = false;
  for (const [language, tooltip] of [
    ['en', 'Show the desktop pet'], ['zh', '点击显示桌宠'], ['zh-TW', '點擊顯示桌寵'], ['ja', 'クリックしてデスクトップペットを表示する']
  ]) {
    snapshot.language = language;
    tick();
    await flush();
    assert.equal(get('desktop-pet').title, tooltip);
  }
  snapshot.language = 'en';
  get('desktop-pet').click();
  await flush();
  assert.equal(get('desktop-pet').title, 'Hide the desktop overlay temporarily');
  get('reaction').children[0].click();
  await flush();
  assert.equal(get('activity').textContent, 'Napping');
  assert.equal(get('resume-auto').hidden, false);
  const before = requests.length;
  get('mode').click();
  assert.equal(requests.length, before);
  get('work').children[0].click();
  await flush();
  assert.equal(get('activity').textContent, 'Coding');
  get('resume-auto').click();
  await flush();
  assert.equal(get('activity').textContent, 'Auto · Coding · edit_file');
  assert.equal(get('resume-auto').hidden, true);
  assert.equal(requests.filter(path => path === '/assets/videos/coding.webm').length, 1);
  assert.ok(videos.length > 1 && videos.every(video => video.playbackRate === 1.18 && video.loop));
  snapshot.characterId = 'claude';
  tick();
  await flush();
  assert.equal(get('action-character').textContent, 'Claude-chan');
  assert.equal(get('work').children[1].hidden, true);
  assert.equal(get('work').children[0].hidden, false);
  snapshot.characterId = 'gemini';
  tick();
  await flush();
  assert.equal(get('work').children[1].hidden, false);
  assert.equal(get('action-character').textContent, 'Gemini-chan');
  snapshot.notice = { id: 1, text: 'Hello', expiresAt: Date.now() + 10_000 };
  tick();
  await flush();
  assert.equal(get('quote').hidden, false);
  get('quote').click();
  assert.equal(get('quote').hidden, true);
  tick();
  await flush();
  assert.equal(get('quote').hidden, true);
  for (let id = 2; id <= 5; id++) {
    uiTime += 1000;
    snapshot.notice = { id, action: 'coding', expiresAt: Date.now() + 6200 };
    tick();
    await flush();
    assert.equal(get('quote').hidden, true);
    assert.equal(get('quote-line').textContent, 'Hello');
  }
  assert.equal(quotePicks, 0);
  uiTime = 5000;
  flushQuote();
  assert.equal(get('quote-line').textContent, 'Picked 1');
  tick();
  await flush();
  assert.equal(quotePicks, 1);
  snapshot.conversationId = backgroundId;
  snapshot.notice = { id: 6, text: 'Automatic after switching', expiresAt: Date.now() + 6200 };
  tick();
  await flush();
  assert.equal(get('quote-line').textContent, 'Picked 1');
  snapshot.notice = { id: 7, interactive: true, text: 'Headpat', expiresAt: Date.now() + 6200 };
  tick();
  await flush();
  assert.equal(get('quote-line').textContent, 'Headpat');
  assert.equal(flushQuote, undefined);
  snapshot.notice = { ...snapshot.notice, text: 'Duplicate response' };
  tick();
  await flush();
  assert.equal(get('quote-line').textContent, 'Headpat');
  snapshot.noticeStream = 'restarted';
  snapshot.notice = { id: 1, interactive: true, text: 'Headpat after restart', expiresAt: Date.now() + 6200 };
  tick();
  await flush();
  assert.equal(get('quote-line').textContent, 'Headpat after restart');

  await t.test('sidebar waits at the video boundary and applies higher priority actions immediately', async () => {
    mediaMotion.matches = false;
    snapshot.notice = null;
    const showAction = async (id, extra = {}) => {
      Object.assign(snapshot, { state: id, immediateAction: false, oneShotToken: undefined, ...extra,
        action: { id, frames: [], video: '/assets/videos/' + id + '.webm' } });
      tick();
      await flush();
    };
    const finish = async video => {
      video.ended = true;
      video.fire('ended');
      await flush();
    };
    const current = () => get('sprite').children[0];
    videos.at(-1).fire('loadeddata');
    const coding = current();
    coding.currentTime = 2;
    let count = videos.length;
    await showAction('reading');
    assert.equal(coding.loop, false);
    assert.equal(videos.length, count);
    await showAction('coding');
    assert.equal(coding.loop, true);
    assert.equal(videos.length, count);

    await showAction('reading');
    await showAction('idle');
    assert.equal(current(), coding);
    assert.equal(videos.length, count);
    await finish(coding);
    assert.equal(videos.length, ++count);
    videos.at(-1).fire('loadeddata');
    await showAction('coding');
    assert.equal(videos.length, ++count, 'work starts immediately from idle');
    videos.at(-1).fire('loadeddata');
    await showAction('reading');
    assert.equal(videos.length, count);
    await finish(current());
    assert.equal(videos.length, ++count);
    assert.equal(requests.at(-1), '/assets/videos/reading.webm');
    videos.at(-1).fire('loadeddata');

    for (const [id, extra] of [['error', {}], ['petting', {}], ['sweat', { immediateAction: true }],
      ['thinking', { immediateAction: true }]]) {
      const work = current();
      await showAction(id, extra);
      assert.equal(work.loop, true, id);
      assert.equal(videos.length, ++count, id);
      await showAction('reading');
      videos.at(-1).fire('loadeddata');
      count++;
    }

    await showAction('idle');
    assert.equal(videos.length, count);
    await showAction('idle', { immediateAction: true });
    assert.equal(videos.length, ++count, 'manual selection applies an already queued action');
  });
});

test('all six lifecycle handlers use the documented flat and matcher formats', () => {
  const hooks = read('hooks.json')['gemini-chan'];
  assert.deepEqual(Object.keys(hooks).sort(),
    ['PostInvocation', 'PostToolUse', 'PreInvocation', 'PreToolUse', 'SessionStart', 'Stop']);
  for (const [event, handlers] of Object.entries(hooks)) {
    assert.equal(handlers.length, 1);
    const toolHook = event.endsWith('ToolUse');
    if (toolHook) assert.equal(handlers[0].matcher, '*');
    const [handler] = toolHook ? handlers[0].hooks : handlers;
    assert.equal(handler.type, 'command');
    assert.equal(handler.command, './scripts/run-hook.sh');
    assert.ok(Number.isInteger(handler.timeout));
  }
});

const actions = read('sidecars/gemini_chan/actions.json');
const quotes = read('sidecars/gemini_chan/quotes.json');
const originalIds = [
  'idle', 'thinking', 'coding', 'reading', 'running', 'done',
  'error', 'low_quota', 'petting', 'reset_hype'
];
const additions = [
  ['searching', 'work', 'Searching', '⌕'],
  ['sweat', 'work', 'Crunching', '⚡'],
  ['sleeping', 'vibe', 'Napping', '☾'],
  ['coffee', 'vibe', 'Coffee Break', '☕'],
  ['proud', 'vibe', 'Smug SOTA', '★'],
  ['music', 'vibe', 'Vibing', '♪'],
  ['waiting', 'vibe', 'Waiting', '◔'],
  ['magic', 'vibe', 'Starlight Cast', '✦'],
  ['spin', 'vibe', '360° Spin', '↻'],
  ['wave', 'vibe', 'Wave Hi', '✿'],
  ['wrench', 'work', 'Wrench Work', '🔧'],
  ['notes', 'work', 'Taking Notes', '✎'],
  ['brainstorm', 'work', 'Bright Idea', '✦'],
  ['dangling', 'reaction', 'Dangling', '↕'],
  ['eat_tokens', 'reaction', 'Token Snack', '✧'],
  ['edge_peek', 'vibe', 'Peekaboo', '👀'],
  ['holo_desk', 'work', 'Holographic Desk', '⌨'],
  ['holo_panels', 'work', 'Holographic Panels', '❖'],
  ['pout_turn', 'reaction', 'Pout & Turn', '💢'],
  ['morning_stretch', 'vibe', 'Morning Stretch', '☀'],
  ['noon_wrist_stretch', 'vibe', 'Wrist Stretch', '✋'],
  ['evening_lamp', 'vibe', 'Moon Lamp', '☽'],
  ['bedtime_blanket', 'vibe', 'Starry Blanket', '☾'],
  ['planet_flick', 'vibe', 'Planet Flick', '🪐'],
  ['pet_nuzzle', 'reaction', 'Happy Nuzzle', '♡'],
  ['head_tilt_wait', 'vibe', 'Head Tilt', '◔'],
  ['quota_half', 'reaction', 'Half Star Jar', '✧']
];
const routineActionIds = additions.slice(-8).map(([id]) => id);
const ids = [...originalIds, ...additions.map(([id]) => id)];
const fallbacks = { wrench: 'coding', notes: 'reading', brainstorm: 'thinking',
  dangling: 'sweat', eat_tokens: 'done', edge_peek: 'waiting',
  holo_desk: 'coding', holo_panels: 'searching', pout_turn: 'sweat',
  bedtime_blanket: 'sleeping', pet_nuzzle: 'petting', head_tilt_wait: 'waiting', quota_half: 'low_quota' };

test('all 37 actions declare valid groups, frames and bubble styles', () => {
  assert.deepEqual(actions.map(action => action.id), ids);
  const stateDir = join(root, 'assets/states');
  assert.deepEqual(readdirSync(stateDir).filter(file => file.endsWith('.png')).sort(),
    [...new Set(actions.flatMap(action => action.frames))].sort());
  assert.deepEqual(actions.slice(originalIds.length).map(({ id, group, label, icon }) => [id, group, label, icon]),
    additions);
  assert.deepEqual(actions.filter(action => action.idleAmbient).map(action => action.id),
    ['reading', 'low_quota', 'coffee', 'proud', 'music', 'waiting', 'magic', 'spin', 'wave', 'notes', 'edge_peek',
      ...routineActionIds.filter(id => id !== 'pet_nuzzle')]);
  assert.deepEqual(actions.filter(action => action.oneShot).map(action => action.id),
    ['low_quota', 'spin', 'wave', 'eat_tokens', 'pout_turn', ...routineActionIds]);
  const styles = {
    thinking: 'thought', sleeping: 'thought', error: 'burst', reset_hype: 'burst',
    sweat: 'burst', proud: 'burst', magic: 'burst', petting: 'love', wave: 'love', brainstorm: 'thought', dangling: 'burst', eat_tokens: 'love', pout_turn: 'burst',
    evening_lamp: 'love', bedtime_blanket: 'thought', pet_nuzzle: 'love'
  };
  for (const [index, action] of actions.entries()) {
    if (index < originalIds.length) assert.equal(action.group, index < 6 ? 'work' : 'reaction');
    assert.ok(action.label && action.icon);
    assert.equal(action.frameMs, 450);
    const fallbackId = fallbacks[action.id] ?? (action.oneShot && action.id !== 'low_quota' ? 'idle' : action.id);
    assert.deepEqual(action.frames, [fallbackId + '_01.png', fallbackId + '_02.png']);
    assert.equal(action.bubbleStyle, styles[action.id] || 'speech');
    for (const frame of action.frames) {
      const png = readFileSync(join(stateDir, frame));
      assert.equal(png.subarray(0, 8).toString('hex'), '89504e470d0a1a0a', frame);
      assert.equal(png.subarray(12, 16).toString(), 'IHDR', frame);
      assert.equal(png.readUInt32BE(16), 512, frame);
      assert.equal(png.readUInt32BE(20), 512, frame);
      assert.equal(png[25], 6, `${frame} must be RGBA`);
    }
  }
});

test('quotes.json provides short lines for every action and twelve ambient lines', () => {
  assert.deepEqual(Object.keys(quotes.states), ids);
  for (const [id, lines] of Object.entries(quotes.states)) {
    const expected = routineActionIds.includes(id) ? 2 :
      ['holo_desk', 'holo_panels'].includes(id) ? 3 : id in fallbacks ? 1 : 8;
    assert.equal(lines.length, expected, id);
  }
  assert.equal(quotes.ambient.length, 12);
  const all = [...Object.values(quotes.states).flat(), ...quotes.ambient];
  assert.equal(new Set(all).size, all.length);
  assert.ok(all.every(line => typeof line === 'string' && line === line.trim() && line.length <= 80));
  assert.ok(all.every(line => !/\bsenpai\b/i.test(line)));
  const wordCount = line => (line.match(/[a-z]+(?:['’-][a-z]+)*/gi) ?? []).length;
  for (const [name, lines] of [...Object.entries(quotes.states), ['ambient', quotes.ambient]]) {
    const counts = lines.map(wordCount);
    assert.ok(counts.every(count => count >= 1 && count <= 8), name);
    if (name in fallbacks || routineActionIds.includes(name)) continue;
    assert.equal(counts.filter(count => count <= 4).length, name === 'ambient' ? 9 : 6, name);
  }
  assert.deepEqual(mergeQuotes(ids, quotes, null), quotes);
});

function quoteTimeline() {
  let time = 0;
  const timers = new Map();
  const shown = [];
  const throttle = createQuoteThrottle(quote => shown.push([time, quote.text]), {
    now: () => time,
    schedule(callback, delay) {
      const timer = Symbol();
      timers.set(timer, { callback, at: time + delay });
      return timer;
    },
    cancel(timer) { timers.delete(timer); }
  });

  return {
    shown,
    offer: (text, interactive) => throttle.offer({ text, interactive }),
    reset: throttle.reset,
    discardPending: throttle.discardPending,
    advance(to) {
      for (const [timer, { callback, at }] of timers) {
        if (at > to) continue;
        time = at;
        timers.delete(timer);
        callback();
      }
      time = to;
    }
  };
}

test('desktop quotes hold for 5 seconds and flush only the newest automatic message', () => {
  assert.equal(minDisplayMs, 5000);
  const { advance, offer, shown } = quoteTimeline();
  offer('idle');
  advance(200);
  offer('thinking');
  advance(800);
  offer('quota alert');
  advance(4999);
  assert.deepEqual(shown, [[0, 'idle']]);
  advance(5000);
  assert.deepEqual(shown, [[0, 'idle'], [5000, 'quota alert']]);
  offer('ambient');
  advance(9999);
  assert.equal(shown.length, 2);
  advance(10000);
  assert.deepEqual(shown.at(-1), [10000, 'ambient']);
});

test('desktop quote clicks respond immediately, discard old pending quotes and restart the lock', () => {
  const { advance, offer, shown } = quoteTimeline();
  offer('idle');
  advance(200);
  offer('stale ambient');
  advance(300);
  offer('quota report', true);
  advance(5000);
  assert.deepEqual(shown, [[0, 'idle'], [300, 'quota report']]);
  offer('state change');
  advance(5299);
  assert.equal(shown.length, 2);
  advance(5300);
  assert.equal(shown.at(-1)[0], 5300);
  assert.equal(shown.at(-1)[1], 'state change');
  offer('queued alert');
  advance(5400);
  offer('headpat', true);
  advance(5500);
  offer('next quote', true);
  advance(11000);
  assert.deepEqual(shown.slice(3), [[5400, 'headpat'], [5500, 'next quote']]);
});

test('hiding desktop quotes clears the pending message and releases the lock', () => {
  const { advance, offer, reset, shown } = quoteTimeline();
  offer('visible');
  offer('queued');
  advance(100);
  reset();
  offer('reopened');
  advance(1200);
  assert.deepEqual(shown, [[0, 'visible'], [100, 'reopened']]);
});

test('a desktop conversation change drops queued speech while keeping the visible quote protected', () => {
  const { advance, offer, discardPending, shown } = quoteTimeline();
  offer('active');
  advance(750);
  offer('old conversation');
  discardPending();
  offer('new conversation');
  advance(4999);
  assert.deepEqual(shown, [[0, 'active']]);
  advance(5000);
  assert.deepEqual(shown, [[0, 'active'], [5000, 'new conversation']]);
});

test('delayed bubble delivery protects the full time after display and discards stale messages', () => {
  assert.equal(bubbleRemaining(6200, 0), 6200);
  assert.equal(bubbleRemaining(6200, 5200), 5000);
  assert.equal(bubbleRemaining(6200, 6200), 0);
});

test('custom quotes extend known pools and ignore malformed or repeated entries', () => {
  const custom = {
    states: {
      idle: ['  Fresh line. ', quotes.states.idle[0], ' ', null],
      thinking: 'Not an array',
      unknown: ['No corresponding action']
    },
    ambient: ['Fresh ambient line.', quotes.ambient[0]]
  };
  const merged = mergeQuotes(ids, quotes, custom);
  assert.deepEqual(merged.states.idle, [...quotes.states.idle, 'Fresh line.']);
  assert.deepEqual(merged.states.thinking, quotes.states.thinking);
  assert.equal(merged.states.unknown, undefined);
  assert.deepEqual(merged.ambient, [...quotes.ambient, 'Fresh ambient line.']);
});

test('quote bags exhaust each state independently without repeating at refill', () => {
  const pick = createQuotePicker(quotes, () => 0);
  let seen = [];
  for (let index = 0; index < 8; index++) {
    seen.push(pick('coding'));
    assert.ok(quotes.states.thinking.includes(pick('thinking')));
  }
  assert.deepEqual(new Set(seen), new Set(quotes.states.coding));
  assert.notEqual(pick('coding'), seen.at(-1));

  const rolls = [0.99, 0.99, 0.5, 0];
  const boundary = createQuotePicker({ states: { idle: ['A', 'B', 'C'] }, ambient: [] },
    () => rolls.shift());
  assert.equal(boundary('idle'), 'A');
  assert.equal(boundary('idle'), 'B');
  assert.equal(boundary('idle'), 'C');
  assert.notEqual(boundary('idle'), 'C');
});

test('ambient and idle bags avoid shared lines in consecutive draws', () => {
  const pick = createQuotePicker({ states: { idle: ['Same', 'Idle'] }, ambient: ['Same'] }, () => 0);
  assert.deepEqual([pick('idle'), pick('idle'), pick('idle'), pick('idle', false), pick('idle', false)],
    ['Same', 'Idle', 'Same', 'Idle', 'Same']);
});

test('Auto idle rotates briefly, naps at five minutes and wakes with activity', () => {
  const idle = createIdleCycle(actions, () => 0);
  const activity = 100;
  assert.equal(idle(activity + 5_999, activity, true), 'idle');
  assert.equal(idle(activity + 6_000, activity, true), 'reading');
  assert.equal(idle(activity + 14_000, activity, true), 'idle');
  assert.equal(idle(activity + 98_000, activity, false), 'idle');
  assert.equal(idle(activity + 299_999, activity, false, { quotaTier: 'low' }), 'idle');
  assert.equal(idle(activity + 300_000, activity, false), 'sleeping');
  assert.equal(idle(activity + 300_001, activity + 300_001, true), 'idle');
});

test('sidecar ambient video ends on its receipt or the fallback deadline', () => {
  for (const id of ['spin', 'wave', 'music', 'notes']) {
    const cycle = () => createIdleCycle(actions.filter(action => action.id === id)
      .map(action => ({ ...action, video: id + '.webm' })), () => 0);
    const idle = cycle();
    assert.equal(idle(6_000, 0, true), id);
    assert.equal(idle(6_000 + clipTimeoutMs - 1, 0, true), id);
    assert.equal(idle(6_000 + clipTimeoutMs, 0, true), 'idle');
    const ended = cycle();
    assert.equal(ended(6_000, 0, true), id);
    const token = ended.clipKey(id);
    assert.ok(token);
    ended.finish(id, 10_999, token - 1);
    assert.equal(ended(10_999, 0, true), id);
    ended.finish(id, 11_000, token);
    assert.equal(ended(11_000, 0, true), 'idle');
    assert.equal(ended(16_999, 0, true), 'idle');
    assert.equal(ended(17_000, 0, true), id);
  }
});

test('sidecar publishes all 37 WebMs by action ID with their original PNG fallback', () => {
  const videos = join(root, 'assets', 'videos');
  for (const action of actions) {
    const name = action.id + '.webm';
    const file = resolveVideo(videos, name);
    assert.ok(file, name);
    assert.equal(readFileSync(file).subarray(0, 4).toString('hex'), '1a45dfa3', name);
    const { actions: [resolved] } = resolveCharacterAssets([action], {
      framesDir: join(root, 'assets/states'), videosDir: videos, target: 'sidecar'
    });
    assert.deepEqual(resolved, { ...action, frames: action.frames.map(file => '/assets/states/' + file),
      video: '/assets/videos/' + name });
  }
});

test('sidecar video resolver rejects traversal, directories and symlinks outside the video root', async t => {
  const { runtime } = bridge(t);
  const videos = join(runtime, 'videos');
  mkdirSync(videos);
  mkdirSync(join(videos, 'directory.webm'));
  const action = { id: 'idle', frames: ['idle_01.png', 'idle_02.png'] };
  const resolve = action => resolveCharacterAssets([action], {
    framesDir: join(root, 'assets/states'), videosDir: videos, target: 'sidecar'
  }).actions[0];
  assert.equal(resolve({ ...action, video: '../elsewhere.webm' }).video, undefined);
  for (const file of ['../idle.webm', '..\\idle.webm', '/idle.webm', 'idle.mp4',
    '%2e%2e%2fidle.webm', 'directory.webm', 'idle.webm\n', null]) {
    assert.equal(resolveVideo(videos, file), undefined, String(file));
  }
  await t.test('rejects a file symlink outside the video root', t => {
    const external = join(runtime, 'idle.webm');
    writeFileSync(external, '');
    try {
      symlinkSync(external, join(videos, 'idle.webm'));
    } catch (error) {
      if (process.platform !== 'win32' || !['EPERM', 'EACCES'].includes(error.code)) throw error;
      t.skip('Windows did not allow creating a file symlink');
      return;
    }
    assert.equal(resolveVideo(videos, 'idle.webm'), undefined);
    assert.equal(resolve(action).video, undefined);
  });
});

function bridge(t) {
  const runtime = mkdtempSync(join(tmpdir(), 'gemini-chan-hook-'));
  t.after(() => rmSync(runtime, { recursive: true, force: true }));
  const path = join(runtime, 'state.json');

  const hook = (event, fields = {}, invalidInput) => {
    const result = spawnSync(process.execPath, [join(root, 'scripts/hook-bridge.mjs')], {
      input: invalidInput ?? JSON.stringify({ conversationId: 'test-session', hookEventName: event, ...fields }),
      env: { ...process.env, GEMINI_CHAN_DATA_DIR: runtime, GEMINI_CHAN_DISABLE_AUTOSTART: '1' },
      encoding: 'utf8',
      timeout: 2000
    });
    assert.ifError(result.error);
    assert.equal(result.status, 0);
    assert.equal(result.stdout, '');
    assert.equal(result.stderr, '');
    const stored = readJson(path);
    return stored?.sessions?.[stored.latestConversationId ?? ''] ?? stored;
  };
  hook.seed = state => writeFileSync(path, JSON.stringify(state));
  hook.runtime = runtime;
  return hook;
}

test('auto-start launches desktop pet with Antigravity, respects dismissal and cooldown, and wires UI', t => {
  const runtime = mkdtempSync(join(tmpdir(), 'gemini-autostart-'));
  t.after(() => rmSync(runtime, { recursive: true, force: true }));
  writeJson(join(runtime, 'unified-config.json'), { showPet: true, autoStartDesktop: true });
  const result = spawnSync(process.execPath, ['--input-type=module', '--eval', `
    import assert from 'node:assert/strict';
    import { readFileSync } from 'node:fs';
    import { join } from 'node:path';
    import { claimAutoStartAttempt, clearAutoStartDismissed, isAutoStartDismissed, markAutoStartDismissed, readJson, writeJson } from './scripts/runtime-paths.mjs';
    import { maybeAutoStartDesktop } from './scripts/hook-bridge.mjs';
    import { t } from './sidecars/gemini_chan/i18n.mjs';
    const runtime = process.env.GEMINI_CHAN_DATA_DIR;
    const configPath = join(runtime, 'unified-config.json');
    const autoStartPath = join(runtime, 'desktop-autostart.json');
    const pidPath = join(runtime, 'desktop-pet.pid');
    let launches = 0;
    let launchedHostPid;
    const launcher = (_sibling, options) => { launches++; launchedHostPid = options.hostPid; return true; };
    const hostPid = 4242;
    const options = { configPath, autoStartPath, pidPath, launcher, signal: () => {}, hostPid };

    // Auto-start is opt-in: an absent setting must never launch the pet.
    writeJson(configPath, { showPet: true });
    assert.equal(maybeAutoStartDesktop('SessionStart', 900_000, options), false);
    assert.equal(launches, 0);
    writeJson(configPath, { showPet: true, autoStartDesktop: true });

    assert.equal(maybeAutoStartDesktop('SessionStart', 1_000_000, options), true);
    assert.equal(launches, 1);
    // The hook entry binds the pet to the Antigravity host PID so it exits
    // when the host dies instead of becoming an orphan.
    assert.equal(launchedHostPid, hostPid);
    assert.equal(maybeAutoStartDesktop('SessionStart', 1_000_001, options), false);
    assert.equal(launches, 1);
    assert.ok(readJson(autoStartPath).lastAttemptAt === 1_000_000);

    markAutoStartDismissed(null, autoStartPath, 1_060_000);
    assert.equal(maybeAutoStartDesktop('SessionStart', 1_062_000, options), false);
    assert.equal(maybeAutoStartDesktop('PreInvocation', 1_080_000, options), false);
    assert.equal(launches, 1);
    assert.equal(maybeAutoStartDesktop('SessionStart', 1_080_000, options), true);
    assert.equal(launches, 2);
    // A new hostPid must not inherit a previous host's dismissal.
    markAutoStartDismissed(7777, autoStartPath, 1_085_000);
    assert.equal(isAutoStartDismissed(autoStartPath, 1_086_000, () => {}, 7777), true);
    assert.equal(claimAutoStartAttempt(autoStartPath, 1_086_000, undefined, { currentHostPid: 7777, respectDismissal: true }), false);
    assert.ok(readJson(autoStartPath).dismissedAt === 1_085_000);
    assert.equal(isAutoStartDismissed(autoStartPath, 1_086_000, () => {}, 8888), false);
    clearAutoStartDismissed(autoStartPath);
    assert.equal(readJson(autoStartPath).dismissedAt, null);

    // Windows: skip launch and attempt recording if no live sidecar/host pair is recorded.
    const hostPath = join(runtime, 'desktop-host.json');
    const windows = { ...options, hostPid: undefined, platform: 'win32', hostPath };
    const before = readFileSync(autoStartPath, 'utf8');
    assert.equal(maybeAutoStartDesktop('SessionStart', 1_095_000, windows), false);
    writeJson(hostPath, { hostPid: 5151, sidecarPid: 5252 });
    for (const dead of [5151, 5252]) {
      const signal = pid => { if (pid === dead) throw Object.assign(new Error('gone'), { code: 'ESRCH' }); };
      assert.equal(maybeAutoStartDesktop('SessionStart', 1_095_000, { ...windows, signal }), false);
    }
    assert.equal(readFileSync(autoStartPath, 'utf8'), before);
    assert.equal(launches, 2);
    // When both are alive, bind to the recorded host instead of the hook's parent PID.
    assert.equal(maybeAutoStartDesktop('SessionStart', 1_095_000, windows), true);
    assert.equal(launches, 3);
    assert.equal(launchedHostPid, 5151);

    assert.equal(maybeAutoStartDesktop('SessionStart', 1_100_000, {
      ...options, env: { GEMINI_CHAN_DISABLE_AUTOSTART: '1' }
    }), false);
    writeJson(configPath, { showPet: true, autoStartDesktop: false });
    assert.equal(maybeAutoStartDesktop('SessionStart', 1_100_000, options), false);
    writeJson(configPath, { showPet: false, showQuotaRing: false, showContextRing: false, autoStartDesktop: true });
    assert.equal(maybeAutoStartDesktop('SessionStart', 1_100_000, options), false);

    const html = readFileSync(join('sidecars/gemini_chan/index.html'), 'utf8');
    assert.match(html, /id="pref-autoStartDesktop"/);
    const app = readFileSync(join('sidecars/gemini_chan/app.js'), 'utf8');
    assert.match(app, /settingSwitches = \\[[^\\]]*'autoStartDesktop'/);
    const desktop = readFileSync(join('desktop/main.mjs'), 'utf8');
    assert.match(desktop, /shared\\('Auto-Start with Antigravity', 'autoStartDesktop'\\)/);
    assert.match(desktop, /currentDesktopHost\\(process\\.env\\.GEMINI_CHAN_HOST_PID\\)/);
    assert.match(desktop, /markAutoStartDismissed\\(hostPid\\)/);
    // Closing from either the menu or taskbar records user dismissal.
    assert.match(desktop, /onClose: quitByUser/);
    assert.match(desktop, /label\\('Close All Desktop Windows'\\), click: quitByUser/);
    const sidecar = readFileSync(join('sidecars/gemini_chan/main.mjs'), 'utf8');
    assert.match(sidecar, /recordDesktopHost\\(\\)/);
    assert.match(sidecar, /GEMINI_CHAN_DISABLE_AUTOSTART !== '1'/);
    assert.notEqual(t('zh', 'Auto-Start with Antigravity'), 'Auto-Start with Antigravity');
  `], {
    cwd: root,
    env: { ...process.env, HOME: runtime, USERPROFILE: runtime,
      GEMINI_CHAN_DATA_DIR: runtime, GEMINI_CHAN_DISABLE_AUTOSTART: '0' },
    encoding: 'utf8',
    timeout: 5000
  });
  assert.equal(result.status, 0, result.stderr || result.error?.message);
});

test('desktop character loader resolves the shared assets and merges custom quotes', t => {
  const { runtime } = bridge(t);
  const customQuotesPath = join(runtime, 'custom-quotes.json');
  writeFileSync(customQuotesPath, JSON.stringify({
    states: { idle: ['A custom desktop line.', quotes.states.idle[0]], unknown: ['Ignored.'] },
    ambient: ['A second custom line.']
  }));
  const character = loadCharacter({ ...characterPack, customQuotesPath });
  assert.equal(character.logoPath, join(root, 'assets/logo.png'));
  assert.equal(character.actions.length, 37);
  assert.deepEqual(character.actions.flatMap(action => action.frames).map(fileURLToPath),
    actions.flatMap(action => action.frames.map(frame => join(root, 'assets/states', frame))));
  assert.deepEqual(character.quotes.states.idle, [...quotes.states.idle, 'A custom desktop line.']);
  assert.equal(character.quotes.states.unknown, undefined);
  assert.deepEqual(character.quotes.ambient, [...quotes.ambient, 'A second custom line.']);
});

test('desktop hit testing aligns scoped clicks and bubble visibility with the zoomed window', () => {
  const position = { x: -600, y: 200 };
  const character = { x: 15, y: 90, width: 270, height: 270 };
  const bubble = { x: 80, y: 12, width: 140, height: 65 };
  const hit = (x, y, scale, rects = [character]) =>
    hitsInteractiveRegion({ x, y }, position, scale, rects);
  assert.equal(hit(-585, 290, 1), true);
  assert.equal(hit(-585, 290, 1, []), false);
  assert.equal(hit(-586, 290, 1), false);
  assert.equal(hit(-585, 289, 1), false);
  assert.equal(hit(-315, 290, 1), false);
  assert.equal(hit(-316, 559, 1), true);
  assert.equal(hit(-316, 560, 1), false);
  assert.equal(hit(-582, 308, 1.2), true);
  assert.equal(hit(-583, 308, 1.2), false);
  assert.equal(hit(-588, 272, 0.8), true);
  // The fractional quote edges round outward to the same DIPs used by X11.
  assert.equal(hit(-536, 209, 0.8, [character, bubble]), true);
  assert.equal(hit(-536, 209, 0.8), false);
  assert.equal(hit(-536, 261, 0.8, [character, bubble]), true);
  assert.equal(hit(-536, 262, 0.8, [character, bubble]), false);
});

test('desktop quota ring is hidden by default and only contributes a hit region when shown', () => {
  const html = readFileSync(join(root, 'desktop/index.html'), 'utf8');
  assert.match(html, /<button[^>]+id="quota-ring"[^>]*\bhidden>/);
  const element = (left, top, width, height, hidden = false) => ({
    hidden,
    getBoundingClientRect: () => ({ left, top, right: left + width, bottom: top + height })
  });
  const character = element(80, 190, 270, 270);
  const bubble = element(90, 50, 250, 100);
  // Keep the same bounds while hidden to verify explicit exclusion.
  const ring = element(323, 210, 44, 44, true);
  const measure = () => measureVisibleHitRegions([character, bubble, ring]);
  assert.equal(measure().length, 2);
  for (const scale of desktopScales) {
    const hit = (x, y) => hitsInteractiveRegion({ x, y }, { x: 0, y: 0 }, scale, measure());
    const x = Math.floor(359 * scale);
    const y = Math.floor(232 * scale);
    assert.equal(hit(x, y), false);
    ring.hidden = false;
    assert.equal(measure().length, 3);
    assert.equal(hit(x, y), true);
    assert.equal(hit(Math.ceil(369 * scale), y), false);
    assert.equal(hit(Math.floor(215 * scale), y), true);
    ring.hidden = true;
    assert.equal(hit(x, y), false);
  }
});

test('desktop preserves fractional bounds until converting to screen coordinates', () => {
  const rect = { left: 101.5, top: 20, right: 140.5, bottom: 40 };
  const regions = measureVisibleHitRegions([{ getBoundingClientRect: () => rect }]);
  assert.deepEqual(regions, [{ x: 101.5, y: 20, width: 39, height: 20 }]);
  const hit = x => hitsInteractiveRegion({ x, y: 30 }, { x: 0, y: 0 }, 1.2, regions);
  assert.equal(hit(120), false);
  assert.equal(hit(121), true);
  assert.equal(hit(168), true);
  assert.equal(hit(169), false);
});

test('desktop character loader accepts legacy PNG frames and WebP or PNG sprite sheets', t => {
  const { runtime } = bridge(t);
  const framesDir = join(runtime, 'frames');
  mkdirSync(framesDir);
  const actionsPath = join(runtime, 'actions.json');
  copyFileSync(join(root, 'assets/states/idle_01.png'), join(framesDir, 'idle_01.png'));
  writeFileSync(join(framesDir, 'idle_sheet.webp'),
    Buffer.from('UklGRjAAAABXRUJQVlA4TCQAAAAvA8AAAB8gEEjaH3qN+RcQFPk/2vwHXyRAIECYNGnSRkT/Ywk=', 'base64'));
  const pack = { ...characterPack, framesDir, actionsPath, customQuotesPath: undefined, skin: 'default' };
  const idle = { id: 'idle', frames: ['idle_01.png'], frameMs: 450 };
  const sheet = { file: 'idle_sheet.webp', frameWidth: 2, frameHeight: 2, frames: 4, columns: 2, fps: 12 };
  const load = (spriteSheet, legacy = idle) => {
    writeFileSync(actionsPath, JSON.stringify([legacy, { id: 'sprite', spriteSheet }]));
    return loadCharacter(pack).actions;
  };
  const [legacy, sprite] = load(sheet);
  assert.equal(fileURLToPath(legacy.frames[0]), join(framesDir, 'idle_01.png'));
  assert.deepEqual(sprite.frames, []);
  assert.deepEqual({ ...sprite.spriteSheet, file: fileURLToPath(sprite.spriteSheet.file) },
    { ...sheet, file: join(framesDir, sheet.file) });
  assert.equal(fileURLToPath(load({ ...sheet, file: 'idle_01.png' })[1].spriteSheet.file),
    join(framesDir, 'idle_01.png'));
  for (const file of ['../idle_sheet.webp', '..\\idle_sheet.webp', '/idle_sheet.webp', 'idle_sheet.svg']) {
    assert.throws(() => load({ ...sheet, file }), /Invalid character sprite sheet/);
  }
  assert.throws(() => load({ ...sheet, file: 'missing.webp' }), /Missing character sprite sheet/);
  assert.throws(() => load({ ...sheet, columns: 0 }), /Invalid character sprite sheet dimensions/);
  assert.throws(() => load({ ...sheet, fps: '12' }), /Invalid character sprite sheet dimensions/);
  assert.throws(() => load(sheet, { ...idle, frames: ['../idle_01.png'] }), /Invalid character frame/);
});

test('desktop discovers WebM assets, keeps PNG fallback and validates configured paths', async t => {
  const { runtime } = bridge(t);
  const framesDir = join(runtime, 'frames');
  const videosDir = join(runtime, 'videos');
  mkdirSync(framesDir);
  mkdirSync(videosDir);
  const frame = join(framesDir, 'idle_01.png');
  copyFileSync(join(root, 'assets/states/idle_01.png'), frame);
  const actionsPath = join(runtime, 'actions.json');
  const pack = { ...characterPack, framesDir, actionsPath, customQuotesPath: undefined, skin: 'default' };
  const idle = { id: 'idle', frames: ['idle_01.png'], frameMs: 450 };
  const load = (action, override) => {
    writeFileSync(actionsPath, JSON.stringify([action]));
    return loadCharacter({ ...pack, ...override }).actions[0];
  };

  assert.equal(load(idle).video, undefined);
  writeFileSync(join(videosDir, 'idle.webm'), '');
  assert.equal(fileURLToPath(load(idle).video), join(videosDir, 'idle.webm'));
  assert.deepEqual(load(idle).frames.map(fileURLToPath), [frame]);

  const customDir = join(runtime, 'custom-videos');
  mkdirSync(customDir);
  writeFileSync(join(customDir, 'Blink.WEBM'), '');
  assert.equal(fileURLToPath(load({ ...idle, video: 'Blink.WEBM' }, { videosDir: customDir }).video),
    join(customDir, 'Blink.WEBM'));
  assert.equal(load({ ...idle, video: 'missing.webm' }).video, undefined);

  for (const video of ['../idle.webm', '..\\idle.webm', '/idle.webm', 'idle.mp4', null]) {
    assert.throws(() => load({ ...idle, video }), /Invalid character video/);
  }
  await t.test('rejects a file symlink outside the video root', t => {
    const external = join(runtime, 'external.webm');
    writeFileSync(external, '');
    try {
      symlinkSync(external, join(videosDir, 'escape.webm'));
    } catch (error) {
      if (process.platform !== 'win32' || !['EPERM', 'EACCES'].includes(error.code)) throw error;
      t.skip('Windows did not allow creating a file symlink');
      return;
    }
    assert.throws(() => load({ ...idle, video: 'escape.webm' }), /Invalid character video/);
    assert.throws(() => load({ ...idle, id: 'escape' }), /Invalid character video/);
  });
});

test('desktop log truncates at 512 KiB and retains the new entry', t => {
  const { runtime } = bridge(t);
  const path = join(runtime, 'desktop.log');
  const log = createLogger(path);
  log('Desktop pet started', { scale: 1 });
  assert.match(readFileSync(path, 'utf8'), /Desktop pet started.*scale: 1/);
  writeFileSync(path, Buffer.alloc(512 * 1024, 65));
  log('Renderer error');
  assert.match(readFileSync(path, 'utf8'), /^\S+ Renderer error\n$/);
});

test('desktop menu selections preview for twelve seconds and return to Auto', () => {
  let now = 10_000;
  const settings = { lockAction: false, pinned: null };
  const playback = createActionPlayback(settings, () => now);
  const existingWork = { state: 'coding', activityHookAt: now };
  assert.equal(playback.selected, null);

  playback.select('music');
  assert.equal(settings.pinned, null);
  assert.equal(playback.selected, 'music');
  now += 11_999;
  assert.equal(playback.resolve(existingWork), 'music');
  now++;
  assert.equal(playback.resolve(existingWork), 'coding');
  assert.equal(playback.selected, null);
});

test('idle mini-actions wait for uninterrupted idle, prefer video and expire or end once', () => {
  let now = 0;
  const settings = { lockAction: false, pinned: null };
  const playback = createActionPlayback(settings, () => now, { random: () => 0, actions: [
    { id: 'coffee', idleAmbient: true },
    { id: 'music', idleAmbient: true, video: 'music.webm' }
  ] });
  const resolve = (state = 'idle', canIdle = true, activityHookAt) =>
    playback.resolve({ state, activityHookAt }, { canIdle });

  assert.equal(resolve(), 'idle');
  now = 5_999;
  assert.equal(resolve(), 'idle');
  now++;
  assert.equal(resolve(), 'music');
  const first = playback.oneShotToken;
  assert.equal(playback.ambientVideoToken, first);
  assert.equal(playback.selected, null);
  now += clipTimeoutMs - 1;
  assert.equal(resolve(), 'music');
  now++;
  assert.equal(resolve(), 'idle');

  now += 6_000;
  assert.equal(resolve(), 'music');
  assert.equal(playback.finishOneShot(first), false);
  assert.equal(playback.finishOneShot(playback.oneShotToken), true);
  assert.equal(resolve(), 'idle');

  now += 6_000;
  assert.equal(resolve(), 'music');
  now++;
  assert.equal(resolve('idle', true, now), 'idle');
  now += 6_000;
  assert.equal(resolve(), 'music');
  playback.interrupt();
  assert.equal(resolve('idle', false), 'idle');
  now += 22_000;
  assert.equal(resolve('coding'), 'coding');
  assert.equal(resolve(), 'idle');
  now += 6_000;
  assert.equal(resolve(), 'music');
  playback.headpat();
  assert.equal(resolve(), 'idle');
  playback.setLocked(true);
  now += 30_000;
  assert.equal(resolve(), 'idle');
  playback.select('music');
  now += clipTimeoutMs * 2;
  assert.equal(resolve(), 'music');
  assert.equal(playback.oneShotToken, undefined);
});

test('idle mini-actions use PNG poses when no videos exist and menu one-shots can replay', () => {
  let now = 0;
  const settings = { lockAction: false, pinned: null };
  const playback = createActionPlayback(settings, () => now, { random: () => 0.999, actions: [
    { id: 'coffee', idleAmbient: true },
    { id: 'spin', idleAmbient: true, oneShot: true }
  ] });
  const resolve = () => playback.resolve({ state: 'idle' });
  assert.equal(resolve(), 'idle');
  now = 10_994;
  assert.equal(resolve(), 'idle');
  now++;
  assert.equal(resolve(), 'spin');
  const ambient = playback.oneShotToken;

  playback.setLocked(true);
  playback.select('coffee');
  playback.select('spin', { oneShot: true });
  assert.equal(resolve(), 'spin');
  const first = playback.oneShotToken;
  assert.notEqual(ambient, first);
  playback.select('spin', { oneShot: true });
  assert.notEqual(first, playback.oneShotToken);
  assert.equal(playback.finishOneShot(first), false);
  assert.equal(playback.finishOneShot(playback.oneShotToken), true);
  assert.equal(resolve(), 'coffee');
});

test('a headpat clears a temporary preview', () => {
  let now = 10_000;
  const playback = createActionPlayback({ lockAction: false, pinned: null }, () => now);
  const idle = { state: 'idle' };
  playback.select('music');
  playback.headpat();
  assert.equal(playback.resolve(idle), 'idle');
  assert.equal(playback.selected, null);
});

test('locked actions survive new hooks, elapsed time and headpats until Auto or unlock', () => {
  let now = 10_000;
  const settings = { lockAction: false, pinned: null };
  const playback = createActionPlayback(settings, () => now);
  playback.setLocked(true);
  playback.select('music');
  assert.deepEqual(settings, { lockAction: true, pinned: 'music' });
  now += 15_000;
  const work = { state: 'coding', activityHookAt: now };
  assert.equal(playback.resolve(work), 'music');
  playback.headpat();
  assert.equal(playback.resolve(work), 'music');
  assert.equal(playback.selected, 'music');

  playback.select(null);
  assert.deepEqual(settings, { lockAction: true, pinned: null });
  assert.equal(playback.resolve(work), 'coding');
  playback.select('coffee');
  playback.setLocked(false);
  assert.deepEqual(settings, { lockAction: false, pinned: null });
  assert.equal(playback.selected, null);
  assert.equal(playback.resolve(work), 'coding');
});

test('only new work, done and error hooks interrupt a preview', t => {
  const hook = bridge(t);
  let now = 10_000;
  const desktop = createAntigravityAdapter(loadCharacter({ ...characterPack, customQuotesPath: undefined }), {
    stateFile: join(hook.runtime, 'state.json'), quotaFile: join(hook.runtime, 'quota-snapshot.json'),
    clock: () => now
  });
  const playback = createActionPlayback({ lockAction: false, pinned: null }, () => now);
  const selected = () => playback.resolve(desktop.snapshot(false));
  for (const state of ['thinking', 'coding', 'reading', 'wrench', 'searching', 'done', 'proud', 'error']) {
    now += minPoseDwellMs;
    playback.select('music');
    hook.seed({ state: 'idle', event: 'SessionStart', updatedAt: ++now });
    assert.equal(selected(), 'music');
    hook.seed({ state, updatedAt: now - 2, until: now + 6_000, errorUntil: state === 'error' ? now + 3_200 : null });
    assert.equal(selected(), 'music');
    hook.seed({ state, updatedAt: ++now, until: now + 6_000, errorUntil: state === 'error' ? now + 3_200 : null });
    assert.equal(selected(), state);
    assert.equal(playback.selected, null);
  }
});

test('desktop adapter follows atomic hook writes and tracks fresh quota snapshots', t => {
  const hook = bridge(t);
  const stateFile = join(hook.runtime, 'state.json');
  const quotaFile = join(hook.runtime, 'quota-snapshot.json');
  const refreshFile = join(hook.runtime, 'quota-refresh.json');
  let now = Date.now();
  const desktop = createAntigravityAdapter(loadCharacter({ ...characterPack, customQuotesPath: undefined }), {
    stateFile, quotaFile, refreshFile, clock: () => now, random: () => 0
  });
  assert.equal(desktop.snapshot(false).state, 'idle');
  assert.equal(desktop.snapshot(false).quota.available, false);
  const working = hook('PreToolUse', { toolCall: { name: 'edit_file' } });
  now = working.updatedAt;
  assert.equal(desktop.snapshot(false).state, 'coding');
  const done = hook('Stop');
  now = done.updatedAt;
  assert.equal(desktop.snapshot(false).state, 'done');
  now += 7000;
  const resetTime = new Date(now + 91 * 60_000).toISOString();
  const writeQuota = (fraction, extra = {}) => writeFileSync(quotaFile, JSON.stringify({
    quota: {
      available: true,
      windows: { gemini5h: { fraction, resetTime } }
    },
    updatedAt: now, quotaUpdatedAt: now, ...extra
  }));
  writeQuota(0.32);
  assert.equal(desktop.snapshot(false).quotaAlert, undefined);
  writeQuota(0.2);
  const edge = desktop.snapshot(false);
  assert.equal(edge.quotaTier, 'half');
  assert.equal(edge.quotaLow, false);
  assert.equal(edge.quotaAlert, undefined);
  writeQuota(0.125);
  const low = desktop.snapshot(false);
  assert.equal(low.state, 'idle');
  assert.equal(low.quotaLow, true);
  assert.deepEqual(low.primaryPool, { name: 'Gemini · 5h', fraction: 0.125, resetTime });
  assert.deepEqual(low.quotaAlert, { pool: low.primaryPool, percent: '13%' });
  assert.equal(desktop.snapshot(false).quotaAlert, undefined);
  writeQuota(0.95, { resetUntil: now + 2000 });
  assert.equal(desktop.snapshot(false).state, 'reset_hype');
  const line = desktop.pickQuote('idle', false);
  assert.notEqual(desktop.pickQuote('idle', false), line);
  desktop.refreshQuotas();
  assert.equal(JSON.parse(readFileSync(refreshFile, 'utf8')).requestedAt, now);
  writeQuota(0.5, { quotaUpdatedAt: now + 10_000 });
  assert.equal(desktop.snapshot(false).quota.available, false);
  writeQuota(0.5);
  now += quotaSnapshotMaxAgeMs;
  assert.equal(desktop.snapshot(false).quota.available, false);
  assert.equal(desktop.snapshot(false).primaryPool, undefined);
});

test('desktop quota report lists only measured shared windows, with rounded percentages', () => {
  const resetTime = '2026-12-06T14:56:00Z';
  const quota = (windows = {}) => ({ available: true, windows });
  const complete = quota({
    geminiWeekly: { fraction: 0.929, resetTime },
    gemini5h: { fraction: 0.959, resetTime },
    claudeWeekly: { fraction: 0.639, resetTime },
    claude5h: { fraction: 1, resetTime }
  });
  assert.deepEqual(formatQuotaReport(complete), [
    { id: 'gemini:weekly', name: 'Gemini · Weekly', fraction: 0.929, resetTime, percentage: '93%' },
    { id: 'gemini:5h', name: 'Gemini · 5h', fraction: 0.959, resetTime, percentage: '96%' },
    { id: 'claude:weekly', name: 'Claude / GPT · Weekly', fraction: 0.639, resetTime, percentage: '64%' },
    { id: 'claude:5h', name: 'Claude / GPT · 5h', fraction: 1, resetTime, percentage: '100%' }
  ]);
  assert.deepEqual(formatQuotaReport(quota({
    geminiWeekly: { fraction: NaN, resetTime }, claudeWeekly: { fraction: 0, resetTime }
  })), [{ id: 'claude:weekly', name: 'Claude / GPT · Weekly', fraction: 0, resetTime, percentage: '0%' }]);
  assert.deepEqual(formatQuotaReport(quota()), []);
  assert.deepEqual(formatQuotaReport(emptyQuota), []);
  assert.deepEqual(quotaPool(complete, 'gemini:5h'), { name: 'Gemini · 5h', fraction: 0.959, resetTime });
  assert.deepEqual(quotaPool(complete, 'gemini:weekly'), { name: 'Gemini · Weekly', fraction: 0.929, resetTime });
  assert.deepEqual(quotaPool(complete, 'claude:weekly'), { name: 'Claude / GPT · Weekly', fraction: 0.639, resetTime });
  assert.deepEqual(quotaPool(complete, 'claude:5h'), { name: 'Claude / GPT · 5h', fraction: 1, resetTime });
  assert.equal(quotaPool(quota({ gemini5h: complete.windows.gemini5h }), 'gemini:weekly'), undefined);
  assert.equal(quotaPool(emptyQuota, 'gemini:5h'), undefined);
});

test('desktop quota steps alert once per crossed bucket and rearm after a refill', () => {
  let resetTime = '2026-12-06T14:00:00Z';
  let baseline;
  const sample = (fraction, name = 'Gemini 5h') => {
    const step = trackQuotaStep(baseline, fraction === undefined ? undefined : { fraction, name, resetTime });
    baseline = step.baseline;
    return formatQuotaAlert('en', step.alert);
  };
  assert.equal(sample(0.82), undefined);
  assert.equal(sample(0.8), undefined);
  assert.equal(sample(0.79), 'Gemini 5h · 79%');
  assert.equal(sample(0.7), undefined);
  assert.equal(sample(0.81), undefined);
  assert.equal(sample(0.79), undefined, 'an uptick within the same cycle cannot repeat a step');
  assert.equal(sample(undefined), undefined);
  assert.equal(sample(0.49), 'Gemini 5h · 49%');
  assert.equal(sample(0.48), undefined);
  resetTime = '2026-12-06T16:00:00Z';
  assert.equal(sample(0.92), undefined);
  assert.equal(sample(0.7), 'Gemini 5h · 70%');
  assert.equal(sample(0.2, 'Claude'), undefined, 'switching pools starts a baseline');
  assert.equal(sample(0.19, 'Claude'), 'Claude · 19%');

  resetTime = null;
  assert.equal(sample(0.82), undefined);
  assert.equal(sample(0.79), 'Gemini 5h · 79%');
  assert.equal(sample(0.81), undefined);
  assert.equal(sample(0.79), undefined);
  assert.equal(sample(0.95), undefined);
  assert.equal(sample(0.79), 'Gemini 5h · 79%');
});

test('installer copies plugin and desktop sources without Electron dependencies', t => {
  const { runtime } = bridge(t);
  const result = spawnSync(process.execPath, [join(root, 'scripts/install.mjs')], {
    env: { ...process.env, HOME: runtime, USERPROFILE: runtime, GEMINI_CHAN_DATA_DIR: runtime },
    encoding: 'utf8', timeout: 5000
  });
  assert.ifError(result.error);
  assert.equal(result.status, 0, result.stderr);
  const installed = join(runtime, '.gemini/config/plugins/gemini-chan');
  assert.ok(existsSync(join(installed, 'plugin.json')));
  assert.equal(existsSync(join(installed, 'unified-config.json')), false);
  assert.ok(existsSync(join(installed, 'assets/logo.png')));
  assert.ok(existsSync(join(installed, 'desktop/main.mjs')));
  assert.ok(existsSync(join(installed, 'scripts/context-engine.mjs')));
  assert.ok(existsSync(join(installed, 'scripts/context-display.mjs')));
  assert.deepEqual(readFileSync(join(installed, 'README.vi.md')), readFileSync(join(root, 'README.vi.md')));
  for (const file of ['x-demo-54s.webp', 'states-showcase.png']) {
    const relative = join('docs', 'images', file);
    assert.deepEqual(readFileSync(join(installed, relative)), readFileSync(join(root, relative)));
  }
  assert.equal(existsSync(join(installed, 'desktop/node_modules')), false);
  assert.deepEqual(readdirSync(join(installed, 'assets/videos')), readdirSync(join(root, 'assets/videos')));
  const registration = readJson(join(runtime, 'desktop-launcher.json'));
  assert.equal(registration.desktopDir, join(root, 'desktop'));
  assert.ok(Number.isSafeInteger(registration.updatedAt));
  assert.equal(readFileSync(join(runtime, 'node-path'), 'utf8').trim(), process.execPath);
  if (process.platform !== 'win32') {
    const bin = join(installed, 'fake-bin');
    mkdirSync(bin);
    const nvm = join(runtime, 'nvm');
    const nvmBin = join(nvm, 'versions', 'node', process.version, 'bin');
    mkdirSync(nvmBin, { recursive: true });
    symlinkSync(process.execPath, join(nvmBin, 'node'));
    for (const [path, version, savedNode, conversationId] of [
      ['/nonexistent', '26', process.execPath, 'missing-node'],
      [bin, '18', process.execPath, 'old-node'],
      ['/nonexistent', '26', 'fake-bin/node', 'relative-node']
    ]) {
      writeFileSync(join(bin, 'node'), '#!/bin/sh\n[ "$1" = --version ] || exit 99\nprintf "v%s.0.0\\n" ' + version + '\n', { mode: 0o700 });
      writeFileSync(join(runtime, 'node-path'), savedNode + '\n');
      const hook = spawnSync(join(installed, 'scripts/run-hook.sh'), [], {
        cwd: installed, env: { ...process.env, PATH: path, NVM_DIR: nvm, GEMINI_CHAN_DATA_DIR: runtime },
        input: JSON.stringify({ hookEventName: 'PreInvocation', conversationId }), encoding: 'utf8'
      });
      assert.ifError(hook.error);
      assert.deepEqual([hook.status, hook.stdout, hook.stderr], [0, '', ''], conversationId);
      assert.equal(readJson(join(runtime, 'state.json')).sessions[conversationId].state, 'thinking');
    }
  }

  const nativeRuntime = join(runtime, 'native-only');
  const native = spawnSync(process.execPath, [join(installed, 'scripts/install.mjs')], {
    env: { ...process.env, HOME: runtime, USERPROFILE: runtime, GEMINI_CHAN_DATA_DIR: nativeRuntime },
    encoding: 'utf8', timeout: 5000
  });
  assert.ifError(native.error);
  assert.equal(native.status, 0, native.stderr);
  assert.equal(existsSync(join(nativeRuntime, 'desktop-launcher.json')), false);
});

test('install.mjs auto-merges into existing T3 Code configs, stays silent without ~/.t3, and start-desktop CLI manages lifecycle', async t => {
  const { runtime } = bridge(t);
  const cleanHome = join(runtime, 'clean-home'), cleanOut = [], cleanErr = [];
  assert.equal(installPlugin({
    argv: [], home: cleanHome, env: {}, runtimeDir: join(runtime, 'clean-rt'),
    launcherPath: join(runtime, 'clean-launch.json'), stdout: { write: s => cleanOut.push(s) }, stderr: { write: s => cleanErr.push(s) }
  }), 0, cleanErr.join(''));
  assert.deepEqual(cleanErr, []);
  assert.equal(existsSync(join(cleanHome, '.t3')), false);
  assert.match(cleanOut.join(''), /Restart Antigravity and open Gemini-chan in the side panel/);

  const home = join(runtime, 'home');
  const t3ConfigA = join(home, '.t3/userdata/providers/antigravity/prov-a/config');
  const t3ConfigB = join(home, '.t3/userdata/providers/antigravity/prov-b/config');
  const customConfig = join(runtime, 'custom-acp/config');
  mkdirSync(t3ConfigA, { recursive: true });
  mkdirSync(join(home, '.t3/userdata/providers/antigravity/prov-b/antigravity-acp'), { recursive: true });
  mkdirSync(customConfig, { recursive: true });

  const pluginsRoot = join(home, '.gemini/config/plugins');
  writeJson(join(t3ConfigA, 'plugins.json'), {
    inherits: [{ path: '/shared/plugins.json' }],
    entries: [{ path: '/other' }, { path: pluginsRoot, include_only: ['other'], exclude: ['gemini-chan', 'blocked'] }]
  });

  assert.deepEqual(parseInstallArgs([]), { registerConfigs: [], t3Code: 'auto', help: false });
  assert.deepEqual(discoverT3CodeConfigDirs({ home, env: {} }), [t3ConfigA, t3ConfigB]);
  assert.equal(installPlugin({
    argv: ['--no-t3-code'], home, env: {}, runtimeDir: join(runtime, 'rt'), launcherPath: join(runtime, 'l.json'),
    stdout: { write() {} }, stderr: { write() {} }
  }), 0);
  assert.equal(existsSync(join(t3ConfigB, 'plugins.json')), false);

  assert.equal(installPlugin({
    argv: [`--register-config=${customConfig}`], home, env: {}, runtimeDir: join(runtime, 'rt'),
    launcherPath: join(runtime, 'l.json'), stdout: { write() {} }, stderr: { write() {} }
  }), 0);
  assert.deepEqual(readJson(join(t3ConfigA, 'plugins.json')).entries[1], {
    path: pluginsRoot, include_only: ['other', 'gemini-chan'], exclude: ['blocked']
  });
  for (const dir of [t3ConfigB, customConfig]) {
    assert.deepEqual(readJson(join(dir, 'plugins.json')), { entries: [{ path: pluginsRoot, include_only: ['gemini-chan'] }] });
  }
  registerPluginInConfig(t3ConfigB, pluginsRoot, { home });
  assert.equal(readJson(join(t3ConfigB, 'plugins.json')).entries.length, 1);

  const configPath = join(runtime, 'unified-config.json');
  setUnifiedConfig({ showPet: false, showQuotaRing: false, showContextRing: false }, configPath);
  let running = false, out = [], err = [];
  const io = {
    configPath, stdout: { write: s => out.push(s) }, stderr: { write: s => err.push(s) },
    controller: {
      status: () => ({ available: true, running }),
      ensureRunning: async () => ({ available: true, running: (running = true) }),
      ensureStopped: async () => ({ available: true, running: (running = false) }),
      toggle: async () => ({ available: true, running: (running = !running) })
    }
  };
  assert.deepEqual(parseDesktopCliArgs(['status', '--json']), { action: 'status', json: true, help: false });
  assert.equal(await runDesktopCli(['start', '--json'], io), 0);
  assert.equal(JSON.parse(out.at(-1)).running, true);
  assert.ok(desktopMask(readUnifiedConfig(configPath)) > 0);
  assert.equal(await runDesktopCli(['stop'], io), 0);
  assert.match(out.at(-1), /stopped/i);
});

test('desktop toggle probes PID liveness, launches once and requests a clean quit', async t => {
  const { runtime } = bridge(t);
  const previousNodeOptions = process.env.NODE_OPTIONS;
  const previousSentinel = process.env.GC_TEST_HOST_SENTINEL;
  process.env.NODE_OPTIONS = '--no-warnings';
  process.env.GC_TEST_HOST_SENTINEL = 'private fixture';
  t.after(() => {
    if (previousNodeOptions === undefined) delete process.env.NODE_OPTIONS;
    else process.env.NODE_OPTIONS = previousNodeOptions;
    if (previousSentinel === undefined) delete process.env.GC_TEST_HOST_SENTINEL;
    else process.env.GC_TEST_HOST_SENTINEL = previousSentinel;
  });
  const paths = {
    launcherPath: join(runtime, 'desktop-launcher.json'),
    pidPath: join(runtime, 'desktop-pet.pid'),
    quitPath: join(runtime, 'desktop-pet-quit.json')
  };
  const desktop = join(runtime, 'desktop with spaces');
  const modules = join(desktop, 'node_modules');
  const electron = join(modules, 'electron');
  mkdirSync(join(modules, '.bin'), { recursive: true });
  mkdirSync(join(electron, 'dist'), { recursive: true });
  const instance = { pid: 321, startedAt: 42, heartbeatAt: Date.now() };
  let running = false;
  let launches = 0;
  const signal = (pid, kind) => {
    assert.equal(pid, instance.pid);
    assert.equal(kind, 0);
    if (!running) throw Object.assign(new Error('dead'), { code: 'ESRCH' });
  };
  const controller = createDesktopController(join(runtime, 'missing'), {
    ...paths, runtimeDir: join(runtime, 'desktop-runtime'), platform: 'win32', signal,
    async wait() {
      assert.deepEqual(readJson(paths.quitPath), instance);
      clearDesktopRecord(paths.pidPath, instance);
      running = false;
    },
    launch(file, args, options) {
      launches++;
      assert.equal(file, join(electron, 'dist', 'electron.exe'));
      assert.deepEqual(args, ['.']);
      assert.equal(options.cwd, desktop);
      assert.equal(options.detached, true);
      assert.equal(options.stdio, 'ignore');
      assert.equal(options.env.NODE_OPTIONS, undefined);
      assert.equal(options.env.GC_TEST_HOST_SENTINEL, undefined);
      assert.ok(options.env.GEMINI_CHAN_DATA_DIR);
      assert.equal(process.env.NODE_OPTIONS, '--no-warnings');
      const child = new EventEmitter();
      child.unref = () => {};
      running = true;
      writeJson(paths.pidPath, instance);
      return child;
    }
  });
  writeJson(paths.pidPath, instance);
  assert.equal(liveDesktopInstance(paths.pidPath, signal), null);
  assert.equal(existsSync(paths.pidPath), false);
  writeJson(paths.pidPath, { ...instance, pid: -1 });
  assert.equal(liveDesktopInstance(paths.pidPath, () => assert.fail('Invalid PID was probed')), null);
  const missing = await controller.toggle();
  assert.equal(missing.available, false);
  assert.equal(missing.running, false);
  assert.match(missing.setupCommand, /^node '.*setup-desktop\.mjs'$/);
  writeJson(paths.launcherPath, { desktopDir: desktop });
  writeJson(join(desktop, 'package.json'), {});
  writeFileSync(join(modules, '.bin', 'electron.cmd'), '');
  writeFileSync(join(electron, 'path.txt'), 'electron.exe');
  assert.equal(electronExecutable(desktop, 'win32'), undefined);
  writeFileSync(join(electron, 'dist', 'electron.exe'), '');
  writeFileSync(join(modules, '.bin', 'electron'), '');
  writeFileSync(join(electron, 'path.txt'), 'electron');
  const linuxExecutable = join(electron, 'dist', 'electron');
  writeFileSync(linuxExecutable, '');
  chmodSync(linuxExecutable, 0o755);
  assert.equal(electronExecutable(desktop, 'linux'), linuxExecutable);
  writeFileSync(join(electron, 'path.txt'), 'electron.exe');
  running = true; // The PID exists, but the previous plugin instance's heartbeat is stale.
  writeJson(paths.pidPath, { ...instance, heartbeatAt: Date.now() - 60_000 });
  assert.equal(liveDesktopInstance(paths.pidPath, signal), null);
  assert.equal(controller.status().running, false);
  const starting = controller.toggle();
  assert.equal(controller.toggle(), starting);
  assert.deepEqual(await starting, { available: true, running: true });
  assert.equal(launches, 1);
  assert.deepEqual(controller.status(), { available: true, running: true });
  clearDesktopRecord(paths.pidPath, { ...instance, startedAt: 43 });
  assert.deepEqual(readJson(paths.pidPath), instance);
  assert.deepEqual(await controller.toggle(), { available: true, running: false });
  assert.equal(existsSync(paths.quitPath), false);
  assert.equal(existsSync(paths.pidPath), false);
  const transitions = await Promise.all([
    controller.ensureRunning(), controller.ensureRunning(), controller.ensureStopped(), controller.ensureRunning()
  ]);
  assert.deepEqual(transitions.map(result => result.running), [true, true, false, true]);
  assert.equal(launches, 3);

  clearDesktopRecord(paths.pidPath, instance);
  const launchFailure = Object.assign(new Error('spawn EACCES'), { code: 'EACCES' });
  const reported = [];
  const failing = createDesktopController(desktop, {
    ...paths, runtimeDir: join(runtime, 'desktop-runtime'), platform: 'win32', signal,
    onError: (message, error) => reported.push([message, error]),
    wait: async () => {},
    launch() {
      const child = new EventEmitter();
      child.unref = () => {};
      queueMicrotask(() => child.emit('error', launchFailure));
      return child;
    }
  });
  const failed = await failing.toggle();
  assert.equal(failed.running, false);
  assert.match(failed.hint, /Could not start the desktop pet/);
  assert.deepEqual(reported, [['Could not start desktop pet', launchFailure]]);
});

test('desktop menu and registration use the same global visibility shortcut', () => {
  const main = readFileSync(join(root, 'desktop/main.mjs'), 'utf8');
  assert.match(main, /const visibilityShortcut = 'CommandOrControl\+Shift\+G'/);
  assert.match(main, /'Show Desktop Window' : 'Hide Desktop Window'\),\s*accelerator: visibilityShortcut, click: toggleVisibility/);
  assert.match(main, /if \(!globalShortcut\.register\(visibilityShortcut, toggleVisibility\)\) \{\s*console\.warn/);
  assert.match(main, /app\.on\('before-quit', \(\) => \{\s*exiting = true;\s*globalShortcut\.unregisterAll\(\)/);
  assert.doesNotMatch(main, /setLoginItemSettings/);
});

test('hook lifecycle preserves work through the invocation and ends with six seconds of Done', t => {
  const hook = bridge(t);
  const welcome = hook('SessionStart');
  assert.equal(welcome.state, 'wave');
  assert.equal(welcome.welcome, true);
  assert.equal(hook('PreInvocation').state, 'thinking');
  const call = { toolCall: { id: 'edit', name: 'edit_file', args: { text: 'private-file-content' } } };
  const editing = hook('PreToolUse', call);
  assert.equal(editing.state, 'coding');
  assert.equal(editing.tool, 'edit_file');
  assert.doesNotMatch(JSON.stringify(editing), /private-file-content/);
  assert.equal(hook('PostToolUse', call).state, 'coding');
  assert.equal(hook('PostInvocation').state, 'coding');
  const done = hook('Stop', { terminationReason: 'NO_TOOL_CALL' });
  assert.equal(done.state, 'done');
  assert.equal(done.until - done.updatedAt, 6000);
  assert.deepEqual(hook('UnknownEvent'), done);
  assert.deepEqual(hook('PreToolUse', {}, '{invalid'), done);
});

test('tool groups include edits, reads, searches, shell, browser and subagents', t => {
  const hook = bridge(t);
  const examples = {
    coding: ['write_file', 'edit_file', 'apply_edits', 'fast_apply_edits', 'CORTEX_STEP_TYPE_APPLY_PATCH', 'replace_file_content', 'multi_replace_file_content', 'create_file', 'client:default_api:editor/write-file'],
    reading: ['read_file', 'view_file', 'quick_outline', 'read_slices', 'list_dir', 'webfetch', 'browser_open', 'view_code_item', 'lookup_skills', 'get_skill_resources', 'mcp:team.example/alpha:cortex_step_type_read_file'],
    searching: ['search_web', 'batch_search', 'grep_search', 'find_files', 'glob', 'query_index', 'call_mcp_tool', 'mcp:docs:default_api:search/index'],
    wrench: ['run_command', 'run_checks', 'command_status', 'send_command_input', 'client:default_api:exec_command', 'shellCommand', 'terminalExec'],
    thinking: ['invoke_subagent', 'generate_image', 'set_task_status', 'client:write file', 'write' + 'a'.repeat(156)]
  };
  for (const [state, tools] of Object.entries(examples)) {
    for (const name of tools) {
      assert.equal(hook('PreToolUse', { conversationId: name, toolCall: { name } }).state, state, name);
    }
  }
});

test('rapid tool calls preserve their individual work poses', t => {
  const hook = bridge(t);
  for (const [name, state] of [['search_index', 'searching'], ['run_command', 'wrench'],
    ['read_url', 'reading'], ['search_web', 'searching'], ['edit_file', 'coding']]) {
    const fields = { toolCall: { name } };
    assert.equal(hook('PreToolUse', fields).state, state);
    assert.equal(hook('PostToolUse', fields).state, state);
  }
  const stopped = hook('Stop');
  assert.equal(stopped.state, 'spin');
  assert.equal(stopped.turnToolCount, 5);
  assert.equal(stopped.turnId, null);
});

test('failed tools and canceled turns publish a bounded error reaction', t => {
  const hook = bridge(t);
  const toolCall = { name: 'run_command' };
  const failed = hook('PostToolUse', { toolCall, error: 'exit status 1 with private data' });
  assert.equal(failed.state, 'error');
  assert.equal(failed.resumeState, 'wrench');
  assert.equal(failed.errorTool, 'run_command');
  assert.equal(failed.errorUntil - failed.updatedAt, 3200);
  assert.doesNotMatch(JSON.stringify(failed), /private data/);
  assert.equal(failed.recoveryUntil - failed.errorUntil, workPoseMs);
  assert.equal(hook('PreInvocation').errorUntil, failed.errorUntil);
  const again = hook('PostToolUse', { toolCall, exitCode: 2 });
  assert.equal(again.state, 'error');
  const search = { toolCall: { name: 'search_web' } };
  const retry = hook('PreToolUse', search);
  assert.equal(retry.state, 'searching');
  assert.equal(retry.turnId, failed.turnId);
  assert.equal(retry.recoveryUntil, again.recoveryUntil);
  assert.equal(hook('PostToolUse', search).recoveryUntil, again.recoveryUntil);
  assert.equal(hook('PreInvocation').state, 'searching');

  hook.seed({ ...retry, errorUntil: Date.now() - 2, recoveryUntil: Date.now() - 1 });
  const healthy = hook('PostToolUse', search);
  assert.equal(healthy.state, 'searching');
  assert.equal(healthy.turnId, failed.turnId);
  assert.equal(healthy.errorUntil, null);
  assert.equal(healthy.recoveryUntil, null);
  for (const terminationReason of ['USER_CANCELED', 'ERROR', 'MAX_INVOCATIONS']) {
    const stopped = hook('Stop', { terminationReason });
    assert.equal(stopped.state, 'error');
    assert.equal(stopped.resumeState, 'idle');
    assert.equal(stopped.recoveryUntil, null);
  }
  assert.equal(hook('PreToolUse', { toolCall }).state, 'wrench');
});

const early = '2026-12-06T14:21:30.000Z';
const late = '2026-12-06T18:21:30.000Z';
const usageBucket = (id, remaining_fraction, reset_time = early, extra = {}) => ({
  id, remaining_fraction, reset_time, ...extra
});
const usagePayload = (...groups) => ({
  status: 'SUCCESS',
  command: {
    name: 'usage',
    data: { groups }
  }
});

test('quota parses canonical agy usage --json buckets, normalizes epoch-zero reset times, skips disabled buckets, and keeps limiting windows', () => {
  const quota = parseQuota(usagePayload(
    {
      name: 'Gemini Models',
      buckets: [
        usageBucket('gemini-weekly', 0.929, late),
        usageBucket('gemini-5h', 0.81, late),
        usageBucket('gemini-5h', 0.24, early),
        usageBucket('gemini-5h', 0, early, { disabled: true })
      ]
    },
    {
      name: 'Claude and GPT models',
      buckets: [
        usageBucket('3p-weekly', 0.639, late),
        usageBucket('3p-5h', 1, '1970-01-01T00:00:00Z')
      ]
    },
    {
      name: 'Other',
      buckets: [usageBucket('gemini-argon-wtu-weekly', 0.12, early)]
    }
  ));
  assert.equal(quota.available, true);
  assert.equal('plan' in quota, false);
  assert.deepEqual(quota.windows, {
    geminiWeekly: { fraction: 0.929, resetTime: late },
    gemini5h: { fraction: 0.24, resetTime: early },
    claudeWeekly: { fraction: 0.639, resetTime: late },
    claude5h: { fraction: 1, resetTime: null }
  });
  assert.equal(quotaPool(quota, 'gemini:5h').fraction, 0.24);
  assert.equal(quotaPool(quota, 'gemini:weekly').fraction, 0.929);
  assert.equal(quotaPool(quota, 'claude:5h').resetTime, null);
  assert.equal(quotaPool(quota, 'claude:weekly').fraction, 0.639);
  assert.equal(quotaPool(quota, 'other:5h'), undefined);
});

test('quota rejects non-usage payloads, failed CLI statuses, disabled-only groups, and out-of-range fractions', () => {
  assert.deepEqual(parseQuota(null), emptyQuota);
  assert.deepEqual(parseQuota({ status: 'ERROR', command: { name: 'usage', data: { groups: [{ buckets: [usageBucket('gemini-5h', 0.5)] }] } } }), emptyQuota);
  assert.deepEqual(parseQuota({ status: 'SUCCESS', command: { name: 'other', data: { groups: [{ buckets: [usageBucket('gemini-5h', 0.5)] }] } } }), emptyQuota);
  assert.deepEqual(parseQuota(usagePayload({ buckets: [usageBucket('gemini-5h', 1.2), usageBucket('3p-5h', -0.1), usageBucket('gemini-weekly', undefined), usageBucket('gemini-5h', 0, early, { disabled: true })] })), emptyQuota);
  const zeroQuota = parseQuota(usagePayload({ buckets: [usageBucket('gemini-5h', 0, 'invalid')] }));
  assert.deepEqual(zeroQuota, {
    available: true,
    windows: { gemini5h: { fraction: 0, resetTime: null } }
  });
});

test('sidecar hydrates cached quota, retains fresh readings on transient CLI failure, queues trailing refreshes, and refreshes on Stop hooks', t => {
  runSidecarTest(t, `
    const { setTimeout: delay } = await import('node:timers/promises');
    const { spawnSync } = await import('node:child_process');
    const { hookStatePath, quotaSnapshotPath } = await import('./scripts/runtime-paths.mjs');
    function hook(hookEventName, conversationId, fields = {}) {
      const result = spawnSync(process.execPath, ['scripts/hook-bridge.mjs'], {
        input: JSON.stringify({ hookEventName, conversationId, ...fields }), encoding: 'utf8'
      });
      assert.equal(result.status, 0, result.stderr);
      return readJson(hookStatePath);
    }
    const { quotaSnapshotMaxAgeMs } = await import('./sidecars/gemini_chan/quota.mjs');
    const state = routes.get('GET /api/state');
    const refresh = routes.get('POST /api/quota/refresh');

    // Startup hydration retained the <20m cached reading even though the startup CLI call returned unavailable
    await delay(10);
    assert.equal(globalThis.quotaCalls, 1);
    assert.equal(state().quota.available, true);
    assert.equal(state().quota.groups[0].rows[1].percentage, '20%');

    // Sleep/expiry past quotaSnapshotMaxAgeMs drops stale quota immediately and repeated failed refreshes never resurrect it
    globalThis.advanceClock = quotaSnapshotMaxAgeMs + 1000;
    assert.equal(state().quota.available, false);
    assert.equal((await refresh({})).quota.available, false);
    assert.equal((await refresh({})).quota.available, false);
    assert.equal(readJson(quotaSnapshotPath).quota.available, false);

    // In-flight refresh queues a trailing pass when another refresh arrives mid-flight, and triggers reset_hype on refill
    let releaseFirst;
    const firstGate = new Promise(resolve => { releaseFirst = resolve; });
    const readings = [
      async () => { await firstGate; return { available: true, windows: { gemini5h: { fraction: 0.18, resetTime: null } } }; },
      async () => ({ available: true, windows: { gemini5h: { fraction: 0.96, resetTime: null } } })
    ];
    globalThis.mockQuota = () => {
      globalThis.quotaCalls++;
      return readings.shift()();
    };
    const first = refresh({});
    await delay(5);
    const trailing = refresh({});
    releaseFirst();
    const afterTrailing = await trailing;
    await first;
    assert.equal(globalThis.quotaCalls, 5);
    assert.equal(afterTrailing.quota.groups[0].rows[1].percentage, '96%');
    assert.equal(afterTrailing.state, 'reset_hype');
    assert.equal(readJson(quotaSnapshotPath).quota.windows.gemini5h.fraction, 0.96);

    globalThis.mockQuota = async () => {
      globalThis.quotaCalls++;
      return { available: true, windows: { gemini5h: { fraction: 0.88, resetTime: null } } };
    };
    const error = hook('PostToolUse', 'chat-1', { exitCode: 1 });
    assert.equal(error.sessions['chat-1'].state, 'error');
    assert.equal(error.lastStopEvent.id, 'seeded-stop');
    await delay(650);
    assert.equal(globalThis.quotaCalls, 5);

    const stopped = hook('Stop', 'chat-1', { terminationReason: 'ERROR' });
    assert.equal(stopped.sessions['chat-1'].state, 'error');
    assert.equal(stopped.lastStopEvent.conversationId, 'chat-1');
    assert.equal(stopped.lastStopEvent.id, stopped.sessions['chat-1'].eventId);
    assert.equal(stopped.lastStopEvent.at, stopped.sessions['chat-1'].updatedAt);
    const switched = hook('PreInvocation', 'chat-2');
    assert.equal(switched.latestConversationId, 'chat-2');
    assert.deepEqual(switched.lastStopEvent, stopped.lastStopEvent);
    await delay(650);
    assert.equal(globalThis.quotaCalls, 6);
    assert.equal(state().quota.groups[0].rows[1].percentage, '88%');

    hook('PreToolUse', 'chat-2');
    await delay(650);
    assert.equal(globalThis.quotaCalls, 6);
    const nextStop = hook('Stop', 'chat-2');
    assert.notEqual(nextStop.lastStopEvent.id, stopped.lastStopEvent.id);
    await delay(650);
    assert.equal(globalThis.quotaCalls, 7);
  `, {
    controlledClock: true,
    beforeImport: `
      const { join } = await import('node:path');
      writeJson(join(process.env.GEMINI_CHAN_DATA_DIR, 'quota-snapshot.json'), {
        quota: { available: true, windows: { gemini5h: { fraction: 0.2, resetTime: null } } },
        quotaUpdatedAt: Date.now() - 1000,
        updatedAt: Date.now() - 1000
      });
      writeJson(join(process.env.GEMINI_CHAN_DATA_DIR, 'state.json'), {
        latestConversationId: 'chat-1',
        lastStopEvent: { id: 'seeded-stop', at: Date.now(), conversationId: 'chat-1' },
        sessions: { 'chat-1': { conversationId: 'chat-1', event: 'Stop', eventId: 'seeded-stop', state: 'done', updatedAt: Date.now() } }
      });
      globalThis.quotaCalls = 0;
      globalThis.mockQuota = async () => {
        globalThis.quotaCalls++;
        return { available: false, windows: {} };
      };
    `
  });
});

test('quota snapshots write changes while stopped and keep heartbeats while Electron runs', t => {
  runSidecarTest(t, `
    const { hookStatePath, quotaSnapshotPath } = await import('./scripts/runtime-paths.mjs');
    const refresh = routes.get('POST /api/quota/refresh');
    const toggle = routes.get('POST /api/desktop-pet/toggle');
    const state = routes.get('GET /api/state');
    const snapshot = () => readJson(quotaSnapshotPath);
    const tick = () => { globalThis.advanceClock += 5000; conversationHeartbeat(); };
    await refresh({});
    const initial = snapshot();
    assert.equal(state().desktopPet.running, false);
    tick();
    await refresh({});
    assert.deepEqual(snapshot(), initial);

    writeJson(hookStatePath, { state: 'wrench', event: 'PreToolUse', updatedAt: Date.now() });
    tick();
    assert.equal(snapshot().activeCount, 1);
    writeJson(hookStatePath, { state: 'done', event: 'Stop', updatedAt: Date.now() });
    tick();
    const stopped = snapshot();
    assert.equal(stopped.activeCount, 0);
    assert.ok(stopped.lastBusy > initial.lastBusy);
    tick();
    assert.deepEqual(snapshot(), stopped);

    globalThis.mockQuota = { available: true, windows: { gemini5h: { fraction: 0.19, resetTime: null } } };
    await refresh({});
    const low = snapshot();
    assert.ok(low.quotaUpdatedAt > initial.quotaUpdatedAt);
    assert.equal(low.quota.windows.gemini5h.fraction, 0.19);
    globalThis.advanceClock += 1000;
    globalThis.mockQuota = { available: true, windows: { gemini5h: { fraction: 0.95, resetTime: null } } };
    await refresh({});
    const reset = snapshot();
    assert.ok(reset.resetUntil > Date.now());
    tick();
    assert.deepEqual(snapshot(), reset);

    toggle({});
    assert.equal(state().desktopPet.running, true);
    tick();
    assert.ok(snapshot().updatedAt > reset.updatedAt);
    const heartbeat = snapshot();
    tick();
    assert.ok(snapshot().updatedAt > heartbeat.updatedAt);
    assert.deepEqual({ ...snapshot(), updatedAt: heartbeat.updatedAt }, heartbeat);
  `, {
    controlledClock: true,
    beforeImport: `
      let conversationHeartbeat;
      const schedule = globalThis.setInterval;
      globalThis.setInterval = (callback, interval, ...args) => {
        if (interval === 5000) conversationHeartbeat = callback;
        return schedule(callback, interval, ...args);
      };
    `
  });
});

test('fetchAgyQuota resolves and runs a native POSIX fixture, including failures and timeout', {
  skip: process.platform === 'win32'
}, async t => {
  const { runtime } = bridge(t);
  const fakeAgy = join(runtime, 'agy');
  const payload = JSON.stringify(usagePayload({ buckets: [usageBucket('gemini-5h', 0.75, late)] }));
  writeFileSync(fakeAgy, `#!/bin/sh
if [ "$1" = "usage" ] && [ "$2" = "--json" ]; then
  printf '%s\\n' '${payload}'
  exit 0
fi
exit 2
`, { mode: 0o755 });
  const options = { env: { PATH: runtime }, home: runtime, platform: 'linux' };
  assert.equal(resolveAgyExecutable(options), fakeAgy);
  const quota = await fetchAgyQuota(options);
  assert.equal(quota.available, true);
  assert.equal(quotaPool(quota, 'gemini:5h').fraction, 0.75);

  writeFileSync(fakeAgy, '#!/bin/sh\nexit 1\n', { mode: 0o755 });
  assert.deepEqual(await fetchAgyQuota({ executable: fakeAgy }), emptyQuota);

  writeFileSync(fakeAgy, '#!/bin/sh\nsleep 2\n', { mode: 0o755 });
  assert.deepEqual(await fetchAgyQuota({ executable: fakeAgy, timeoutMs: 80 }), emptyQuota);
});

test('quota executable lookup uses target-platform path syntax on any test host', () => {
  const result = spawnSync(process.execPath, ['--input-type=module', '--eval', String.raw`
    import assert from 'node:assert/strict';
    import fs from 'node:fs';
    import { syncBuiltinESMExports } from 'node:module';
    const candidates = [];
    let installed;
    fs.statSync = path => {
      candidates.push(path);
      return { isFile: () => path === installed };
    };
    fs.accessSync = path => assert.equal(path, installed);
    syncBuiltinESMExports();
    const { resolveAgyExecutable } = await import('./sidecars/gemini_chan/quota-client.mjs');
    installed = 'C:\\Local App Data\\agy\\bin\\agy.exe';
    const env = { LOCALAPPDATA: 'C:\\Local App Data', Path: 'relative;/rooted;C:drive-relative;"D:/Tools";"\\\\server\\share\\bin"' };
    assert.equal(resolveAgyExecutable({ env, home: 'C:/Users/demo', platform: 'win32' }), installed);
    assert.deepEqual(candidates.splice(0), [installed]);
    installed = '\\\\server\\share\\bin\\agy.exe';
    assert.equal(resolveAgyExecutable({ env, home: 'C:/Users/demo', platform: 'win32' }), installed);
    assert.deepEqual(candidates.splice(0), ['C:\\Local App Data\\agy\\bin\\agy.exe',
      'C:\\Users\\demo\\AppData\\Local\\agy\\bin\\agy.exe', 'D:\\Tools\\agy.exe', installed]);
    installed = 'C:\\Users\\demo\\.gemini\\bin\\agy.exe';
    assert.equal(resolveAgyExecutable({ env, home: 'C:/Users/demo', platform: 'win32' }), installed);
    assert.deepEqual(candidates.splice(0), ['C:\\Local App Data\\agy\\bin\\agy.exe',
      'C:\\Users\\demo\\AppData\\Local\\agy\\bin\\agy.exe', 'D:\\Tools\\agy.exe',
      '\\\\server\\share\\bin\\agy.exe', installed]);
    installed = '/opt/bin/agy';
    for (const platform of ['darwin', 'linux']) {
      assert.equal(resolveAgyExecutable({ env: { PATH: 'relative:/opt/bin' }, home: '/home/demo', platform }), installed);
      assert.deepEqual(candidates.splice(0), ['/home/demo/.local/bin/agy', installed]);
    }
  `], { cwd: root, encoding: 'utf8' });
  assert.ifError(result.error);
  assert.equal(result.status, 0, result.stderr);
});

test('quota forwards stderr from execFile and retries the legacy CLI with target-specific PATH', () => {
  const result = spawnSync(process.execPath, ['--input-type=module', '--eval', String.raw`
    import assert from 'node:assert/strict';
    import childProcess from 'node:child_process';
    import { syncBuiltinESMExports } from 'node:module';
    const calls = [];
    childProcess.execFile = (command, args, options, callback) => {
      calls.push([command, args, options.env.PATH]);
      queueMicrotask(() => args[0] === 'usage'
        ? callback(Object.assign(new Error('CLI failed'), { code: 2 }), '', 'unexpected argument "usage"')
        : callback(null, ${JSON.stringify(JSON.stringify(usagePayload({ buckets: [usageBucket('gemini-5h', 0.75, late)] })))}, ''));
      return {};
    };
    syncBuiltinESMExports();
    const { fetchAgyQuota } = await import('./sidecars/gemini_chan/quota-client.mjs');
    const { emptyQuota, quotaPool } = await import('./sidecars/gemini_chan/quota.mjs');
    const cases = [
      ['win32', 'C:/Program Files/agy/agy.exe', { Path: '"D:/Tools";relative;/rooted' }, 'D:/Tools;C:/Program Files/agy'],
      ['linux', '/opt/agy/agy', { PATH: 'relative:/usr/bin' }, '/usr/bin:/opt/agy'],
      ['darwin', '/opt/agy/agy', { PATH: '/usr/bin:relative' }, '/usr/bin:/opt/agy']
    ];
    for (const [platform, executable, env, path] of cases) {
      const quota = await fetchAgyQuota({ platform, executable, env });
      assert.equal(quota.available, true);
      assert.equal(quotaPool(quota, 'gemini:5h').fraction, 0.75);
      assert.deepEqual(calls.splice(0), [[executable, ['usage', '--json'], path],
        [executable, ['-p', '/usage', '--output-format', 'json'], path]]);
    }
    for (const executable of ['/rooted/agy.exe', 'C:relative/agy.exe', 'agy.exe']) {
      assert.equal(await fetchAgyQuota({ platform: 'win32', executable }), emptyQuota);
    }
    assert.equal(calls.length, 0);
  `], { cwd: root, encoding: 'utf8' });
  assert.ifError(result.error);
  assert.equal(result.status, 0, result.stderr);
});

test('agy prefers the official install, rejects relative candidates, and receives only allowed environment variables', async t => {
  const { runtime } = bridge(t);
  const windows = process.platform === 'win32';
  const name = windows ? 'agy.exe' : 'agy';
  const separator = windows ? ';' : ':';
  const officialDir = windows ? join(runtime, 'AppData', 'Local', 'agy', 'bin') : join(runtime, '.local', 'bin');
  const customDir = join(runtime, 'custom');
  for (const directory of [officialDir, customDir]) {
    mkdirSync(directory, { recursive: true });
    writeFileSync(join(directory, name), '', { mode: 0o755 });
  }

  const path = ['scripts', '.', customDir].join(separator);
  const official = join(officialDir, name);
  assert.equal(resolveAgyExecutable({ env: { PATH: path }, home: runtime }), official);
  assert.equal(resolveAgyExecutable({ env: { PATH: customDir }, home: 'relative' }), join(customDir, name));
  assert.equal(resolveAgyExecutable({
    env: { PATH: 'scripts', LOCALAPPDATA: 'relative' }, home: 'relative', platform: windows ? 'win32' : 'freebsd'
  }), undefined);

  const allowed = {
    HOME: runtime, USERPROFILE: runtime, SystemRoot: 'system',
    LANG: 'en_US.UTF-8', HTTPS_PROXY: 'http://proxy.invalid', NO_PROXY: 'localhost'
  };
  if (!windows) delete allowed.SystemRoot;
  const env = {
    ...allowed, PATH: path, ANTIGRAVITY_CSRF_TOKEN: 'test-token', ANTIGRAVITY_LS_ADDRESS: 'test-host',
    OPENAI_API_KEY: 'test-key', NODE_OPTIONS: 'test-options',
    AGY_CLI_DISABLE_AUTO_UPDATE: 'false', agy_cli_disable_auto_update: 'false'
  };
  let calls = 0;
  const runFile = async (command, args, options) => {
    calls++;
    assert.equal(command, official);
    assert.deepEqual(args, ['usage', '--json']);
    assert.deepEqual(options.env, {
      ...allowed,
      PATH: [customDir, officialDir].join(separator),
      AGY_CLI_DISABLE_AUTO_UPDATE: 'true'
    });
    return { stdout: JSON.stringify(usagePayload({ buckets: [usageBucket('gemini-5h', 0.75)] })) };
  };
  assert.equal((await fetchAgyQuota({ env, home: runtime, runFile })).available, true);
  assert.deepEqual(await fetchAgyQuota({ executable: name, env, runFile }), emptyQuota);
  assert.equal(calls, 1);

  const fallbackEnvs = [];
  const fallbackRun = async (_command, args, options) => {
    fallbackEnvs.push({ args, env: options.env });
    if (args[0] === 'usage') throw Object.assign(new Error('Unknown subcommand: usage'), { code: 2 });
    return { stdout: JSON.stringify(usagePayload({ buckets: [usageBucket('gemini-5h', 0.5)] })) };
  };
  const winQuota = await fetchAgyQuota({
    platform: 'win32',
    executable: 'C:/Program Files/agy/agy.exe',
    env: { Path: 'D:/Tools', AGY_CLI_DISABLE_AUTO_UPDATE: 'false', agy_cli_disable_auto_update: 'false' },
    runFile: fallbackRun
  });
  assert.equal(winQuota.available, true);
  assert.equal(fallbackEnvs.length, 2);
  for (const call of fallbackEnvs) {
    assert.equal(call.env.AGY_CLI_DISABLE_AUTO_UPDATE, 'true');
    assert.equal(Object.keys(call.env).filter(k => k.toUpperCase() === 'AGY_CLI_DISABLE_AUTO_UPDATE').length, 1);
  }
});

test('GUI quota lookup tries fixed POSIX fallbacks after absolute PATH entries', { skip: process.platform === 'win32' }, () => {
  const result = spawnSync(process.execPath, ['--input-type=module', '--eval', String.raw`
    import assert from 'node:assert/strict';
    import fs from 'node:fs';
    import { syncBuiltinESMExports } from 'node:module';
    const candidates = [];
    let installed = '/usr/local/bin/agy';
    fs.statSync = path => {
      candidates.push(path);
      return { isFile: () => path === installed };
    };
    fs.accessSync = path => assert.equal(path, installed);
    syncBuiltinESMExports();
    const { resolveAgyExecutable } = await import('./sidecars/gemini_chan/quota-client.mjs');
    const env = { PATH: '/usr/bin:.:relative:/bin' };
    const options = { env, home: '/example/home' };
    assert.equal(resolveAgyExecutable({ ...options, platform: 'darwin' }), installed);
    assert.deepEqual(candidates.splice(0), [
      '/example/home/.local/bin/agy', '/usr/bin/agy', '/bin/agy', '/opt/homebrew/bin/agy', '/usr/local/bin/agy'
    ]);
    assert.equal(resolveAgyExecutable({ ...options, platform: 'linux' }), installed);
    assert.deepEqual(candidates.splice(0), [
      '/example/home/.local/bin/agy', '/usr/bin/agy', '/bin/agy', '/usr/local/bin/agy'
    ]);
    installed = '/opt/homebrew/bin/agy';
    assert.equal(resolveAgyExecutable({ ...options, platform: 'darwin' }), installed);
    assert.equal(candidates.at(-1), installed);
  `], { cwd: root, encoding: 'utf8', timeout: 2000 });
  assert.ifError(result.error);
  assert.equal(result.status, 0, result.stderr);
});

test('a GUI-launched agy wrapper finds Node beside itself with a minimal PATH', { skip: process.platform === 'win32' }, async t => {
  const { runtime } = bridge(t);
  const bin = join(runtime, '.local', 'bin');
  mkdirSync(bin, { recursive: true });
  symlinkSync(process.execPath, join(bin, 'node'));
  const payload = usagePayload({ buckets: [usageBucket('gemini-5h', 0.75)] });
  writeFileSync(join(bin, 'agy'), '#!/usr/bin/env node\nconsole.log(' + JSON.stringify(JSON.stringify(payload)) + ');\n', { mode: 0o755 });
  const quota = await fetchAgyQuota({ env: { PATH: '/usr/bin:/bin:relative' }, home: runtime });
  assert.equal(quota.windows.gemini5h?.fraction, 0.75);
  const runFile = async (file, args, { env }) => {
    assert.equal(env.PATH, bin);
    return { stdout: JSON.stringify(payload) };
  };
  assert.equal((await fetchAgyQuota({ env: { PATH: bin }, home: runtime, runFile })).available, true);
});

test('quota alarms fire below 20% and only matching pools can trigger a refill', () => {
  const below = parseQuota(usagePayload({ buckets: [usageBucket('gemini-5h', 0.199)] }));
  const edge = parseQuota(usagePayload({ buckets: [usageBucket('gemini-5h', 0.2)] }));
  const almostReset = parseQuota(usagePayload({ buckets: [usageBucket('gemini-5h', 0.899)] }));
  const reset = parseQuota(usagePayload({ buckets: [usageBucket('gemini-5h', 0.9)] }));
  const otherPool = parseQuota(usagePayload({ buckets: [usageBucket('3p-5h', 1)] }));
  assert.deepEqual(quotaSignals(emptyQuota, edge), { low: false, reset: false });
  assert.deepEqual(quotaSignals(emptyQuota, below), { low: true, reset: false });
  assert.deepEqual(quotaSignals(below, almostReset), { low: false, reset: false });
  assert.deepEqual(quotaSignals(below, reset), { low: false, reset: true });
  for (const [previous, current] of [[edge, reset], [below, otherPool], [reset, reset]]) {
    assert.deepEqual(quotaSignals(previous, current), { low: false, reset: false });
  }
});

test('countdown and percentage render readable thresholds', () => {
  const now = Date.parse('2026-12-06T10:00:00.000Z');
  assert.equal(formatCountdown(early, now), 'Resets in 4h 21m');
  assert.equal(formatCountdown('2026-12-06T10:00:01.000Z', now), 'Resets in <1m');
  assert.equal(formatCountdown('2026-12-06T10:00:00.000Z', now), 'Reset due');
  assert.equal(formatCountdown(null, now), null);
  assert.equal(formatCountdown('2026-12-12T18:21:30.000Z', now), 'Resets in 6d 8h');
  assert.equal(formatPercent(0.988), '99%');
  assert.equal(formatPercent(0.145), '15%');
  assert.equal(formatPercent(1), '100%');
});

test('sidecar counts local work leases and scopes actions to the foreground conversation', t => {
  runSidecarTest(t, `
    const { hookStatePath, quotaSnapshotPath, reportVisibleConversation, updateHookState } = await import('./scripts/runtime-paths.mjs');
    const { setTimeout: delay } = await import('node:timers/promises');
    const state = routes.get('GET /api/state');
    const now = Date.now();
    function update(id, state) {
      updateHookState(id, () => ({ conversationId: id, updatedAt: now, ...state }));
    }
    update('chat-a', { event: 'PreInvocation', state: 'thinking', turnId: 'a' });
    update('chat-b', { event: 'PostToolUse', state: 'error', resumeState: 'coding', turnId: 'b' });
    update('chat-c', { event: 'Stop', state: 'done', turnId: null });
    update('chat-old', { event: 'PreInvocation', state: 'thinking', turnId: 'old', updatedAt: now - 90_001 });
    update('chat-future', { event: 'PreInvocation', state: 'thinking', turnId: 'future', updatedAt: now + 10_000 });
    update('chat-visible', { event: 'SessionStart', state: 'idle', turnId: null });
    reportVisibleConversation({ conversationId: 'chat-visible', activatedAt: now });
    await delay(650);
    assert.equal(state().activeCount, 2);
    assert.equal(state().conversationId, 'chat-visible');
    assert.equal(state().work, null);
    assert.equal(readJson(quotaSnapshotPath).activeCount, 2);

    update('chat-b', { event: 'Stop', state: 'error', resumeState: 'idle', turnId: null });
    await delay(650);
    assert.equal(state().activeCount, 1);
    update('chat-a', { event: 'Stop', state: 'done', turnId: null });
    await delay(650);
    assert.equal(state().activeCount, 0);

    // An older flat hook record can still provide a running session.
    writeJson(hookStatePath, { conversationId: 'legacy', event: 'PreToolUse', state: 'running', updatedAt: Date.now() });
    await delay(650);
    assert.equal(state().activeCount, 1);
  `);
});

const planner = (input, options = {}) => JSON.stringify({
  type: 'PLANNER_RESPONSE', input_tokens: input, ...options
});

test('API value prices each recorded model, keeps all token counts and leaves unknowns partial', () => {
  const context = parseContext([
    planner(1000, { model: 'gemini-4-neon-medium', cache_read_tokens: 4000, output_tokens: 100, thinking_tokens: 50 }),
    JSON.stringify({ type: 'CHECKPOINT', input_tokens: 999999, output_tokens: 88888 }),
    planner(2000, { model: 'Claude Sonnet 5.5 (Low)', cache_read_tokens: 500, cache_write_tokens: 300, output_tokens: 200 }),
    planner(3000, { model: 'gemini-4-hydrogen-tiered-high', output_tokens: 100 }),
    planner(1000, { model: 'gemini-4-neon-unrecognized', output_tokens: 100 }),
    planner(400, { output_tokens: 100 })
  ].join('\n'));
  const value = context.apiValue;
  assert.equal(value.unpricedCalls, 2);
  assert.equal(value.uncachedTokens, 7400);
  assert.equal(value.readTokens, 4500);
  assert.equal(value.writeTokens, 300);
  assert.equal(value.outputTokens, 600);
  assert.equal(value.totalTokens, 12800);
  assert.equal(value.hitRate, 4500 / 12200);
  assert.equal(value.costUsd, 0.01715);
  assert.equal(value.cacheReadUsd, 0.00065);
  assert.equal(value.fullInputUsd, 0.0295);
  assert.equal(value.savingsUsd, 0.01235);
});

test('API value distinguishes absent usage from recorded usage with no matched rate', () => {
  assert.equal(parseContext(JSON.stringify({ type: 'USER_INPUT', content: 'Hello' })).apiValue, null);
  const value = parseContext(planner(1000, { output_tokens: 300 })).apiValue;
  assert.equal(value.totalTokens, 1300);
  assert.equal(value.costUsd, null);
  assert.equal(value.savingsUsd, null);
});

test('Cycle merges compacted usage once and refreshes when either transcript changes', t => {
  const { runtime } = bridge(t);
  const logs = join(runtime, 'chat', '.system_generated', 'logs');
  mkdirSync(logs, { recursive: true });
  const now = Date.now();
  const row = i => planner(1000, { model: 'gemini-4-neon', step_index: i, cache_read_tokens: 2000,
    created_at: new Date(now - 10000 + i).toISOString() });
  const full = join(logs, 'transcript_full.jsonl');
  const compact = join(logs, 'transcript.jsonl');
  writeFileSync(full, [row(1), row(2)].join('\n'));
  writeFileSync(compact, [row(2), row(3)].join('\n'));
  const reader = createCycleApiValueReader({ findBrains: () => [runtime], normalizeModel: modelSlug });
  const pool = { resetTime: new Date(now + 100000).toISOString() };
  const read = etag => reader.read('gemini:weekly', pool, now, 'chat', etag);
  assert.equal(read('a').readTokens, 6000);
  assert.equal(read('a').conversations, 1);
  writeFileSync(full, [row(0), row(1), row(2)].join('\n'));
  assert.equal(read('b').totalTokens, 12000);
  writeFileSync(compact, [row(2), row(3), row(4)].join('\n'));
  assert.equal(read('c').savingsUsd, 0.0285);
  assert.equal(read('c').costUsd, 0.0165);
});

test('API value recognizes a standalone tiered suffix', () => {
  assert.equal(parseContext(planner(1000, { model: 'gemini-4-neon-tiered' })).apiValue.costUsd, 0.003);
});

test('Cycle API value scopes calls by pool reset window, model family, and active chat updates', t => {
  const root = mkdtempSync(join(tmpdir(), 'gemini-chan-cycle-'));
  t.after(() => rmSync(root, { recursive: true, force: true }));
  const now = Date.now();
  const hour = 3_600_000;
  const gemini5hReset = new Date(now + 2 * hour).toISOString();
  const claude5hReset = new Date(now + 2 * hour).toISOString();
  const geminiWeeklyReset = new Date(now + 3 * 86_400_000).toISOString();
  const claudeWeeklyReset = new Date(now + 7 * 86_400_000 - 10 * 60_000).toISOString();

  assert.equal(poolCycleWindow('gemini:5h', null, now), null);
  assert.equal(poolCycleWindow('gemini:5h', { resetTime: new Date(now - 1000).toISOString() }, now), null);
  assert.equal(poolCycleWindow('unknown:5h', { resetTime: gemini5hReset }, now), null);
  assert.equal(matchesPoolFamily('gemini-4-neon', 'gemini'), true);
  assert.equal(matchesPoolFamily('claude-opus-5-5', 'gemini'), false);
  assert.equal(matchesPoolFamily('claude-opus-5-5', 'claude'), true);
  assert.equal(matchesPoolFamily('gpt-oss-120b', 'claude'), true);

  const writeChat = (id, fileName, rows) => {
    const file = join(root, id, '.system_generated', 'logs', fileName);
    mkdirSync(dirname(file), { recursive: true });
    writeFileSync(file, rows.join('\n') + '\n');
    return file;
  };
  const chatA = writeChat('chat-a', 'transcript.jsonl', [
    planner(1000, { model: 'gemini-4-neon-medium', cache_read_tokens: 2000, output_tokens: 100, created_at: new Date(now - hour).toISOString() }),
    planner(1000, { model: 'gemini-4-neon-medium', output_tokens: 100, created_at: new Date(now - 6 * hour).toISOString() }),
    planner(1000, { model: 'claude-sonnet-5-5-low', output_tokens: 100, created_at: new Date(now - hour).toISOString() })
  ]);
  writeChat('chat-b', 'transcript_full.jsonl', [
    planner(1000, { model: 'gemini-4-neon-medium', output_tokens: 100, created_at: new Date(now - 30 * 60_000).toISOString() }),
    planner(9999, { model: 'gemini-4-neon-medium', output_tokens: 999 })
  ]);

  const reader = createCycleApiValueReader({ findBrains: () => [root], normalizeModel: modelSlug, scanMs: 60_000 });
  const g5h = reader.read('gemini:5h', { name: 'Gemini · 5h', resetTime: gemini5hReset }, now);
  assert.equal(g5h.conversations, 2);
  assert.equal(g5h.totalTokens, 4200);
  assert.equal(Number(g5h.costUsd.toFixed(6)), 0.0093);

  const gWeek = reader.read('gemini:weekly', { name: 'Gemini · Weekly', resetTime: geminiWeeklyReset }, now);
  assert.equal(gWeek.totalTokens, 5300);
  assert.equal(Number(gWeek.costUsd.toFixed(6)), 0.0138);

  const c5h = reader.read('claude:5h', { name: 'Claude / GPT · 5h', resetTime: claude5hReset }, now);
  assert.equal(c5h.conversations, 1);
  assert.equal(c5h.totalTokens, 1100);
  assert.equal(Number(c5h.costUsd.toFixed(6)), 0.003);

  const cWeek = reader.read('claude:weekly', { name: 'Claude / GPT · Weekly', resetTime: claudeWeeklyReset }, now);
  assert.equal(cWeek.conversations, 0);
  assert.equal(cWeek.costUsd, 0);
  assert.equal(cWeek.totalTokens, 0);

  // Active conversation change refreshes immediately without waiting for scanMs.
  writeFileSync(chatA, readFileSync(chatA, 'utf8') +
    planner(1000, { model: 'gemini-4-neon-medium', output_tokens: 100, created_at: new Date(now - 60_000).toISOString() }) + '\n');
  const updated = reader.read('gemini:5h', { name: 'Gemini · 5h', resetTime: gemini5hReset }, now + 1000, 'chat-a', 'etag-2');
  assert.equal(updated.totalTokens, 5300);
  assert.equal(Number(updated.costUsd.toFixed(6)), 0.0138);
});

test('Context uses the latest model turn, ignores torn lines and formats all three warning levels', () => {
  const compacted = parseContext([
    planner(350_000, { model: 'gemini-4-neon-medium' }),
    '{"type":"CHECKPOINT"}',
    planner(800, { cache_read_tokens: 49_700, output_tokens: 300 }),
    '{"type":"PLANNER_RESPONSE","input_tokens":'
  ].join('\n'));
  const { usedTokens, contextLimit, usedPct, tone, details, text, tooltip } = compacted;
  assert.deepEqual({ usedTokens, contextLimit, usedPct, tone, details, text, tooltip }, {
    usedTokens: 50_800, contextLimit: 512_000, usedPct: 9.921875, tone: 'cool',
    details: ['50.8k / 512k (9.9%)', 'Input 50.5k · 98% cached'],
    text: '50.8k', tooltip: 'Context: 50.8k / 512k (9.9%)'
  });
  const gemini = parseContext(planner(151_800, { model: 'gemini-4-neon-medium', context_limit: 1_000_000 }));
  assert.equal(gemini.contextLimit, 1_000_000);
  assert.equal(gemini.text, '152k');
  assert.equal(gemini.model, 'gemini-4-neon-medium');
  assert.equal(gemini.modelLabel, 'Gemini 4 Neon');
  assert.deepEqual(gemini.details, ['151.8k / 1M (15.2%)', 'Gemini 4 Neon']);
  assert.equal(gemini.tone, 'warm');
  assert.equal(parseContext(planner(301_000, { model: 'gemini-4-neon-medium' })).tone, 'high');
  assert.equal(parseContext(planner(71_000, { context_limit: 100_000 })).tone, 'high');
  assert.equal(parseContext(planner(40_000, { context_limit: 100_000 })).tone, 'warm');
  assert.equal(parseContext('null\n{}\n'), null);
});

test('Context hides thinking levels and keeps model names and variants', () => {
  for (const [model, label] of [
    ['Claude Sonnet 5.5 (High)', 'Claude Sonnet 5.5'],
    ['claude-opus-5-5-max', 'Claude Opus 5.5'],
    ['gemini-3.5-flash-extra-low', 'Gemini 3.5 Flash'],
    ['gemini-3.8-flash-tiered', 'Gemini 3.8 Flash'],
    ['gemini-4-hydrogen-xlow', 'Gemini 4 Hydrogen'],
    ['gemini-4-hydrogen-xhigh', 'Gemini 4 Hydrogen'],
    ['gpt-oss-120b-medium', 'Gpt Oss 120b'],
    ['gemini-2.5-flash-lite', 'Gemini 2.5 Flash Lite'],
    ['gemini-2.5-flash-thinking', 'Gemini 2.5 Flash Thinking'],
    ['gemini-3-flash-preview', 'Gemini 3 Flash Preview'],
    ['gemini-pro-orchestrator-argon', 'Orchestrator (Argon)'],
  ]) {
    const context = parseContext(planner(1000, { model }));
    assert.equal(context.modelLabel, label, model);
    assert.equal(context.details[1], label, model);
  }
});

test('Context reader selects by mtime and reuses the parsed snapshot until mtime or size changes', t => {
  const { runtime } = bridge(t);
  let now = 0;
  function log(id, body) {
    const path = join(runtime, id, '.system_generated/logs/transcript.jsonl');
    mkdirSync(dirname(path), { recursive: true });
    writeFileSync(path, body);
    return path;
  }
  const first = log('older', planner(3_000));
  const latest = log('newer', planner(50_800) + '\n' + 'x'.repeat(68_000));
  utimesSync(first, 1, 1);
  utimesSync(latest, 2, 2);
  const readContext = createContextReader({
    directory: runtime, activeConversationFile: join(runtime, 'active-conversation.json'), clock: () => now
  });
  const initial = readContext();
  assert.equal(initial.usedTokens, 50_800);
  now = 2500;
  assert.equal(readContext(), initial);
  writeFileSync(latest, planner(152_000));
  utimesSync(latest, 3, 3);
  assert.equal(readContext(), initial);
  now = 5000;
  assert.equal(readContext().text, '152k');
  writeFileSync(first, planner(9010, { context_limit: 1_000_000 }));
  utimesSync(first, 4, 4);
  now = 7500;
  assert.equal(readContext().usedTokens, 9010);
});

test('Context merges a rewritten active ledger with full history and attributes measured and estimated usage', t => {
  const { runtime } = bridge(t);
  const appData = join(runtime, '.gemini', 'antigravity');
  const logs = join(appData, 'brain', 'ledger', '.system_generated', 'logs');
  const full = join(logs, 'transcript_full.jsonl');
  const compact = join(logs, 'transcript.jsonl');
  mkdirSync(logs, { recursive: true });
  const config = join(runtime, '.gemini', 'config');
  const skill = join(config, 'skills', 'example');
  mkdirSync(skill, { recursive: true });
  writeFileSync(join(skill, 'SKILL.md'), '# Example');
  writeJson(join(config, 'mcp_config.json'), { mcpServers: { enabled: {}, disabled: { disabled: true } } });
  const ledger = (...steps) => steps.map(step => JSON.stringify(step)).join('\n');
  const checkpoint = { type: 'CHECKPOINT', step_index: 4, output_tokens: 500 };
  writeFileSync(full, ledger(
    { type: 'USER_INPUT', step_index: 0, content: 'Hello' },
    { type: 'PLANNER_RESPONSE', step_index: 1, input_tokens: 500, output_tokens: 50 },
    { type: 'USER_INPUT', step_index: 2, content: 'Continue' },
    { type: 'PLANNER_RESPONSE', step_index: 3, input_tokens: 70_000, cache_read_tokens: 30_000, output_tokens: 100 },
    checkpoint,
    { type: 'SYSTEM_MESSAGE', step_index: 5, content: 'Archived bookkeeping' }
  ));
  utimesSync(full, 10, 10);
  const newPrompt = { type: 'USER_INPUT', step_index: 6, content: 'After compaction' };
  writeFileSync(compact, ledger(checkpoint, newPrompt));
  utimesSync(compact, 11, 11);

  assert.deepEqual(findAppDataDirs({ home: runtime, dataDir: '' }), [appData]);
  assert.deepEqual(findAppDataDirs({ home: runtime, dataDir: join(appData, 'sidecar_data', 'plugin') }), [appData]);
  const engine = createContextEngine({ home: runtime, pollMs: 0 });
  const target = engine.select('ledger', appData);
  const pending = engine.read(target);
  assert.ok(pending.usedTokens > 500 && pending.usedTokens < 2000);
  assert.equal(pending.cacheReadTokens, 0);
  assert.equal(pending.compactionCount, 1);
  assert.ok(pending.compactionSavedTokens > 98_000);

  writeFileSync(compact, ledger(checkpoint, newPrompt,
    { type: 'PLANNER_RESPONSE', step_index: 7, input_tokens: 4000, cache_read_tokens: 6000, output_tokens: 300,
      content: 'Here is the result'.repeat(10), tool_calls: [{ name: 'read_file', args: { Path: 'note.md' } }] },
    { type: 'GENERIC', step_index: 8, content: 'data' }
  ) + '\n{"type":');
  utimesSync(compact, 11, 11); // Different size with the same mtime.
  const context = engine.read(target);
  assert.equal(context.usedTokens, 10_308);
  assert.equal(context.compactionCount, 1);
  assert.equal(context.compactionSavedTokens, 90_100);
  assert.equal(context.cacheReadTokens, 6000);
  assert.equal(context.cacheHitRate, 60);
  assert.equal(context.sessionCacheRate, 36_000 / 110_500 * 100);
  assert.equal(context.freeTokens, context.limitTokens - context.usedTokens);
  assert.deepEqual(Object.keys(context.buckets), ['messages', 'replies', 'tools', 'system']);
  for (const { tokens, pct } of Object.values(context.buckets)) {
    assert.ok(tokens > 0);
    assert.equal(pct, tokens / context.usedTokens * 100);
  }
  assert.equal(Object.values(context.buckets).reduce((sum, bucket) => sum + bucket.tokens, 0), context.usedTokens);
  assert.deepEqual(context.topTools, [{ name: 'read_file', tokens: context.buckets.tools.tokens }]);
  assert.equal(context.skillsCount, 1);
  assert.equal(context.mcpCount, 1);
  assert.equal(context.updatedAt, 11_000);
  assert.notEqual(context.etag, pending.etag);
  assert.equal(engine.read(target), context);

  const estimated = parseContext(ledger({ type: 'USER_INPUT', content: 'First prompt' }));
  assert.ok(estimated.usedTokens > 10_000);
  assert.ok(estimated.buckets.messages.tokens > 0);
  assert.equal(estimated.cacheHitRate, 0);
});

test('Context reads SQLite model and actual window, then falls back through a transient lock', t => {
  const sqlite = process.getBuiltinModule?.('node:sqlite');
  const Database = sqlite?.DatabaseSync ?? sqlite?.Database;
  const { runtime } = bridge(t);
  const appData = join(runtime, 'host');
  const logs = join(appData, 'brain', 'ledger', '.system_generated', 'logs');
  const dbPath = join(appData, 'conversations', 'ledger.db');
  mkdirSync(logs, { recursive: true });
  mkdirSync(dirname(dbPath), { recursive: true });
  writeFileSync(join(logs, 'transcript.jsonl'), planner(25_000));
  const engine = createContextEngine({ pollMs: 0 });
  const target = engine.select('ledger', appData);
  assert.equal(engine.read(target).contextLimit, 512_000);
  writeFileSync(join(appData, 'antigravity_state.pbtxt'), 'last_selected_agent_model: MODEL_PLACEHOLDER_M525');
  const fromState = engine.read(target);
  assert.equal(fromState.model, 'gemini-4-hydrogen-high');
  assert.equal(fromState.modelLabel, 'Gemini 4 Hydrogen');
  assert.equal(fromState.contextLimit, 256_000);
  writeFileSync(join(logs, 'transcript.jsonl'), planner(25000, { model: 'claude-sonnet-4-6' }));
  assert.equal(engine.read(target).model, 'claude-sonnet-4-6');
  assert.equal(engine.read(target).apiValue.costUsd, 0.075);
  writeFileSync(join(logs, 'transcript.jsonl'), planner(25000));
  if (!Database) return;

  function varint(value) {
    const bytes = [];
    while (value >= 128) {
      bytes.push((value % 128) | 128);
      value = Math.floor(value / 128);
    }
    return Buffer.from([...bytes, value]);
  }
  const field = (id, bytes) => Buffer.concat([varint(id * 8 + 2), varint(bytes.length), bytes]);
  const integer = (id, value) => Buffer.concat([varint(id * 8), varint(value)]);
  const db = new Database(dbPath);
  try {
    db.exec('CREATE TABLE steps (idx INTEGER, metadata BLOB); CREATE TABLE executor_metadata (data BLOB)');
    db.prepare('INSERT INTO steps VALUES (1, ?)').run(field(24, field(12, Buffer.from('gemini-4-carbon-high'))));
    db.prepare('INSERT INTO executor_metadata VALUES (?)').run(field(10, field(2, integer(5, 1_000_000))));
    db.exec('BEGIN EXCLUSIVE');
    assert.equal(engine.read(target).model, fromState.model);
    assert.equal(engine.read(target).contextLimit, 256_000);
    db.exec('ROLLBACK');
    const fromDb = engine.read(target);
    assert.equal(fromDb.model, 'gemini-4-carbon-high');
    assert.equal(fromDb.modelLabel, 'Gemini 4 Carbon');
    assert.equal(fromDb.contextLimit, 1_000_000);
  } finally {
    db.close();
  }
});

test('Context maps Gemini 4 Neon and refreshes plugin skill counts after ten seconds', t => {
  const { runtime } = bridge(t);
  const appData = join(runtime, 'host');
  const logs = join(appData, 'brain', 'neon', '.system_generated', 'logs');
  mkdirSync(logs, { recursive: true });
  const config = join(runtime, '.gemini', 'config');
  const skill = (directory, name) => {
    const path = join(directory, name);
    mkdirSync(path, { recursive: true });
    writeFileSync(join(path, 'SKILL.md'), '# ' + name);
  };
  const plugins = join(config, 'plugins', 'example', 'skills');
  skill(join(config, 'skills'), 'shared');
  skill(plugins, 'shared');
  skill(plugins, 'one');
  skill(join(appData, 'builtin', 'skills'), 'built-in');
  const statePath = join(appData, 'antigravity_state.pbtxt');
  writeFileSync(statePath, 'last_selected_agent_model: MODEL_PLACEHOLDER_M537');
  writeFileSync(join(logs, 'transcript_full.jsonl'),
    JSON.stringify({ type: 'USER_INPUT', step_index: 0, content: 'Hello' }) + '\n');

  let now = 1000;
  const engine = createContextEngine({ home: runtime, clock: () => now, pollMs: 0 });
  const target = engine.select('neon', appData);
  const first = engine.read(target);
  assert.equal(first.model, 'gemini-4-neon-high');
  assert.equal(first.modelLabel, 'Gemini 4 Neon');
  assert.equal(first.skillsCount, 3);
  skill(plugins, 'two');
  now += 9999;
  assert.equal(engine.read(target).etag, first.etag);
  now++;
  const next = engine.read(target);
  assert.equal(next.skillsCount, 4);
  assert.notEqual(next.etag, first.etag);
  assert.equal(next.usedTokens, first.usedTokens);

  writeFileSync(statePath, 'last_selected_agent_model: MODEL_PLACEHOLDER_M533');
  utimesSync(statePath, 1, 1);
  const afterSwitch = engine.read(target);
  assert.equal(afterSwitch.model, 'gemini-4-neon-medium');
  assert.equal(afterSwitch.modelLabel, first.modelLabel);
});

test('sidebar publishes an atomic Context summary and desktop uses it only while fresh and in scope', t => {
  runSidecarTest(t, `
    const { mkdirSync, writeFileSync } = await import('node:fs');
    const { spawnSync } = await import('node:child_process');
    const { dirname, join } = await import('node:path');
    const { readContextSnapshot } = await import('./scripts/runtime-paths.mjs');
    const { createAntigravityAdapter } = await import('./desktop/adapters/antigravity.mjs');
    const runtime = process.env.GEMINI_CHAN_DATA_DIR;
    const appData = join(runtime, 'host');
    const path = join(appData, 'brain', 'same-chat', '.system_generated', 'logs', 'transcript.jsonl');
    const contextPath = join(runtime, 'context-snapshot.json');
    mkdirSync(dirname(path), { recursive: true });
    const planner = input_tokens => JSON.stringify({ type: 'PLANNER_RESPONSE', input_tokens });
    writeFileSync(path, planner(12000));
    const visible = routes.get('POST /api/conversation/visible');
    const report = { conversationId: 'same-chat', activatedAt: Date.now() };
    const side = visible(report).context;
    assert.equal(side.usedTokens, 12000);
    assert.deepEqual(readContextSnapshot(contextPath).context, side);
    delete process.env.ANTIGRAVITY_EXECUTABLE_DATA_DIR;
    const desktop = createAntigravityAdapter({ actions: [], quotes: {} });
    assert.deepEqual(desktop.snapshot(false).context, side);
    writeFileSync(path, planner(42000));
    assert.equal(desktop.snapshot(false).context.usedTokens, 12000);
    globalThis.advanceClock = 2500;
    assert.equal(readContextSnapshot(contextPath), undefined);
    assert.equal(desktop.snapshot(false).context.usedTokens, 42000);
    const refreshed = visible(report).context;
    assert.notEqual(refreshed.etag, side.etag);
    assert.deepEqual(desktop.snapshot(false).context, refreshed);
    assert.equal(routes.get('GET /api/state')({ conversationId: 'other-chat' }).context.isEmpty, true);
    assert.deepEqual(desktop.snapshot(false).context, refreshed);

    let activity;
    for (const [index, hookEventName] of ['SessionStart', 'PreInvocation', 'PreToolUse',
      'PostToolUse', 'PostInvocation', 'Stop'].entries()) {
      const nextUsage = 50000 + index;
      writeFileSync(path, planner(nextUsage));
      assert.equal(spawnSync(process.execPath, ['scripts/hook-bridge.mjs'], {
        input: JSON.stringify({ hookEventName, conversationId: 'same-chat' })
      }).status, 0);
      const next = readJson(join(runtime, 'state.json')).sessions['same-chat'].contextActivity;
      assert.notEqual(next.eventId, activity);
      activity = next.eventId;
      assert.equal(desktop.snapshot(false).context.usedTokens, nextUsage);
      const newContext = visible(report).context;
      assert.equal(newContext.usedTokens, nextUsage);
      assert.deepEqual(desktop.snapshot(false).context, newContext);
    }
  `, { scopedHost: true, controlledClock: true });
});

test('sidebar returns recorded API value only for the visible conversation and updates from new steps', t => {
  runSidecarTest(t, `
    const { mkdirSync, writeFileSync, appendFileSync } = await import('node:fs');
    const { dirname, join } = await import('node:path');
    const id = 'cost-chat';
    const transcript = join(process.env.GEMINI_CHAN_DATA_DIR, 'host', 'brain', id, '.system_generated', 'logs', 'transcript_full.jsonl');
    mkdirSync(dirname(transcript), { recursive: true });
    const planner = (model, step_index) => JSON.stringify({
      type: 'PLANNER_RESPONSE', model, step_index, input_tokens: 1000, cache_read_tokens: 2000, output_tokens: 100
    }) + '\\n';
    writeFileSync(transcript, planner('gemini-4-neon-medium', 1));
    const state = routes.get('GET /api/state');
    const activate = routes.get('POST /api/conversation/visible');
    assert.equal(state({ explicitEmpty: true }).apiValue, null);
    assert.equal(activate({ conversationId: id, activatedAt: Date.now() }).apiValue.costUsd, 0.0048);
    const setting = routes.get('POST /api/presentation');
    assert.equal(state({ conversationId: id }).apiCycleId, 'gemini:weekly');
    assert.equal(setting({ conversationId: id, key: 'quotaSelection', value: 'claude:5h' }).apiCycleId, 'gemini:weekly');
    assert.equal(setting({ conversationId: id, key: 'apiPeriod', value: '5h' }).apiCycleId, 'gemini:5h');
    assert.equal(setting({ conversationId: id, key: 'quotaSelection', value: 'gemini:weekly' }).apiCycleId, 'gemini:5h');
    assert.equal(state({ conversationId: 'other-chat' }).apiValue, null);
    globalThis.advanceClock = 900;
    appendFileSync(transcript, planner('claude-sonnet-5-5-low', 2));
    const { apiValue } = state({ conversationId: id });
    assert.equal(apiValue.totalTokens, 6200);
    assert.equal(apiValue.costUsd, 0.008);
    const view = value => setting({ conversationId: id, key: 'apiProvider', value });
    const gemini = view('gemini');
    assert.equal(gemini.apiValue.costUsd, 0.0048);
    assert.equal(gemini.apiValue.readTokens, 2000);
    assert.equal(gemini.apiCycleId, 'gemini:5h');
    assert.equal(gemini.activeProvider, 'claude');
    assert.equal(gemini.characterId, 'claude');
    assert.equal(state({ conversationId: id }).display.apiProvider, 'gemini');
    assert.equal(state({ explicitEmpty: true }).apiCycleId, 'gemini:5h');
    assert.equal(state({ explicitEmpty: true }).apiValue, null);
    const claude = view('claude');
    assert.equal(claude.apiValue.costUsd, 0.0032);
    assert.equal(claude.apiValue.totalTokens, 3100);
    assert.equal(claude.apiCycleId, 'claude:5h');
    assert.equal(claude.quotaSelection, 'gemini:weekly');
    assert.equal(view('auto').apiValue.costUsd, 0.008);
    assert.equal(state({ conversationId: id }).apiCycleId, 'claude:5h');
    assert.equal(state({ conversationId: id }).quotaSelection, 'gemini:weekly');
    assert.equal(state({ explicitEmpty: true }).apiCycleId, null);
    assert.equal(state({ conversationId: id }).apiValueCycle, null);
  `, { scopedHost: true, controlledClock: true });
});

test('desktop startup uses the clicked pane before spawning and late background requests preserve it', t => {
  runSidecarTest(t, `
    const { mkdirSync, writeFileSync } = await import('node:fs');
    const { dirname, join } = await import('node:path');
    const { createAntigravityAdapter } = await import('./desktop/adapters/antigravity.mjs');
    const { activeFile, contextFile, appData } = {
      activeFile: join(process.env.GEMINI_CHAN_DATA_DIR, 'active-conversation.json'),
      contextFile: join(process.env.GEMINI_CHAN_DATA_DIR, 'context-snapshot.json'),
      appData: join(process.env.GEMINI_CHAN_DATA_DIR, 'host')
    };
    function transcript(id, input_tokens) {
      const path = join(appData, 'brain', id, '.system_generated', 'logs', 'transcript.jsonl');
      mkdirSync(dirname(path), { recursive: true });
      writeFileSync(path, JSON.stringify({ type: 'PLANNER_RESPONSE', input_tokens }));
    }
    const state = routes.get('GET /api/state');
    const visible = routes.get('POST /api/conversation/visible');
    const toggle = routes.get('POST /api/desktop-pet/toggle');
    const now = Date.now();
    const other = { conversationId: 'other-chat', activatedAt: now - 100 };
    const current = { conversationId: 'current-chat', activatedAt: now };
    transcript('other-chat', 214000);
    transcript('current-chat', 109000);
    assert.equal(visible(other).context.usedTokens, 214000);
    assert.equal(state(current).context.usedTokens, 109000);
    assert.equal(readJson(contextFile).context.conversationId, 'other-chat');
    transcript('current-chat', 110000);

    const desktop = createAntigravityAdapter({ actions: [], quotes: {} });
    globalThis.beforeDesktopStart = () => {
      assert.equal(readJson(activeFile).conversationId, 'current-chat');
      assert.equal(readJson(contextFile).context.usedTokens, 110000);
      assert.equal(desktop.snapshot(false).context.usedTokens, 110000);
    };
    assert.equal(toggle(current).context.usedTokens, 110000);
    assert.equal(state(other).context.usedTokens, 214000);
    assert.equal(visible(other).context.usedTokens, 214000);
    assert.equal(readJson(contextFile).context.conversationId, 'current-chat');
    assert.equal(desktop.snapshot(false).context.conversationId, 'current-chat');

    transcript('current-chat', 111000);
    assert.equal(visible({ ...current, activatedAt: now + 100 }).context.usedTokens, 111000);
    assert.equal(readJson(contextFile).context.usedTokens, 111000);
    assert.equal(desktop.snapshot(false).context.usedTokens, 111000);
  `, { scopedHost: true });
});

test('the third work tap plays a single pout and then restores live work', () => {
  const pokes = createPetPokes();
  assert.match(pokes.react('coding', 100).text, /coding/);
  const sweat = pokes.resolve('coding', 100);
  assert.equal(pokes.resolve('wrench', 1700).token, sweat.token);
  assert.match(pokes.react('searching', 1800).text, /trail/);
  assert.equal(pokes.resolve('searching', 1800).token, sweat.token);
  assert.deepEqual(pokes.react('reading', 2500), { id: 'pout_turn', reason: 'work' });
  const { token } = pokes.resolve('reading', 2500);
  assert.equal(pokes.react('wrench', 2700), null);
  assert.equal(pokes.resolve('wrench', 3000).token, token);
  assert.equal(pokes.finish('old token'), false);
  assert.equal(pokes.finish(token), true);
  assert.equal(pokes.resolve('wrench', 3100), undefined);
  assert.equal(pokes.react('wrench', 3200).id, 'sweat');
});

test('five idle taps fit a rolling six-second window and reset after the pout', () => {
  const pokes = createPetPokes();
  for (const time of [0, 1500, 3000, 4500]) assert.equal(pokes.react(null, time).id, 'petting');
  assert.deepEqual(pokes.react(null, 6000), { id: 'pout_turn', reason: 'idle' });
  assert.equal(pokes.resolve(null, 6000 + oneShotMs - 1).id, 'pout_turn');
  assert.equal(pokes.resolve(null, 6000 + oneShotMs), undefined);
  for (const time of [12_000, 13_500, 15_000, 16_500, 18_001]) {
    assert.equal(pokes.react(null, time).id, 'petting');
  }
  assert.deepEqual(pokes.react(null, 19_000), { id: 'pout_turn', reason: 'idle' });
  pokes.reset();
  assert.equal(pokes.resolve(null, 19_001), undefined);
  assert.equal(pokes.react('coding', 19_002).id, 'sweat');
  assert.equal(pokes.react(null, 19_003).id, 'petting');
});

test('sidecar shows the contextual pout and resumes its pose after playback', t => {
  runSidecarTest(t, `
    const { hookStatePath, setUnifiedConfig } = await import('./scripts/runtime-paths.mjs');
    const act = routes.get('POST /api/action');
    const finish = routes.get('POST /api/action/finished');
    setUnifiedConfig({ language: 'zh' });
    for (let i = 0; i < 4; i++) {
      assert.match(act({ action: 'pet' }).state, /^(?:petting|pet_nuzzle)$/);
      globalThis.advanceClock += 1000;
    }
    const idle = act({ action: 'pet' });
    assert.equal(idle.state, 'pout_turn');
    assert.match(idle.notice.text, /发型/);
    assert.equal(act({ action: 'pet' }).oneShotToken, idle.oneShotToken);
    assert.equal(finish({ token: idle.oneShotToken }).state, 'idle');
    writeJson(hookStatePath, { state: 'coding', event: 'PreToolUse', updatedAt: Date.now() });
    for (let i = 0; i < 2; i++) {
      assert.equal(act({ action: 'pet' }).state, 'sweat');
      globalThis.advanceClock += 100;
    }
    const work = act({ action: 'pet' });
    assert.equal(work.state, 'pout_turn');
    assert.equal(work.work, 'coding');
    assert.match(work.notice.text, /刚数到哪/);
    assert.equal(finish({ token: work.oneShotToken }).state, 'holo_desk');
  `, { controlledClock: true });
});

test('ring buttons toggle independently and switch the shared report immediately', () => {
  class Ring extends EventTarget {
    hidden = false;
    expanded = 'false';

    setAttribute(name, value) {
      assert.equal(name, 'aria-expanded');
      this.expanded = value;
    }

    click() { this.dispatchEvent(new Event('click')); }
  }
  const quota = new Ring();
  const context = new Ring();
  const shown = [];
  const popover = bindRingPopover({ quota, context }, kind => shown.push(kind));
  quota.click();
  assert.deepEqual([quota.expanded, context.expanded], ['true', 'false']);
  quota.click();
  context.click();
  context.click();
  context.click();
  quota.click();
  assert.deepEqual([quota.expanded, context.expanded], ['true', 'false']);
  context.click();
  assert.deepEqual([quota.expanded, context.expanded], ['false', 'true']);
  context.hidden = true;
  popover.refresh();
  context.click();
  assert.deepEqual(shown, ['quota', null, 'context', null, 'context', 'quota', 'context', null]);
  assert.deepEqual([quota.expanded, context.expanded], ['false', 'false']);
});

test('desktop and sidecar share the same dark bubble palette across all variants', () => {
  const shared = readFileSync(new URL('../sidecars/gemini_chan/styles.css', import.meta.url), 'utf8');
  const desktop = readFileSync(new URL('../desktop/styles.css', import.meta.url), 'utf8');
  const html = readFileSync(new URL('../desktop/index.html', import.meta.url), 'utf8');
  assert.match(html, /href="\.\.\/sidecars\/gemini_chan\/styles\.css"/);
  assert.match(html, /<button[^>]+id="context-ring"/);
  assert.match(shared, /--bubble-fill: #171c27/);
  assert.match(shared, /--bubble-sheen: #242d3d/);
  assert.match(shared, /--bubble-edge: linear-gradient\(90deg, #6798ee, #9d9bea 27%, #d799c8 54%, #dfb66e 76%, #79bda4 100%\)/);
  for (const property of ['fill', 'sheen', 'edge', 'text']) {
    const declarations = new RegExp('--bubble-' + property + ':', 'g');
    assert.equal((shared + desktop).match(declarations)?.length, 1);
  }
  assert.match(shared, /\[data-bubble-style="thought"\]::after/);
  assert.match(shared, /\[data-bubble-style="love"\] \.bubble-heart/);
  assert.match(desktop, /\[data-quota-report\] \.quote-line\s*\{[^}]*display: grid/);
  assert.match(desktop, /\.quota-report-meter\s*\{[^}]*border: 1px solid/);
});

test('quiet task bubbles preserve new turns, completions, errors and quota alongside same-turn deduplication', () => {
  const bubbles = createEventBubbles();
  const call = (state, now, fields, options) => bubbles({ state, ...fields }, now, true, options);
  assert.deepEqual(call('coding', 0, { turnId: 'one' }), { id: 'coding' });
  assert.equal(call('searching', 400, { turnId: 'one' }), null);
  assert.deepEqual(call('done', 700, { eventId: 'done' }), { id: 'done' });
  assert.equal(call('done', 900, { eventId: 'done' }), null);
  assert.deepEqual(call('thinking', 1000, { turnId: 'two' }), { id: 'thinking' });
  assert.equal(call('reading', 1400, { turnId: 'two' }), null);
  assert.equal(call('error', 1600, { eventId: 'err', quotaLow: true }, { ready: false }), null);
  assert.deepEqual(call('error', 2400, { eventId: 'err', quotaLow: true }), { id: 'error' });
  assert.deepEqual(call('error', 3600, { eventId: 'err', quotaLow: true }), { id: 'low_quota' });
  assert.deepEqual(call('error', 4800, { eventId: 'err-again', quotaLow: true }), { id: 'error' });
  assert.deepEqual(call('proud', 6000, { eventId: 'finish' }), { id: 'proud' });
  assert.deepEqual(call('idle', 7200, { quotaAlert: '19%', quotaLow: true }), { id: 'low_quota', text: '19%' });
  assert.equal(call('idle', 7400, { quotaAlert: '19%', quotaLow: true }), null);
  assert.deepEqual(call('idle', 7600, { quotaAlert: '10%', quotaLow: true }), { id: 'low_quota', text: '10%' });
});

test('changing the supplied conversation does not replay hooks or reroll a work bubble', () => {
  const bubbles = createConversationBubbles();
  const first = { state: 'thinking', turnId: 'one', bubbleEvents: [
    { id: 'thinking', eventId: 'start-one', turnId: 'one', until: 6000 }
  ] };
  const second = { state: 'reading', turnId: 'two' };
  assert.deepEqual(bubbles('first').nextEvent(first, 0), { id: 'thinking' });
  assert.deepEqual(bubbles('second').nextEvent(second, 250), { id: 'reading' });
  assert.equal(bubbles('first').nextEvent({ ...first, state: 'coding', eventId: 'tool' }, 1000), null);
  assert.equal(bubbles('second').nextEvent(second, 2000), null);
  assert.deepEqual(bubbles('first').nextEvent({ ...first, turnId: 'three' }, 5000), { id: 'thinking' });
});

test('short turns leave ordered bubble events even when hooks overwrite the current pose between polls', t => {
  const hook = bridge(t);
  const start = hook('PreInvocation');
  assert.equal(hook('PreToolUse', { toolCall: { name: 'read_file' } }).turnId, start.turnId);
  hook('PostToolUse', { error: true });
  hook('Stop', { terminationReason: 'NO_TOOL_CALL' });
  const next = hook('PreInvocation');
  const bubbles = createEventBubbles();
  const call = () => bubbles({ ...next, state: 'reading' }, next.updatedAt);
  assert.notEqual(next.turnId, start.turnId);
  assert.deepEqual([call(), call(), call(), call(), call()],
    [{ id: 'thinking' }, { id: 'error' }, { id: 'done' }, { id: 'thinking' }, null]);
});

test('idle chatter respects the quiet interval, recent activity and explicit automatic mute', () => {
  const bubbles = createEventBubbles(() => 0.5);
  const call = (state, now, activityAt, options) => bubbles({ state, activityAt }, now, true, options);
  assert.equal(call('idle', 0, 0), null);
  assert.equal(call('idle', 119_999, 0), null);
  assert.deepEqual(call('idle', 120_000, 0), { id: 'idle', ambient: true });
  assert.equal(call('idle', 120_100, 120_100), null);
  assert.equal(call('idle', 240_099, 120_100), null);
  assert.equal(call('idle', 240_100, 120_100, { enabled: false }), null);
  assert.equal(call('thinking', 240_200, 240_200, { enabled: false }), null);
  assert.equal(call('thinking', 240_300, 240_200), null);
  assert.deepEqual(call('done', 240_400, 240_400), { id: 'done' });
});

test('toy selection gates chase, lets work interrupt it and throttles toy bubbles across changes', () => {
  const toy = createToyPlay(() => 0);
  assert.equal(toy.approach('idle', 0), null);
  toy.select('feather');
  assert.equal(toy.approach('coding', 5), null);
  assert.deepEqual(toy.approach('idle', 10), { action: 'spin', text: 'Ooh! Catch it!' });
  assert.equal(toy.resolve('idle', 20), 'spin');
  assert.equal(toy.resolve('searching', 30), null);
  assert.equal(toy.resolve('idle', 40), null);
  assert.equal(toy.approach('idle', 1000), null);
  toy.select('yarn');
  assert.equal(toy.approach('idle', 2000).text, '');
  assert.equal(toy.approach('idle', 2100, true), null);
  assert.equal(toy.resolve('idle', 4000), 'running');
  assert.equal(toy.approach('idle', 27_000).text, 'Nya~!');
  toy.select(null);
  assert.equal(toy.resolve('idle', 25_001), null);
  assert.equal(toy.kind, null);
});

test('all 37 actions and interaction pools have copy in all four languages', () => {
  const actions = read('sidecars/gemini_chan/actions.json');
  const en = read('sidecars/gemini_chan/quotes.json');
  const zh = read('sidecars/gemini_chan/quotes-zh.json');
  const zhTw = read('sidecars/gemini_chan/quotes-zh-TW.json');
  const ja = read('sidecars/gemini_chan/quotes-ja.json');
  const custom = {
    states: { idle: ['Custom purr'] }, ambient: ['Custom whisper'],
    languages: { 'zh-TW': { states: { idle: ['追加台詞'] } }, ja: { states: { idle: ['追加の台詞'] } } }
  };
  const books = mergeLocalizedQuotes(actions.map(action => action.id), en, { zh, 'zh-TW': zhTw, ja }, custom);
  for (const [language, book] of Object.entries(books)) {
    assert.equal(Object.keys(book.states).length, 37);
    const script = { en: /[a-z]/i, zh: /\p{Script=Han}/u, 'zh-TW': /\p{Script=Han}/u, ja: /\p{Script=Hiragana}/u }[language];
    assert.ok(book.ambient.length >= 8);
    assert.match(book.ambient.join(' '), script);
    for (const action of actions) {
      const minimum = routineActionIds.includes(action.id) ? 2 : action.id in fallbacks ? 1 : 4;
      assert.ok(book.states[action.id].length >= minimum, action.id);
      assert.match(book.states[action.id].join(' '), script, action.id);
      if (language !== 'en') assert.match(actionLabel(language, action), /[^\x00-\x7F]/);
    }
    const pokes = createPetPokes();
    for (let i = 0; i < 8; i++) {
      const work = ['coding', 'thinking', 'wrench', 'reading', 'searching', 'sweat', 'holo_desk', 'holo_panels'][i];
      assert.match(pokes.react(work, i * 3000, language).text, script);
    }
    assert.match(book.pout.work, script);
    assert.match(book.pout.idle, script);
    assert.notEqual(book.pout.work, book.pout.idle);
    const toy = createToyPlay(() => 0);
    for (const kind of ['feather', 'yarn']) {
      toy.select(kind);
      assert.match(toy.approach('idle', 0, true, language).text, script);
    }
  }
  assert.ok(books.en.states.idle.includes('Custom purr'));
  assert.ok(books.en.ambient.includes('Custom whisper'));
  assert.ok(books['zh-TW'].states.idle.includes('追加台詞'));
  assert.ok(books.ja.states.idle.includes('追加の台詞'));
  assert.ok(!books.zh.states.idle.includes('Custom purr'));
  assert.deepEqual(Object.keys(languages), ['en', 'zh', 'zh-TW', 'ja']);
  assert.deepEqual(Object.keys(languages).map(lang => translate(lang, 'Desktop Pet')),
    ['Desktop Pet', '桌宠', '桌寵', 'デスクトップペット']);
  assert.equal(normalizeLanguage('EN'), 'en');
});

test('sidebar palette defaults to Google and persists independently of display settings', t => {
  const directory = mkdtempSync(join(tmpdir(), 'gemini-palette-'));
  t.after(() => rmSync(directory, { recursive: true }));
  const path = join(directory, 'unified-config.json');
  assert.equal(readUnifiedConfig(path).sidebarPalette, 'google');
  for (const sidebarPalette of ['native', 'aurora', 'sakura', 'google']) {
    assert.ok(setUnifiedConfig({ sidebarPalette }, path));
    assert.ok(setUnifiedConfig({ language: 'ja' }, path));
    assert.equal(setUnifiedConfig({ sidebarPalette: 'unknown' }, path), false);
    assert.equal(readUnifiedConfig(path).sidebarPalette, sidebarPalette);
  }
});

test('unified configuration migrates legacy files once and preserves all eight visibility masks', t => {
  const directory = mkdtempSync(join(tmpdir(), 'gemini-p1-config-'));
  t.after(() => rmSync(directory, { recursive: true }));
  const path = join(directory, 'unified-config.json');
  const oldPresentation = join(directory, 'presentation.json');
  writeJson(oldPresentation, { showPet: false, showQuotaRing: true, showContextRing: false, language: 'zh' });
  writeJson(join(directory, 'desktop-settings.json'), {
    side: 'right', scale: 1.2, alwaysOnTop: false, showBubble: false, position: { x: 92, y: 73 }
  });
  writeJson(join(directory, 'settings.json'), { settings: { showQuota: false, quietBubbles: false, sfxEnabled: true } });
  writeJson(join(directory, 'quota-selection.json'), { id: 'claude:weekly' });
  assert.deepEqual(readUnifiedConfig(path), {
    showPet: false, showQuotaRing: true, showContextRing: false, lastActiveDesktopMask: 2,
    quotaRingDisplay: 'always', contextRingDisplay: 'hidden', edgeInset: 0, ignoreReducedMotion: false, showDockIcon: false,
    characterPosition: { x: 326, y: 273 }, quotaRingPosition: null, contextRingPosition: null,
    language: 'zh', apiProvider: 'auto', apiPeriod: 'weekly', sidebarPalette: 'google', sfxEnabled: true, showBubble: false, quietBubbles: false, alwaysOnTop: false,
    side: 'right', scale: 1.2, skin: 'auto', claudeSkin: 'auto', characterMode: 'auto', defaultCharacter: 'gemini',
    quotaSelection: 'claude:weekly', contextRingMode: 'percent',
    showSidecarDesktopControls: true, showSidecarContextCard: true, showSidecarQuotaCard: false, showAllModelQuotas: false,
    checkUpdates: true, autoMode: true, autoStartDesktop: false, pinned: null, revision: 1,
    weeklyQuotaSegmentMode: 'schedule', weeklyQuotaDays: [1, 2, 3, 4, 5, 6, 0], weeklyQuotaSegments: 7
  });
  assert.equal(readPresentation(oldPresentation).showPet, false);
  writeJson(oldPresentation, { language: 'en' });
  assert.equal(readPresentation(oldPresentation).language, 'zh');
  assert.ok(setPresentation('language', 'ja', oldPresentation));
  assert.equal(setPresentation('language', 'de', oldPresentation), false);
  assert.equal(readJson(path).revision, 2);

  const display = mask => Object.fromEntries(displayKeys.map((key, index) => [key, Boolean(mask & (1 << index))]));
  for (let mask = 1; mask < 8; mask++) {
    assert.ok(setUnifiedConfig(display(mask), path));
    const active = readUnifiedConfig(path);
    assert.equal(desktopMask(active), mask);
    assert.equal(active.lastActiveDesktopMask, mask);
    assert.ok(toggleDesktopMask(path));
    const paused = readUnifiedConfig(path);
    assert.equal(desktopMask(paused), 0);
    assert.equal(paused.lastActiveDesktopMask, mask);
    assert.equal(paused.revision, active.revision + 1);
    assert.ok(toggleDesktopMask(path));
    const restored = readUnifiedConfig(path);
    assert.equal(desktopMask(restored), mask);
    assert.equal(restored.revision, paused.revision + 1);
    assert.ok(setUnifiedConfig(display(mask), path));
    assert.equal(readUnifiedConfig(path).revision, restored.revision);
  }
  assert.equal(setUnifiedConfig({ revision: 0 }, path), false);
  for (const scale of desktopScales) {
    assert.equal(setUnifiedConfig({ scale }, path), true);
    assert.equal(readUnifiedConfig(path).scale, scale);
  }
  for (const scale of [0.4, 0.7, 1.6, 2, '1.4']) assert.equal(setUnifiedConfig({ scale }, path), false);
  assert.equal(setUnifiedConfig({ contextRingMode: 'other' }, path), false);
});

test('native sidecar serves a parseable import-free /app.js bundle', t => {
  runSidecarTest(t, String.raw`
    const response = routes.get('GET /app.js')();
    assert.equal(response.status, 200);
    const bundleText = await response.text();
    const { Script } = await import('node:vm');
    assert.doesNotThrow(() => new Script(bundleText));
    assert.match(bundleText, /function renderContextBreakdown/);
    assert.match(bundleText, /function renderApiValue/);
    assert.match(bundleText, /function renderQuotaMeter/);
    assert.match(bundleText, /function normalizeWeeklyQuotaSegments/);
    assert.match(bundleText, /bell: \[/);
    assert.match(bundleText, /Desktop Pet/);
    assert.doesNotMatch(bundleText, /Sidebar only/);
    assert.doesNotMatch(bundleText, /^\s*(?:import|export)\s/m);
  `);
});

test('weekly quota config normalizes days and segments and migrates legacy settings', t => {
  const directory = mkdtempSync(join(tmpdir(), 'gemini-weekly-config-'));
  t.after(() => rmSync(directory, { recursive: true }));
  const path = join(directory, 'unified-config.json');
  const legacy = { autoMode: true, pinned: null, characterPosition: null, revision: 8 };
  const defaults = weeklyQuotaDefaults;
  assert.deepEqual(defaults, {
    weeklyQuotaSegmentMode: 'schedule',
    weeklyQuotaDays: [1, 2, 3, 4, 5, 6, 0],
    weeklyQuotaSegments: 7
  });
  const expectConfig = (fields = {}) => {
    const config = readUnifiedConfig(path);
    const expected = { ...defaults, ...fields };
    for (const key of Object.keys(expected)) assert.deepEqual(config[key], expected[key]);
    assert.equal(Object.hasOwn(config, 'weeklyQuotaSegmentsEnabled'), false);
  };
  expectConfig();
  writeJson(path, legacy);
  expectConfig();
  assert.deepEqual(readJson(path), legacy);
  for (const [old, expected] of [
    [{ weeklyQuotaSegmentsEnabled: false }, { weeklyQuotaSegmentMode: 'off' }],
    [{ weeklyQuotaSegmentsEnabled: true, weeklyQuotaSegments: 7 }, {}],
    [{ weeklyQuotaSegments: 9 }, { weeklyQuotaSegmentMode: 'custom', weeklyQuotaSegments: 9 }],
    [{ weeklyQuotaSegmentsEnabled: true, weeklyQuotaSegments: 5 }, { weeklyQuotaSegmentMode: 'custom', weeklyQuotaSegments: 5 }],
    [{ weeklyQuotaSegmentsEnabled: false, weeklyQuotaSegments: 9 }, { weeklyQuotaSegmentMode: 'off', weeklyQuotaSegments: 9 }],
    [{ weeklyQuotaSegmentsEnabled: false, weeklyQuotaSegmentMode: 'schedule' }, {}],
    [{ weeklyQuotaSegmentMode: 'broken', weeklyQuotaSegments: 19 }, { weeklyQuotaSegments: 19 }]
  ]) {
    writeJson(path, { ...legacy, ...old });
    expectConfig(expected);
  }

  for (const [value, expected] of [[-3, 2], [1, 2], [2, 2], [6.9, 6], [20, 20], [25, 20],
    ['invalid', 7], ['12', 7], [null, 7], [true, 7], [{}, 7]]) {
    assert.ok(setUnifiedConfig({ weeklyQuotaSegments: value }, path));
    assert.equal(readJson(path).weeklyQuotaSegments, expected);
  }
  for (const invalid of [[], null, '1,2', [7], [-1], [2, '3'], [2.5], Array(2)]) {
    assert.deepEqual(normalizeWeeklyQuotaDays(invalid), defaults.weeklyQuotaDays);
    assert.ok(setUnifiedConfig({ weeklyQuotaDays: invalid }, path));
    assert.deepEqual(readJson(path).weeklyQuotaDays, defaults.weeklyQuotaDays);
  }
  assert.deepEqual(normalizeWeeklyQuotaDays([0, 5, 1, 5, 2]), [1, 2, 5, 0]);
  assert.ok(setUnifiedConfig({ weeklyQuotaSegmentMode: 'custom', weeklyQuotaDays: [4, 4], weeklyQuotaSegments: 14 }, path));
  expectConfig({ weeklyQuotaSegmentMode: 'custom', weeklyQuotaDays: [4], weeklyQuotaSegments: 14 });
  const { revision } = readJson(path);
  assert.ok(setUnifiedConfig({ weeklyQuotaDays: [4] }, path));
  assert.equal(readJson(path).revision, revision);
  assert.equal(setUnifiedConfig({ weeklyQuotaSegmentMode: 'other' }, path), false);
  assert.equal(setUnifiedConfig({ weeklyQuotaSegmentsEnabled: 'true' }, path), false);
  assert.ok(setUnifiedConfig({ weeklyQuotaSegmentsEnabled: false }, path));
  expectConfig({ weeklyQuotaSegmentMode: 'off', weeklyQuotaDays: [4], weeklyQuotaSegments: 14 });
  assert.equal(Object.hasOwn(readJson(path), 'weeklyQuotaSegmentsEnabled'), false);
  for (const value of [NaN, Infinity, -Infinity, undefined]) assert.equal(normalizeWeeklyQuotaSegments(value), 7);
});

test('weekly quota meter aligns with future selected local days for arbitrary reset dates', () => {
  const config = { weeklyQuotaSegmentMode: 'schedule', weeklyQuotaDays: [1, 2, 3, 4, 5] };
  const local = (day, hour) => new Date(2026, 11, day, hour);
  const meter = (today, reset, fraction, prefs = config, id = 'gemini:weekly') => weeklyQuotaMeter({
    id, resetTime: reset?.toISOString(), fraction
  }, prefs, Number(today));
  const result = (segments, futureActiveDays, expected, pace = null) => ({ segments, futureActiveDays, expected, pace });
  const tuesday = local(15, 20);
  assert.deepEqual(meter(local(11, 14), tuesday, 0.45), result(5, 2, 0.4, 5));
  assert.deepEqual(meter(local(12, 14), tuesday, 0.35, config, 'claude:weekly'), result(5, 2, 0.4, -5));
  assert.deepEqual(meter(local(12, 14), tuesday, 0.404), result(5, 2, 0.4));
  assert.deepEqual(meter(local(12, 14), tuesday, 0.41), result(5, 2, 0.4, 1));
  assert.deepEqual(meter(local(12, 14), tuesday, null), result(5, 2, 0.4));
  assert.deepEqual(meter(local(15, 14), tuesday, 0), result(5, 0, 0));
  assert.deepEqual(meter(local(11, 14), local(17, 19), 0.8), result(5, 4, 0.8));
  assert.deepEqual(meter(local(14, 23), local(15, 6), 0), result(5, 0, 0));
  assert.deepEqual(meter(local(14, 23), local(15, 11), 0), result(5, 0, 0));
  assert.deepEqual(meter(local(14, 23), local(15, 12), 0.2), result(5, 1, 0.2));
  assert.deepEqual(meter(local(15, 12), local(22, 12), 0.8), result(5, 4, 0.8));
  assert.deepEqual(meter(local(12, 14), tuesday, 0.95, { ...config, weeklyQuotaDays: [2] }), result(1, 1, 1, -5));
  assert.deepEqual(meter(local(15, 14), tuesday, 0.01, { ...config, weeklyQuotaDays: [2] }), result(1, 0, 0));
  assert.deepEqual(meter(local(12, 14), tuesday, 0.7, { ...config, weeklyQuotaDays: [1, 2] }), result(2, 2, 1, -30));

  const now = local(11, 14);
  const week = 7 * 86400 * 1000;
  for (const resetTime of [undefined, null, 'invalid', now.toISOString(), new Date(now - 1).toISOString(),
    new Date(+now + week + 1).toISOString()]) {
    assert.deepEqual(weeklyQuotaMeter({ id: 'gemini:weekly', fraction: 0.4, resetTime }, config, +now), result(5, null, null));
  }
  for (const id of ['gemini:5h', 'claude:5h']) assert.deepEqual(meter(now, tuesday, 0.4, config, id), result(0, null, null));
  for (const segments of [2, 7, 14, 20]) {
    assert.deepEqual(meter(now, tuesday, 0.4, { weeklyQuotaSegmentMode: 'custom', weeklyQuotaSegments: segments }),
      result(segments, null, null));
  }
  assert.deepEqual(meter(now, tuesday, 0.4, { ...config, weeklyQuotaSegmentMode: 'off' }), result(0, null, null));
});

test('weekly quota day traversal survives a local midnight skipped by daylight saving', () => {
  const result = spawnSync(process.execPath, ['--input-type=module', '--eval', `
    import assert from 'node:assert/strict';
    import { weeklyQuotaMeter } from './sidecars/gemini_chan/quota-format.mjs';
    const local = (day, hour) => new Date(2018, 10, day, hour);
    assert.equal(local(4, 0).getHours(), 1);
    const meter = weeklyQuotaMeter({ id: 'gemini:weekly', fraction: 0.8, resetTime: local(5, 12).toISOString() },
      { weeklyQuotaSegmentMode: 'schedule', weeklyQuotaDays: [6, 0, 1] }, +local(3, 19));
    assert.equal(meter.futureActiveDays, 2);
    assert.equal(meter.expected, 2 / 3);
  `], { cwd: root, env: { ...process.env, TZ: 'America/Sao_Paulo' }, encoding: 'utf8' });
  assert.equal(result.status, 0, result.stderr);
});

test('weekly quota settings, weekday labels and usage copy cover all four locales', () => {
  assert.equal(normalizeLanguage('zh-CN'), 'zh');
  const keys = ['Weekly quota segments', 'Off', 'Weekly days', 'Custom segments', 'Segments',
    'Mon', 'Tue', 'Wed', 'Thu', 'Fri', 'Sat', 'Sun', 'Monday', 'Tuesday', 'Wednesday', 'Thursday', 'Friday', 'Saturday', 'Sunday'];
  for (const [locale, [weekdays, guide, singular, ahead, over]] of Object.entries({
    en: ['MTWTFSS', 'Today’s floor: keep 43% for 3 more days', 'Today’s floor: keep 14% for 1 more day', 'Today +5%', 'Over −5%'],
    'zh-CN': ['一二三四五六日', '今日底线：留 43% 给后续 3 天', '今日底线：留 14% 给后续 1 天', '今日余 +5%', '超支 −5%'],
    'zh-TW': ['一二三四五六日', '今日底線：留 43% 給後續 3 天', '今日底線：留 14% 給後續 1 天', '今日餘 +5%', '超支 −5%'],
    ja: ['月火水木金土日', '今日の目安：残り3日分に 43% を確保', '今日の目安：残り1日分に 14% を確保', '今日の余裕 +5%', '超過 −5%']
  })) {
    for (const key of keys) {
      const translated = translate(locale, key);
      assert.ok(translated);
      assert.equal(translated === key, locale === 'en');
    }
    assert.equal(keys.slice(5, 12).map(key => translate(locale, key)[0]).join(''), weekdays);
    assert.deepEqual(quotaMeterCopy({ expected: 3 / 7, futureActiveDays: 3, pace: 5 }, locale), { guide, status: ahead });
    assert.deepEqual(quotaMeterCopy({ expected: 3 / 7, futureActiveDays: 3, pace: -5 }, locale), { guide, status: over });
    assert.deepEqual(quotaMeterCopy({ expected: 1 / 7, futureActiveDays: 1, pace: null }, locale), { guide: singular, status: '' });
    for (const expected of [null, 0]) {
      assert.deepEqual(quotaMeterCopy({ expected, pace: null }, locale), { guide: '', status: '' });
    }
  }
});

test('sidecar cards and desktop rings sync independently in both directions', t => {
  runSidecarTest(t, `
    const { desktopToyPath, readUnifiedConfig, setUnifiedConfig, unifiedConfigPath } = await import('./scripts/runtime-paths.mjs');
    const { spawnSync } = await import('node:child_process');
    const state = routes.get('GET /api/state');
    const setting = routes.get('POST /api/presentation');
    const toggle = routes.get('POST /api/desktop-pet/toggle');
    const ring = routes.get('POST /api/context/visibility');
    const toy = routes.get('POST /api/desktop-pet/toy');
    assert.equal(state().showContext, true);
    assert.equal(state().desktopPet.active, false);
    assert.equal(toggle().display.lastActiveDesktopMask, 7);
    assert.equal(state().desktopPet.active, true);
    assert.equal(ring({ visible: false }).showContext, true);
    assert.equal(readUnifiedConfig().showContextRing, false);
    const before = state().display.revision;
    const changed = spawnSync(process.execPath, ['--input-type=module', '--eval',
      "import { setUnifiedConfig } from './scripts/runtime-paths.mjs'; if (!setUnifiedConfig({ showContextRing: true, contextRingMode: 'tokens', side: 'right', alwaysOnTop: false, showBubble: false })) process.exit(1)"
    ], { encoding: 'utf8' });
    assert.equal(changed.status, 0, changed.stderr);
    assert.equal(state().display.revision, before + 1);
    assert.equal(state().display.contextRingMode, 'tokens');
    assert.equal(state().desktopSide, 'right');
    assert.equal(state().display.alwaysOnTop, false);
    assert.equal(state().settings.showBubble, false);
    assert.equal(setting({ key: 'showSidecarContextCard', value: false }).showContext, false);
    assert.equal(setting({ key: 'showSidecarQuotaCard', value: false }).settings.showQuota, false);
    assert.deepEqual(setting({ key: 'weeklyQuotaDays', value: [0, 1, 1] }).display.weeklyQuotaDays, [1, 0]);
    assert.equal(setting({ key: 'weeklyQuotaSegmentMode', value: 'custom' }).display.weeklyQuotaSegmentMode, 'custom');
    assert.equal(setting({ key: 'weeklyQuotaSegments', value: 15 }).display.weeklyQuotaSegments, 15);
    assert.equal(setting({ key: 'weeklyQuotaSegmentMode', value: 'invalid' }).status, 400);
    assert.equal(state().display.showContextRing, true);
    assert.equal(state().display.showQuotaRing, true);
    assert.deepEqual(readJson(unifiedConfigPath), state().display);
    assert.equal(toy({ kind: 'feather' }).display.showPet, true);
    assert.equal(readJson(desktopToyPath).kind, 'feather');
    assert.equal(toy({ kind: 'invalid' }).status, 400);
    assert.equal(setting({ key: 'showPet', value: false }).display.lastActiveDesktopMask, 6);
    assert.equal(toy({ kind: 'yarn' }).status, 400);
    assert.equal(toggle().display.showPet, true);
    assert.equal(state().display.lastActiveDesktopMask, 7);
    assert.equal(toggle().display.showPet, false);
    assert.equal(state().desktopPet.running, false);
    assert.equal(toggle().display.showPet, true);
    assert.equal(state().desktopPet.running, true);
    assert.deepEqual(globalThis.desktopOperations, ['start', 'start', 'start', 'start', 'start', 'stop', 'start']);
    assert.ok(setUnifiedConfig({ scale: 0.8, language: 'ja' }));
    assert.equal(state().display.scale, 0.8);
    assert.equal(state().language, 'ja');
  `);
});

test('desktop config watcher sees atomic sidebar writes and can refresh from mtime on a tick', async t => {
  const directory = mkdtempSync(join(tmpdir(), 'gemini-p1-watch-'));
  t.after(() => rmSync(directory, { recursive: true }));
  const path = join(directory, 'unified-config.json');
  const previous = readUnifiedConfig(path);
  let received;
  const notification = new Promise(resolve => { received = resolve; });
  const monitor = watchUnifiedConfig(received, path);
  t.after(() => monitor.close());
  assert.equal(monitor.read().revision, previous.revision);
  assert.ok(setUnifiedConfig({ scale: 1.2, contextRingMode: 'tokens', showContextRing: false }, path));
  assert.equal(monitor.read().revision, previous.revision + 1);
  const observed = await Promise.race([
    notification,
    new Promise((_, reject) => {
      const timeout = setTimeout(() => reject(new Error('Desktop did not receive the configuration update')), 350);
      t.after(() => clearTimeout(timeout));
    })
  ]);
  assert.equal(observed.scale, 1.2);
  assert.equal(observed.contextRingMode, 'tokens');
  assert.equal(observed.showContextRing, false);
});

test('CTX shows a visible zero origin, a minimum nonzero arc and a single reading with its short label', () => {
  const zero = { isEmpty: true, usedPct: 0, usedTokens: 0, contextLimit: 512000 };
  assert.deepEqual(contextRingReadout(zero, 'percent'), {
    primary: '0%', secondary: 'CTX', showOrigin: true, arc: 0
  });
  assert.deepEqual(contextRingReadout(zero, 'tokens'), {
    primary: '0', secondary: 'CTX', showOrigin: true, arc: 0
  });
  assert.equal(contextRingReadout({ ...zero, usedTokens: 100, usedPct: 0.02 }, 'percent').arc, 3);
  const context = { usedPct: 12.3046875, usedTokens: 63000, contextLimit: 512000 };
  assert.deepEqual(contextReadouts(context), { usedPct: 12.3046875, percent: '12.3%', tokens: '63.0k / 512k' });
  assert.deepEqual(contextRingReadout(context, 'percent'), {
    primary: '12%', secondary: 'CTX', showOrigin: false, arc: 12.3046875
  });
  assert.deepEqual(contextRingReadout(context, 'tokens'), {
    primary: '63k', secondary: 'CTX', showOrigin: false, arc: 12.3046875
  });
  assert.equal(contextRingReadout({ usedPct: 105, usedTokens: 540000 }, 'tokens').arc, 100);
  assert.equal(contextRingReadout(null, 'percent').showOrigin, false);
  const html = readFileSync(join(root, 'desktop/index.html'), 'utf8');
  const styles = readFileSync(join(root, 'desktop/styles.css'), 'utf8');
  assert.match(html, /id="context-ring"[\s\S]*?class="quota-track"[^>]*>[\s\S]*?class="context-origin" cx="20" cy="3\.5"/);
  assert.match(styles, /#context-ring \.quota-track \{ stroke: #[a-f\d]+; \}/i);
  assert.match(styles, /\.meter \{[^}]*width: 52px[^}]*grid-template-rows: 52px/);
});

test('sidecar changes the same display and language preferences as the desktop and routes interaction cues', t => {
  runSidecarTest(t, `
    const state = routes.get('GET /api/state');
    const display = routes.get('POST /api/presentation');
    const act = routes.get('POST /api/action');
    const { readPresentation, setPresentation } = await import('./scripts/runtime-paths.mjs');
    assert.equal(state().language, 'en');
    assert.ok(setPresentation('language', 'ja'));
    assert.equal(state().language, 'ja');
    assert.equal(display({ key: 'language', value: 'zh' }).language, 'zh');
    assert.equal(readPresentation().language, 'zh');
    assert.equal(display({ key: 'showPet', value: false }).display.showPet, false);
    assert.equal(display({ key: 'showQuotaRing', value: false }).display.showQuotaRing, false);
    assert.equal(display({ key: 'showContextRing', value: false }).display.showContextRing, false);
    assert.equal(state().display.showContextRing, false);
    assert.equal(display({ key: 'sfxEnabled', value: true }).settings.sfxEnabled, true);
    assert.equal(act({ action: 'done' }).sfxCue, 'done');
    assert.equal(act({ action: 'reset_hype' }).sfxCue, 'done');
    assert.equal(act({ action: 'pet' }).sfxCue, 'pet');
    act({ action: 'coding' });
    const poke = act({ action: 'pet' });
    assert.equal(poke.sfxCue, 'poke');
    assert.match(poke.notice.text, /写代码/);
    assert.equal(poke.notice.language, 'zh');
  `);
});

test('rings-only hit regions exclude the hidden pet, transparent corners and gaps', () => {
  const element = (left, top, width, height, hidden = false) => ({
    hidden, getBoundingClientRect: () => ({ left, top, right: left + width, bottom: top + height })
  });
  const pet = element(240, 0, 304, 296, true);
  const quota = element(184, 240, 52, 52);
  const context = element(124, 240, 52, 52);
  const report = element(40, 120, 236, 96, true);
  const shapes = new Map([[quota, { circle: true }], [context, { circle: true }], [report, { cornerRadius: 14 }]]);
  const measure = () => measureVisibleHitRegions([pet, quota, context, report], shapes);
  const hit = (x, y) => hitsInteractiveRegion({ x, y }, { x: 0, y: 0 }, 1, measure());
  assert.ok(hit(210, 266));
  assert.ok(hit(150, 266));
  assert.equal(hit(185, 241), false);
  assert.equal(hit(180, 266), false);
  assert.equal(hit(320, 160), false);
  assert.equal(hit(100, 160), false);
  report.hidden = false;
  assert.ok(hit(100, 160));
  const shape = windowHitShape(measure(), 0.8);
  assert.ok(shape.some(row => row.height === 1 && row.width >= 40));
  assert.equal(hit(41, 121), false);
  assert.ok(shape.some(row => row.height === 1 && row.x === 32 && row.width >= 180));
});

test('sound scenes schedule the chime, knock, arpeggio and two bell partials', async () => {
  const oscillators = [];
  const filters = [];
  const parameter = () => ({
    values: [],
    setValueAtTime(value, time) { this.values.push([value, time]); },
    exponentialRampToValueAtTime(value, time) { this.values.push([value, time]); }
  });
  const node = () => ({ connect: next => next, disconnect() {} });
  class Audio {
    state = 'running';
    currentTime = 1;
    destination = node();
    createBiquadFilter() {
      const filter = { ...node(), frequency: {}, Q: {} };
      filters.push(filter);
      return filter;
    }
    createGain() { return { ...node(), gain: parameter() }; }
    createOscillator() {
      const oscillator = { ...node(), frequency: parameter(), start() {}, stop() {} };
      oscillators.push(oscillator);
      return oscillator;
    }
  }
  let enabled = false;
  const player = createSoundPlayer(Audio, () => enabled);
  await player.play('pet');
  assert.equal(oscillators.length, 0);
  enabled = true;
  await player.play('pet');
  await player.play('poke');
  await player.play('done');
  assert.equal(oscillators.length, 10);
  assert.deepEqual(oscillators.filter((_, index) => index % 2 === 0)
    .map(oscillator => oscillator.frequency.values[0][0]), [1046.5, 392, 523.25, 659.25, 783.99]);
  assert.ok(oscillators[0].frequency.values[1][0] < 1046.5);
  assert.ok(filters.every(filter => filter.type === 'lowpass'));
  await player.play('bell');
  assert.deepEqual(oscillators.slice(10).map(oscillator => oscillator.frequency.values[0][0]), [1760, 3520]);
  await player.play('compaction');
  await player.play('pop');
  assert.deepEqual(oscillators.slice(12).filter((_, index) => index % 2 === 0)
    .map(oscillator => oscillator.frequency.values[0][0]), [1174.66, 1567.98, 2093, 620]);
  assert.equal(soundForAction('petting'), 'pet');
  assert.equal(soundForAction('idle'), undefined);
  assert.equal(completionCue('reset_hype', 42), 42);
  assert.equal(completionCue('done', 'turn-1'), 'turn-1');
  assert.equal(completionCue('coding', 'turn-2'), null);
});

test('long successful turns earn Proud and Stop errors retain priority over milestones', t => {
  const hook = bridge(t);
  const started = hook('PreInvocation');
  assert.equal(started.turnStartedAt, started.updatedAt);
  assert.equal(started.turnToolCount, 0);
  const tool = hook('PreToolUse', { toolCall: { name: 'client:' + 'write' + 'a'.repeat(148) } });
  assert.equal(tool.state, 'coding');
  assert.equal(tool.turnToolCount, 1);
  const result = hook('PostToolUse');
  assert.equal(result.turnToolCount, 1);
  hook.seed({ ...result, turnStartedAt: result.updatedAt - 20_000 });
  assert.equal(hook('Stop').state, 'proud');

  const next = hook('PreInvocation');
  assert.notEqual(next.turnId, started.turnId);
  assert.equal(next.turnStartedAt, next.updatedAt);
  assert.equal(next.turnToolCount, 0);
  hook.seed({ ...next, turnStartedAt: next.updatedAt - 20_000, turnToolCount: 4 });
  assert.equal(hook('Stop', { terminationReason: 'ERROR' }).state, 'error');
});

test('parallel PreToolUse hooks preserve every tool call in the turn counter', async t => {
  const hook = bridge(t);
  const started = hook('PreInvocation');
  await Promise.all(Array.from({ length: 6 }, (_, index) => new Promise((resolve, reject) => {
    const child = spawn(process.execPath, [join(root, 'scripts/hook-bridge.mjs')], {
      env: { ...process.env, GEMINI_CHAN_DATA_DIR: hook.runtime }
    });
    child.on('error', reject);
    child.on('exit', code => code === 0 ? resolve() : reject(new Error('Hook exit ' + code)));
    child.stdin.end(JSON.stringify({
      conversationId: 'test-session', hookEventName: 'PreToolUse', toolCall: { name: 'exec_' + index }
    }));
  })));
  const stopped = hook('Stop');
  assert.equal(stopped.turnStartedAt, started.turnStartedAt);
  assert.equal(stopped.turnToolCount, 6);
  assert.equal(stopped.state, 'spin');
});

test('continuous work visits all four poses in each pool on a five-second beat', () => {
  assert.equal(workPoseMs, 5000);
  const phases = {
    thinking: ['brainstorm', 'notes', 'holo_panels'],
    searching: ['reading', 'notes', 'holo_panels'],
    reading: ['notes', 'thinking', 'holo_panels'],
    coding: ['holo_desk', 'holo_panels', 'thinking'],
    wrench: ['holo_panels', 'coding', 'notes']
  };
  for (const [phase, choices] of Object.entries(phases)) {
    const schedule = createPoseScheduler();
    const cycle = [phase, ...choices];
    for (let now = 0; now <= 25_000; now += 250) {
      assert.equal(schedule(phase, now), cycle[Math.floor(now / workPoseMs) % cycle.length], phase);
    }
  }
});

test('desktop recovers to search and rotates while fresh same-category hooks keep arriving', t => {
  const hook = bridge(t);
  const toolCall = { name: 'search_web' };
  const failure = hook('PostToolUse', { toolCall, exitCode: 1 });
  const retry = hook('PreToolUse', { toolCall });
  let now = retry.updatedAt;
  const desktop = createAntigravityAdapter(loadCharacter({ ...characterPack, customQuotesPath: undefined }), {
    stateFile: join(hook.runtime, 'state.json'), quotaFile: join(hook.runtime, 'quota-snapshot.json'),
    clock: () => now
  });
  const snap = () => desktop.snapshot(false, undefined, false);
  assert.equal(snap().pose, 'error');
  now = failure.errorUntil;
  assert.equal(snap().pose, 'sweat');
  assert.equal(snap().work, 'searching');
  now = failure.recoveryUntil - 1;
  assert.equal(snap().pose, 'sweat');
  now++;
  assert.equal(snap().pose, 'searching');
  assert.equal(snap().work, 'searching');

  for (let elapsed = 1000; elapsed <= 20_000; elapsed += 1000) {
    now = failure.recoveryUntil + elapsed;
    hook.seed({ ...retry, event: elapsed % 2000 ? 'PreToolUse' : 'PostToolUse',
      eventId: 'search-' + elapsed, updatedAt: now, errorUntil: null, recoveryUntil: null });
    const snapshot = snap();
    assert.equal(snapshot.pose, ['searching', 'reading', 'holo_panels', 'notes'][Math.floor(elapsed / workPoseMs) % 4]);
    assert.equal(snapshot.work, 'searching');
  }
  assert.equal(leasedWork({ ...retry, state: 'sweat', turnHadError: true }, now), 'searching');
});

test('pose gate commits the latest phase at five seconds and suppresses brief idle gaps', () => {
  assert.equal(minPoseDwellMs, 5000);
  assert.equal(workToIdleHoldMs, 2200);
  const schedule = createPoseScheduler();
  assert.equal(schedule('coding', 0), 'coding');
  assert.equal(schedule('reading', 800), 'coding');
  assert.equal(schedule('wrench', 1600), 'coding');
  assert.equal(schedule('searching', 4999), 'coding');
  assert.equal(schedule('searching', 5000), 'searching');
  assert.equal(schedule('idle', 5100), 'searching');
  assert.equal(schedule('searching', 5200), 'searching');
  assert.equal(schedule('idle', 9500), 'searching');
  assert.equal(schedule('idle', 11699), 'searching');
  assert.equal(schedule('idle', 11700), 'idle');

  assert.equal(schedule('coding', 11701), 'coding');
  assert.equal(schedule('wrench', 11702), 'coding');
  assert.equal(schedule('error', 11703), 'error');
  assert.equal(schedule('sweat', 11704), 'sweat');
  assert.equal(schedule('petting', 11705, { immediate: true }), 'petting');
  assert.equal(schedule('coding', 11706), 'coding');
  assert.equal(schedule('done', 11707), 'done');
  assert.equal(schedule('reading', 11708), 'reading');
  assert.equal(schedule('proud', 11709), 'proud');
  assert.equal(schedule('reading', 11710), 'reading');
  assert.equal(schedule('spin', 11711), 'spin');
});

test('desktop shares the 90s work lease and keeps logical work separate from silent rotation', t => {
  assert.equal(workLeaseMs, 90_000);
  const hook = bridge(t);
  let now = Date.now();
  const start = hook('PreInvocation');
  const adapter = createAntigravityAdapter(loadCharacter({ ...characterPack, customQuotesPath: undefined }), {
    stateFile: join(hook.runtime, 'state.json'), quotaFile: join(hook.runtime, 'quota-snapshot.json'),
    clock: () => now, random: () => 0.5
  });
  const playback = createActionPlayback({}, () => now);
  const announce = createEventBubbles();
  const get = () => adapter.snapshot(false, 'gemini:5h', false);
  now = start.updatedAt;
  assert.equal(playback.resolve(get()), 'thinking');
  assert.equal(announce(get(), now).id, 'thinking');
  now += 5000;
  const rotated = get();
  assert.equal(playback.resolve(rotated), 'brainstorm');
  assert.equal(rotated.work, 'thinking');
  assert.equal(announce(rotated, now), null);
  for (const [language, thinkingLine] of [['en', /thinking/], ['zh', /思路/], ['zh-TW', /思路/], ['ja', /考え中/]]) {
    const reaction = createPetPokes().react(rotated.work, now, language);
    assert.equal(reaction.id, 'sweat');
    assert.match(reaction.text, thinkingLine);
  }
  now = start.updatedAt + 89_999;
  assert.equal(leasedWork(start, now), 'thinking');
  assert.equal(get().work, 'thinking');
  const lastPose = get().pose;
  now++;
  assert.equal(leasedWork(start, now), null);
  assert.equal(playback.resolve(get()), lastPose);
  now += minPoseDwellMs - 2;
  assert.equal(playback.resolve(get()), lastPose);
  now++;
  assert.equal(playback.resolve(get()), 'idle');
});

test('character drag temporarily shows dangling and release restores the current pose', () => {
  assert.equal(dragAction({ character: true, moving: false }, 'coding'), 'coding');
  assert.equal(dragAction({ character: false, moving: true }, 'coding'), 'coding');
  assert.equal(dragAction({ character: true, moving: true }, 'coding'), 'dangling');
  assert.equal(dragAction(null, 'coding'), 'coding');
});

test('idle rotation offers right-facing edge peek only near the screen’s left edge', () => {
  const area = { x: -1280, y: 0, width: 1280, height: 800 };
  const config = { showPet: true, side: 'left', scale: 1 };
  const near = x => {
    const placed = placeDesktopWindow({ x, y: 200 }, area, config);
    return petNearHorizontalEdge(placed, placed.side, placed.scale, config, area);
  };
  assert.equal(near(-2000), true);
  assert.equal(near(-960), false);
  assert.equal(near(-100), false);
  for (const [nearEdge, expected] of [[false, 'reading'], [true, 'edge_peek']]) {
    let now = 0;
    const playback = createActionPlayback({}, () => now, { actions, random: () => 0 });
    assert.equal(playback.resolve({ state: 'idle' }, { nearEdge }), 'idle');
    now = 6_000;
    assert.equal(playback.resolve({ state: 'idle' }, { nearEdge }), expected);
  }
  let now = 0;
  const playback = createActionPlayback({}, () => now, { actions, random: () => 0.999 });
  assert.equal(playback.resolve({ state: 'idle' }, { nearEdge: false }), 'idle');
  now = 11_000;
  assert.notEqual(playback.resolve({ state: 'idle' }, { nearEdge: false }), 'edge_peek');
});

test('feeding is a localized one-shot and errors take priority', () => {
  assert.equal(translate('zh', 'Feed Tokens'), '投喂 Token');
  assert.equal(translate('zh-TW', 'Feed Tokens'), '投餵 Token');
  assert.equal(translate('ja', 'Feed Tokens'), 'トークンをあげる');
  const playback = createActionPlayback({ lockAction: true, pinned: 'coding' }, () => 100);
  const { oneShot } = actions.find(action => action.id === 'eat_tokens');
  playback.select('eat_tokens', { oneShot });
  assert.equal(playback.resolve({ state: 'idle' }), 'eat_tokens');
  assert.ok(playback.finishOneShot(playback.oneShotToken));
  assert.equal(playback.resolve({ state: 'idle' }), 'coding');
  const auto = createActionPlayback({}, () => 100);
  auto.select('eat_tokens', { oneShot });
  assert.equal(auto.resolve({ state: 'error' }), 'error');
  assert.equal(auto.oneShotToken, undefined);
});

test('token feedback fires once per successful turn at 15k tokens and ignores other sessions', t => {
  const hook = bridge(t);
  const started = hook('PreInvocation');
  const stopped = hook('Stop');
  assert.equal(stopped.completedTurnId, started.turnId);
  const reaction = createTokenReward();
  const sample = (hook, usedTokens, state = hook.state) => ({
    ...hook, state, context: { conversationId: hook.conversationId, usedTokens }
  });
  assert.equal(reaction(sample(started, 10_000)), false);
  assert.equal(reaction(sample(started, 30_000)), false);
  assert.equal(reaction(sample(stopped, 24_999)), false);
  assert.equal(reaction(sample(stopped, 30_000, 'error')), false);
  assert.equal(reaction(sample(stopped, 25_000)), true);
  assert.equal(reaction(sample(stopped, 35_000)), false);
  assert.equal(reaction(sample(started, 10_000)), false);
  assert.equal(reaction(sample({ ...stopped, conversationId: 'other' }, 35_000)), false);
  assert.equal(reaction(sample(stopped, 35_000)), false);
  hook('PreInvocation');
  hook('PostToolUse', { toolCall: { name: 'run_command' }, exitCode: 1 });
  const failed = hook('Stop');
  assert.ok(failed.errorUntil > failed.updatedAt);
  assert.equal(failed.completedTurnId, undefined);
});

test('sidebar rotates silently, gates rapid hooks and acknowledges welcome and milestone clips', t => {
  runSidecarTest(t, `
    const { hookStatePath } = await import('./scripts/runtime-paths.mjs');
    const state = routes.get('GET /api/state');
    const finish = routes.get('POST /api/action/finished');
    const time = new Date(2026, 11, 8, 15).getTime();
    Date.now = () => time + globalThis.advanceClock;
    const tool = (state, eventId) => writeJson(hookStatePath, {
      event: 'PreToolUse', eventId, state, turnId: 'turn', updatedAt: Date.now()
    });
    writeJson(hookStatePath, { event: 'SessionStart', state: 'wave', eventId: 'welcome', updatedAt: time, until: time + 6000 });
    const welcome = state();
    assert.equal(welcome.state, 'wave');
    assert.equal(finish({ token: welcome.oneShotToken }).state, 'idle');
    tool('coding', 'edit');
    const coding = state();
    assert.equal(coding.state, 'coding');
    globalThis.advanceClock = 10_000;
    const rotated = state();
    assert.ok(['holo_desk', 'holo_panels'].includes(rotated.state));
    assert.equal(rotated.work, 'coding');
    assert.equal(rotated.notice, null);
    tool('wrench', 'command');
    assert.equal(state().state, rotated.state);
    globalThis.advanceClock += 5000;
    assert.equal(state().state, 'wrench');
    assert.equal(state().work, 'wrench');
    writeJson(hookStatePath, { event: 'Stop', state: 'spin', eventId: 'reward', updatedAt: Date.now(), until: Date.now() + 6000 });
    const reward = state();
    assert.equal(reward.state, 'spin');
    assert.equal(finish({ token: welcome.oneShotToken }).state, 'spin');
    assert.equal(finish({ token: reward.oneShotToken }).state, 'idle');
  `, { controlledClock: true });
});

test('sidebar holds sweat, headpats and spin through polling, hook changes and late decoding', t => {
  runSidecarTest(t, `
    const { hookStatePath } = await import('./scripts/runtime-paths.mjs');
    const state = routes.get('GET /api/state');
    const act = routes.get('POST /api/action');
    const finish = routes.get('POST /api/action/finished');
    const tick = ms => { globalThis.advanceClock += ms; return state(); };
    const hook = (state, eventId, extra = {}) => writeJson(hookStatePath, {
      state, eventId, event: 'PreToolUse', updatedAt: Date.now(), ...extra
    });
    hook('coding', 'edit');
    const sweat = act({ action: 'pet' });
    assert.equal(sweat.state, 'sweat');
    assert.ok(sweat.oneShotToken);
    assert.equal(tick(1600).oneShotToken, sweat.oneShotToken);
    assert.equal(act({ action: 'pet' }).oneShotToken, sweat.oneShotToken);
    hook('reading', 'read');
    assert.equal(tick(3900).oneShotToken, sweat.oneShotToken);
    assert.notEqual(finish({ token: sweat.oneShotToken }).state, 'sweat');

    hook('idle', 'stopped', { event: 'Stop' });
    const pat = act({ action: 'pet' });
    assert.match(pat.state, /^(?:petting|pet_nuzzle)$/);
    assert.equal(tick(2400).oneShotToken, pat.oneShotToken);
    assert.equal(tick(2600).oneShotToken, pat.oneShotToken);
    hook('error', 'failed', { errorUntil: Date.now() + 3200 });
    const error = state();
    assert.equal(error.state, 'error');
    assert.notEqual(error.oneShotToken, pat.oneShotToken);
    assert.equal(finish({ token: pat.oneShotToken }).oneShotToken, error.oneShotToken);
    assert.equal(tick(5000).oneShotToken, error.oneShotToken);
    finish({ token: error.oneShotToken });

    hook('spin', 'reward', { event: 'Stop', until: Date.now() + 6000 });
    const spin = state();
    assert.equal(spin.state, 'spin');
    assert.equal(tick(1900).oneShotToken, spin.oneShotToken);
    hook('thinking', 'next-turn');
    assert.equal(tick(4200).oneShotToken, spin.oneShotToken);
    assert.equal(finish({ token: spin.oneShotToken }).state, 'thinking');
    assert.equal(state().state, 'thinking');
  `, { controlledClock: true });
});

test('sidebar resumes reading after a bounded automatic Crunching reaction', t => {
  runSidecarTest(t, `
    const { hookStatePath } = await import('./scripts/runtime-paths.mjs');
    const state = routes.get('GET /api/state');
    const finish = routes.get('POST /api/action/finished');
    const tick = ms => { globalThis.advanceClock += ms; return state(); };
    const errorUntil = Date.now() + 3200;
    const recoveryUntil = errorUntil + 5000;
    writeJson(hookStatePath, { state: 'reading', turnId: 'turn', eventId: 'read',
      updatedAt: Date.now(), errorUntil, recoveryUntil });
    const error = state();
    assert.equal(error.state, 'error');
    assert.equal(tick(5000).state, 'error');
    const recovering = finish({ token: error.oneShotToken });
    assert.equal(recovering.state, 'sweat');
    assert.equal(recovering.work, 'reading');
    assert.equal(tick(3000).state, 'sweat');
    assert.equal(tick(350).state, 'reading');
    assert.match(tick(5000).state, /^(?:reading_scroll|holo_panels|notes)$/);
  `, { controlledClock: true });
});

test('clip locks delay pose changes, consume stale sources and recover from a missing receipt', () => {
  const clips = createClipPlayback();
  const events = [];
  const sweat = { id: 'sweat', key: 'tap', complete: now => events.push(now) };
  const locked = clips.resolve(sweat, 0);
  assert.equal(clips.resolve(undefined, 1600), locked);
  assert.equal(clips.resolve(undefined, 9000), locked);
  const pout = { id: 'pout_turn', key: 'streak' };
  const escalated = clips.resolve(pout, 9100, { interrupt: true });
  assert.deepEqual(events, [9100]);
  assert.equal(clips.finish(locked.token, 9200), false);
  assert.equal(clips.resolve(pout, 9100 + clipTimeoutMs), undefined);
  assert.equal(clips.finish(escalated.token, 22_000), false);
});

test('finished hook clips stay consumed when two conversations alternate', () => {
  const hooks = createHookOneShots();
  for (const state of ['wave', 'spin', 'done', 'proud']) {
    const first = { state, eventId: state + ':first', until: 6000 };
    const second = { state, eventId: state + ':second', until: 6000 };
    assert.equal(hooks.resolve(first, 100).token, first.eventId);
    hooks.finish(first.eventId);
    assert.equal(hooks.resolve(second, 200).token, second.eventId);
    hooks.finish(second.eventId);
    assert.deepEqual(hooks.resolve(first, 500), { state: 'idle' });
    assert.deepEqual(hooks.resolve(second, 500), { state: 'idle' });
  }
});

test('duplicate Stop hooks leave the same spin event and deadline in place', t => {
  const hook = bridge(t);
  hook('PreInvocation');
  for (let i = 0; i < 4; i++) hook('PreToolUse', { toolCall: { name: 'run_command' } });
  const spin = hook('Stop');
  assert.equal(spin.state, 'spin');
  assert.deepEqual(hook('Stop'), spin);
});

test('desktop acknowledges only the current hook one-shot token', t => {
  const hook = bridge(t);
  let now = Date.now();
  const welcome = hook('SessionStart');
  now = welcome.updatedAt;
  const adapter = createAntigravityAdapter(loadCharacter({ ...characterPack, customQuotesPath: undefined }), {
    stateFile: join(hook.runtime, 'state.json'), quotaFile: join(hook.runtime, 'quota-snapshot.json'),
    clock: () => now
  });
  const playback = createActionPlayback({}, () => now);
  const resolve = () => playback.resolve(adapter.snapshot(false, 'gemini:5h', false));
  assert.equal(resolve(), 'wave');
  assert.equal(playback.oneShotToken, welcome.eventId);
  adapter.finishOneShot(welcome.eventId);
  assert.equal(resolve(), 'idle');
  hook.seed({ state: 'spin', event: 'Stop', eventId: 'reward', until: now + 6000, updatedAt: now });
  assert.equal(resolve(), 'spin');
  assert.equal(playback.oneShotToken, 'reward');
  adapter.finishOneShot('reward');
  assert.equal(resolve(), 'idle');
});

function mockVideoSlot() {
  const classList = new Set();
  classList.remove = id => classList.delete(id);
  return {
    classList, readyState: 0, duration: 5, currentTime: 0, paused: true,
    pause() { this.paused = true; },
    async play() { this.paused = false; },
    removeAttribute() { this.src = ''; },
    load() { this.currentSrc = ''; this.readyState = 0; this.ended = false; },
    decode() { this.currentSrc = this.src; this.readyState = 2; this.currentTime = 0; this.onloadeddata(); },
    end() { this.ended = this.paused = true; this.onended(); }
  };
}

test('A/B video slots keep the old frame through the fade and apply action rates', t => {
  t.mock.timers.enable({ apis: ['setTimeout'] });
  const character = loadCharacter({ ...characterPack, customQuotesPath: undefined });
  const byId = id => character.actions.find(action => action.id === id);
  for (const id of ['spin', 'reset_hype', 'running', 'done']) {
    assert.ok(actionPlaybackRate(byId(id)) >= 1.18 && actionPlaybackRate(byId(id)) <= 1.25);
  }
  assert.equal(actionPlaybackRate(byId('idle')), 1);
  assert.equal(actionPlaybackRate({ playbackRate: -1 }), 1);
  const a = mockVideoSlot(), b = mockVideoSlot(), ended = [];
  let fallback;
  const video = createVideoSlots([a, b], {
    showFallback: action => { fallback = action.id; }, hideFallback: () => { fallback = undefined; },
    onEnded: token => ended.push(token)
  });
  const action = id => ({ ...byId(id), video: id + '.webm' });
  video.sync(true, true);
  video.load(action('idle'));
  assert.equal(fallback, 'idle');
  a.decode();
  assert.ok(a.classList.has('current'));
  video.load(action('running'));
  const stale = b.onloadeddata;
  video.load(action('spin'), 42);
  stale();
  assert.ok(a.classList.has('current') && !b.classList.has('current'));
  b.decode();
  assert.equal(b.playbackRate, 1.25);
  assert.equal(b.loop, false);
  assert.ok(b.classList.has('current') && !a.classList.has('current'));
  t.mock.timers.tick(139);
  assert.equal(a.src, 'idle.webm');
  assert.equal(a.paused, false);
  t.mock.timers.tick(1);
  assert.equal(a.src, '');
  assert.equal(a.paused, true);
  assert.equal(fallback, undefined);
  b.currentTime = 2;
  video.load(action('spin'), 42);
  video.sync(false, true);
  video.sync(true, false);
  video.sync(true, true);
  assert.equal(b.currentTime, 2);
  assert.ok(b.classList.has('current'));
  b.onended(); // A queued event for a source that has since changed.
  assert.deepEqual(ended, []);
  b.ended = true;
  b.onended();
  b.onended();
  assert.deepEqual(ended, [42]);
  video.load(action('done'));
  a.onerror();
  assert.equal(fallback, 'done');
  assert.equal(video.hasVideo, false);

  video.load(action('sleeping'));
  a.decode();
  video.load(action('dangling'));
  b.decode();
  t.mock.timers.tick(70);
  video.load(action('music'), undefined, false, true);
  a.decode();
  t.mock.timers.tick(70);
  assert.equal(a.src, 'music.webm');
  assert.equal(a.loop, true);
  assert.equal(b.src, 'dangling.webm');
  t.mock.timers.tick(70);
  assert.equal(b.src, '');
});

test('desktop switches at the loop boundary, retains only the latest target, and bypasses it for interruptions', t => {
  t.mock.timers.enable({ apis: ['setTimeout'] });
  const a = mockVideoSlot(), b = mockVideoSlot();
  const video = createVideoSlots([a, b], { showFallback() {}, hideFallback() {}, onEnded() {} });
  const choose = (id, token, immediate) => video.load({ id, video: id + '.webm' }, token, false, immediate);
  video.sync(true, true);
  choose('coding');
  a.decode();
  a.currentTime = 2;
  choose('reading');
  assert.equal(a.loop, false);
  assert.equal(b.src, undefined);
  choose('coding');
  assert.equal(a.loop, true);
  choose('reading');
  choose('idle');
  assert.equal(b.src, undefined);
  a.end();
  assert.equal(b.src, 'idle.webm');
  b.decode();
  choose('thinking');
  assert.equal(a.src, 'thinking.webm', 'work starts immediately from idle');
  a.decode();
  a.currentTime = 2;
  choose('reading');
  t.mock.timers.tick(4499);
  assert.notEqual(b.src, 'reading.webm');
  t.mock.timers.tick(1);
  assert.equal(b.src, 'reading.webm', 'missing ended event uses the remaining-time deadline');
  b.decode();
  choose('coding');
  assert.equal(b.loop, false);
  video.sync(false, true);
  assert.equal(a.src, 'coding.webm', 'hiding flushes the pending transition');
  video.sync(true, true);
  a.decode();
  for (const [id, token, immediate] of [['error', 1], ['petting', 2], ['sweat', 3, true], ['thinking', undefined, true]]) {
    choose(id, token, immediate);
    assert.equal(a.loop, true, id);
    assert.equal(b.src, id + '.webm');
    b.decode();
    choose('coding', undefined, true);
    a.decode();
  }
  choose('dangling');
  assert.equal(b.src, 'dangling.webm');
  b.decode();
  b.currentTime = 1.2;
  choose('idle');
  assert.equal(a.src, 'idle.webm', 'releasing a drag exits dangling immediately instead of floating until loop end');
  a.decode();
  choose('sleeping');
  assert.equal(b.src, 'sleeping.webm');
  b.decode();
  b.currentTime = 2.4;
  choose('thinking');
  assert.equal(a.src, 'thinking.webm', 'waking from sleeping starts work or interaction immediately');
  a.decode();
  a.currentTime = 1.5;
  choose('idle');
  assert.equal(a.loop, false, 'work-to-idle still waits for loop boundary');
  video.flush();
  assert.equal(b.src, 'idle.webm', 'flush completes a pending work-to-idle transition immediately when a toy starts');
});

test('a pose transition at the start of a repeated video does not wait for another full loop', t => {
  t.mock.timers.enable({ apis: ['setTimeout'] });
  const element = { loop: true, currentTime: 0.12, duration: 5, playbackRate: 1,
    played: { length: 1, end: () => 4.97 } };
  const target = { action: { id: 'thinking_chin' } };
  const front = { action: { id: 'thinking' }, element };
  const boundary = createLoopBoundary(() => assert.fail('unexpected deferred transition'));
  assert.equal(boundary.defer(front, target, { moving: true }), false);
  assert.equal(element.loop, true);

  element.played.end = () => 0.12;
  assert.equal(boundary.defer(front, target, { moving: true }), true);
  assert.equal(element.loop, false);
  boundary.clear();
});

test('feather wand separates grip and tail inertia and classifies distance, flicks and cooldown', () => {
  const step = createWandPhysics();
  const start = step({ x: 100, y: 90 }, 1, 0);
  const firstCurve = start.string;
  const next = step({ x: 200, y: 90 }, 1, 1 / 60);
  assert.ok(next.handlePos.x > 100 && next.plumePos.x - 14 < next.handlePos.x);
  assert.notEqual(next.string, firstCurve);
  assert.match(next.string, /^M.*Q/);
  for (let i = 0; i < 120; i++) step({ x: 200, y: 90 }, 1, 1 / 60);
  assert.ok(Math.abs(next.plumePos.x - 214) < 0.1);

  assert.deepEqual(featherGesture(221, 0, 1500), { inReach: false, pounce: false, tilt: 0 });
  assert.equal(featherGesture(220, 0, 0).inReach, true);
  assert.equal(featherGesture(94, 0, 0).pounce, true);
  assert.deepEqual(featherGesture(-130, 0, 0), { inReach: true, pounce: false, tilt: -10 });
  assert.equal(featherGesture(180, 0, 800).pounce, true);

  assert.equal(toyCooldownMs, 3200);
  const toy = createToyPlay(() => 0);
  toy.select('feather');
  assert.equal(toy.approach('idle', 0).action, 'spin');
  assert.equal(toy.playbackToken, 'toy:1');
  assert.equal(toy.finish('toy:1', 4000), true);
  assert.equal(toy.approach('idle', 7199), null);
  assert.equal(toy.approach('idle', 7200).action, 'magic');
  assert.equal(toy.playbackToken, 'toy:2');
  assert.equal(toy.finish('stale', 7200), false);
  assert.equal(toy.resolve('idle', 7200 + oneShotMs - 1), 'magic');
  assert.equal(toy.resolve('idle', 7200 + oneShotMs), null);
});

test('a yarn ball staying in range reports only one approach until it leaves', t => {
  for (const [name, value] of [['innerWidth', 1200], ['innerHeight', 900]]) {
    const previous = Object.getOwnPropertyDescriptor(globalThis, name);
    Object.defineProperty(globalThis, name, { configurable: true, value });
    t.after(() => {
      if (previous) Object.defineProperty(globalThis, name, previous);
      else delete globalThis[name];
    });
  }
  const button = new EventTarget();
  button.querySelector = () => null;
  button.style = { removeProperty() {} };
  button.dataset = {};
  const pet = { getBoundingClientRect: () => ({ left: 300, top: 400, width: 100, height: 150, bottom: 550 }) };
  const approaches = [];
  const renderer = createToyRenderer(button, pet, { matches: false }, manual => approaches.push(manual));
  renderer.render('yarn');
  renderer.draw(0); // Start outside the proximity threshold.
  approaches.length = 0;
  renderer.draw(Math.PI * 500);
  renderer.draw(3 * Math.PI * 500);
  renderer.draw(7 * Math.PI * 500);
  assert.equal(approaches.length, 1);
  renderer.draw(0);
  renderer.draw(Math.PI * 500);
  assert.equal(approaches.length, 2);
  button.dispatchEvent(new Event('click'));
  assert.deepEqual(approaches, [undefined, undefined, true]);
});

test('looping ambient actions and yarn bursts keep playing until their own deadlines', () => {
  let now = 0;
  const playback = createActionPlayback({ lockAction: false }, () => now, {
    random: () => 0, actions: [actions.find(action => action.id === 'coffee')]
  });
  const resolve = () => playback.resolve({ state: 'idle' });
  assert.equal(resolve(), 'idle');
  now = 6_000;
  assert.equal(resolve(), 'coffee');
  assert.equal(playback.oneShotToken, undefined);
  assert.equal(playback.finishOneShot('stale'), false);
  now = 13_999;
  assert.equal(resolve(), 'coffee');
  now = 14_000;
  assert.equal(resolve(), 'idle');

  const toy = createToyPlay(() => .99);
  toy.select('yarn');
  assert.equal(toy.approach('idle', 0).action, 'spin');
  assert.equal(toy.playbackToken, 'toy:1');
  assert.equal(toy.resolve('idle', 4999), 'spin');
  assert.equal(toy.finish('toy:1', 4000), true);
  assert.equal(toy.resolve('idle', 5000), null);
  assert.equal(toy.approach('idle', 7199), null);
  assert.equal(toy.approach('idle', 7200).action, 'running');
  assert.equal(toy.playbackToken, 'toy:2');
  assert.equal(toy.resolve('idle', 7200 + oneShotMs - 1), 'running');
  assert.equal(toy.resolve('idle', 7200 + oneShotMs), null);
});

test('desktop parent watchdog ignores standalone launches and exits only after ESRCH', () => {
  for (const value of [undefined, '', '-1', '1', '3.5', String(process.pid)]) {
    assert.equal(watchDesktopParent(value, () => {}, { schedule: () => assert.fail('Scheduled for invalid PID') }), undefined);
  }
  let check;
  let error;
  let quits = 0;
  const stop = watchDesktopParent('185', () => { quits++; }, {
    signal(pid, signal) {
      assert.deepEqual([pid, signal], [185, 0]);
      if (error) throw Object.assign(new Error(error), { code: error });
    },
    schedule(callback, milliseconds) {
      assert.equal(milliseconds, 3000);
      check = callback;
      return { unref() {} };
    }
  });
  check();
  error = 'EPERM';
  check();
  assert.equal(quits, 0);
  error = 'ESRCH';
  check();
  assert.equal(quits, 1);
  stop();
});

test('watchDesktopParent rebinds to a restarted host and currentDesktopHost returns null for orphans', t => {
  const { runtime } = bridge(t);
  const hostPath = join(runtime, 'desktop-host.json');
  writeJson(hostPath, { hostPid: 200, sidecarPid: 201 });
  const dead = new Set();
  const signal = pid => {
    if (dead.has(pid)) throw Object.assign(new Error('gone'), { code: 'ESRCH' });
  };
  assert.equal(currentDesktopHost(100, hostPath, signal), 200);
  let check;
  let quits = 0;
  const stop = watchDesktopParent('100', () => { quits++; }, {
    hostPath, signal,
    schedule(callback) { check = callback; return { unref() {} }; }
  });
  writeJson(hostPath, { hostPid: 300, sidecarPid: 301 });
  check();
  assert.equal(quits, 0);
  dead.add(301);
  check();
  assert.equal(quits, 1);
  dead.add(300);
  dead.add(100);
  assert.equal(currentDesktopHost(100, hostPath, signal), null);
  stop();
});

test('electronExecutable and launchDesktopDetached anchor executables to approved install roots', t => {
  const { runtime } = bridge(t);
  const approvedRoot = join(runtime, 'approved-runtime');
  const unapprovedCheckout = join(runtime, 'unapproved-checkout');
  const sibling = join(runtime, 'sibling-desktop');
  const launcherPath = join(runtime, 'desktop-launcher.json');
  const pidPath = join(runtime, 'desktop-pet.pid');
  mkdirSync(sibling, { recursive: true });
  writeJson(join(sibling, 'package.json'), {});
  const makeElectron = dir => {
    const bin = join(dir, 'node_modules', '.bin');
    const electron = join(dir, 'node_modules', 'electron');
    const dist = join(electron, 'dist');
    mkdirSync(bin, { recursive: true });
    mkdirSync(dist, { recursive: true });
    writeJson(join(dir, 'package.json'), {});
    const exeName = process.platform === 'darwin'
      ? join('Electron.app', 'Contents', 'MacOS', 'Electron')
      : process.platform === 'win32' ? 'electron.exe' : 'electron';
    writeFileSync(join(bin, process.platform === 'win32' ? 'electron.cmd' : 'electron'), '');
    writeFileSync(join(electron, 'path.txt'), exeName);
    const exe = join(dist, exeName);
    mkdirSync(dirname(exe), { recursive: true });
    writeFileSync(exe, '', { mode: 0o755 });
    return exe;
  };
  makeElectron(unapprovedCheckout);
  writeJson(launcherPath, { desktopDir: unapprovedCheckout });
  assert.equal(electronExecutable(unapprovedCheckout, process.platform, { approvedRoots: [approvedRoot] }), undefined);
  assert.equal(launchDesktopDetached(sibling, {
    launcherPath, pidPath, runtimeDir: approvedRoot, signal: () => {},
    launch: () => assert.fail('Unapproved checkout executable must not launch')
  }), false);

  const approvedExe = makeElectron(approvedRoot);
  assert.equal(electronExecutable(approvedRoot, process.platform, { approvedRoots: [approvedRoot] }), approvedExe);
  const missingSibling = join(runtime, 'missing-sibling-desktop');
  assert.equal(launchDesktopDetached(missingSibling, {
    launcherPath, pidPath, runtimeDir: approvedRoot, signal: () => {},
    launch: () => assert.fail('Unapproved checkout appDirectory must not launch')
  }), false);
  let launchedFile;
  assert.equal(launchDesktopDetached(sibling, {
    launcherPath, pidPath, runtimeDir: approvedRoot, signal: () => {},
    launch(file) { launchedFile = file; return { once() {}, unref() {} }; }
  }), true);
  assert.equal(launchedFile, approvedExe);
});

test('dead and incomplete stale locks are reclaimed, while a live owner keeps its lock past two seconds', t => {
  const { runtime } = bridge(t);
  const config = join(runtime, 'unified-config.json');
  const lock = config + '.lock';
  const exited = spawnSync(process.execPath, ['-e', '']);
  assert.equal(exited.status, 0);
  writeFileSync(lock, exited.pid + ':' + Date.now());
  assert.equal(setUnifiedConfig({ side: 'right' }, config), true);
  assert.equal(existsSync(lock), false);
  const held = process.pid + ':' + (Date.now() - 2100);
  writeFileSync(lock, held);
  assert.equal(setUnifiedConfig({ side: 'left' }, config), false);
  assert.equal(readFileSync(lock, 'utf8'), held);
  assert.equal(readUnifiedConfig(config).side, 'right');
  writeFileSync(lock, '');
  const past = (Date.now() - 3000) / 1000;
  utimesSync(lock, past, past);
  assert.ok(setUnifiedConfig({ side: 'left' }, config));
  assert.equal(existsSync(lock), false);
});

test('Windows file locks retry transient opens and deletes, close before unlink, and surface unexpected errors', t => {
  const { runtime } = bridge(t);
  const result = spawnSync(process.execPath, ['--input-type=module', '--eval', String.raw`
    import assert from 'node:assert/strict';
    import fs from 'node:fs';
    import { syncBuiltinESMExports } from 'node:module';
    import { join } from 'node:path';
    Object.defineProperty(process, 'platform', { value: 'win32' });
    const path = join(process.argv[1], 'config.json');
    const lock = path + '.lock';
    const { openSync, closeSync, unlinkSync } = fs;
    const failure = code => Object.assign(new Error(code), { code });
    const contention = ['EACCES', 'EPERM', 'EBUSY'];
    const attempts = [];
    let openErrors = [...contention];
    let deleteErrors = [...contention];
    let heldFd;
    fs.openSync = (file, flags, ...args) => {
      if (file !== lock || flags !== 'wx') return openSync(file, flags, ...args);
      if (openErrors.length) throw failure(openErrors.shift());
      heldFd = openSync(file, flags, ...args);
      return heldFd;
    };
    fs.closeSync = fd => {
      if (fd === heldFd) {
        attempts.push('close');
        heldFd = undefined;
      }
      closeSync(fd);
    };
    fs.unlinkSync = file => {
      if (file === lock) {
        attempts.push('unlink');
        if (heldFd !== undefined) throw failure('EPERM');
        if (deleteErrors.length) throw failure(deleteErrors.shift());
      }
      unlinkSync(file);
    };
    syncBuiltinESMExports();
    const { withFileLock } = await import('./scripts/runtime-paths.mjs');
    fs.writeFileSync(lock, '0:' + (Date.now() - 3000));
    assert.equal(withFileLock(path, () => 'updated'), 'updated');
    assert.deepEqual(openErrors, []);
    assert.deepEqual(deleteErrors, []);
    assert.deepEqual(attempts, ['unlink', 'unlink', 'unlink', 'unlink', 'close', 'unlink']);
    assert.equal(fs.existsSync(lock), false);
    openErrors = ['EIO'];
    assert.throws(() => withFileLock(path, () => assert.fail()), { code: 'EIO' });
    fs.writeFileSync(lock, '0:' + (Date.now() - 3000));
    deleteErrors = ['EIO'];
    assert.throws(() => withFileLock(path, () => assert.fail()), { code: 'EIO' });
  `, runtime], { cwd: root, encoding: 'utf8', timeout: 3000 });
  assert.ifError(result.error);
  assert.equal(result.status, 0, result.stderr);
});

test('hook state isolates live conversations, prunes old slots and migrates the flat format', t => {
  const hook = bridge(t);
  const path = join(hook.runtime, 'state.json');
  const active = join(hook.runtime, 'active-conversation.json');
  const start = Date.now();
  hook.seed({ state: 'thinking', conversationId: 'old-chat', updatedAt: start - 60 * 60_000 });
  assert.equal(readHookState(path, active, start), null);
  hook.seed({ state: 'thinking', conversationId: 'flat-chat', updatedAt: start });
  assert.equal(readHookState(path, active, start).state, 'thinking');
  const parent = hook('PreInvocation', { conversationId: 'parent' });
  hook('PreToolUse', { conversationId: 'child', toolCall: { name: 'exec_command' } });
  const now = Date.now();
  reportVisibleConversation({ conversationId: 'parent', activatedAt: now }, active, now);
  assert.equal(readHookState(path, active, now).turnId, parent.turnId);
  assert.equal(readHookState(path, active, now + 5000).conversationId, 'child');
  assert.equal(readHookState(path, active, now, 'missing-chat'), null);
  const adapter = createAntigravityAdapter({ actions: [], quotes: {} }, {
    stateFile: path, quotaFile: join(hook.runtime, 'no-quotas'), activeConversationFile: active, clock: () => now
  });
  assert.equal(adapter.snapshot(false, undefined, false).work, 'thinking');
});

test('rapid Stop events retain active terminal leases until their 180-second expiry', t => {
  runSidecarTest(t, `
    const { hookStatePath, countRunningHookSessions, updateHookState } = await import('./scripts/runtime-paths.mjs');
    const { leasedWork } = await import('./scripts/pose-scheduler.mjs');
    const start = Date.now();
    const shell = { state: 'wrench', turnId: 'turn', event: 'PreToolUse', updatedAt: start };
    const coding = { ...shell, state: 'coding' };
    updateHookState('terminal', () => shell, start);
    updateHookState('editor', () => coding, start);
    for (let index = 0; index < 25; index++) {
      const now = start + 100_000 + index;
      updateHookState('child-' + index, () => ({ state: 'done', event: 'Stop', updatedAt: now }), now);
    }
    const retained = readJson(hookStatePath);
    assert.equal(retained.latestConversationId, 'child-24');
    assert.equal(Object.keys(retained.sessions).length, 20);
    assert.equal(retained.sessions.editor, undefined);
    assert.equal(retained.sessions['child-0'], undefined);
    assert.deepEqual(retained.sessions.terminal, shell);
    assert.equal(countRunningHookSessions(retained, start + 179_999), 1);
    assert.equal(countRunningHookSessions(retained, start + 180_000), 0);
    assert.equal(leasedWork(coding, start + 89_999), 'coding');
    assert.equal(leasedWork(coding, start + 90_000), null);
    assert.equal(leasedWork({ ...shell, event: 'Stop' }, start + 1), null);
    updateHookState('after-expiry', () => ({ state: 'done', event: 'Stop', updatedAt: start + 180_000 }), start + 180_000);
    assert.equal(readJson(hookStatePath).sessions.terminal, undefined);
  `);
});

test('visible sidebar session ignores a background tool and both clients share the action pin', t => {
  runSidecarTest(t, `
    const { hookStatePath, setUnifiedConfig, readUnifiedConfig } = await import('./scripts/runtime-paths.mjs');
    const state = routes.get('GET /api/state');
    const visible = routes.get('POST /api/conversation/visible');
    const action = routes.get('POST /api/action');
    const start = Date.now();
    writeJson(hookStatePath, { latestConversationId: 'child', sessions: {
      parent: { conversationId: 'parent', state: 'thinking', tool: 'parent-tool', updatedAt: start },
      child: { conversationId: 'child', state: 'running', tool: 'child-tool', updatedAt: start }
    } });
    assert.equal(state().hook.tool, 'child-tool');
    visible({ conversationId: 'parent', activatedAt: start });
    assert.equal(state().hook.tool, 'parent-tool');
    assert.equal(action({ action: 'music' }).state, 'music');
    assert.equal(readUnifiedConfig().autoMode, false);
    assert.equal(readUnifiedConfig().pinned, 'music');
    assert.ok(setUnifiedConfig({ autoMode: false, pinned: 'coffee' }));
    assert.equal(state().state, 'coffee');
    assert.equal(setUnifiedConfig({ pinned: 'spin' }), false);
    assert.ok(setUnifiedConfig({ autoMode: true, pinned: null }));
    assert.equal(state().work, 'thinking');
  `);
});

test('desktop stays flush against both edges and limits clicks to the character silhouette', () => {
  const area = { x: -1280, y: 28, width: 1280, height: 752 };
  const config = { side: 'left', scale: 1, showPet: true, showQuotaRing: true, showContextRing: true };
  const left = placeDesktopWindow({ x: -3000, y: 500 }, area, config);
  assert.equal(left.side, 'right');
  assert.equal(left.x + 5, area.x);
  assert.ok(left.x < area.x);
  const right = placeDesktopWindow({ x: 2000, y: 500 }, area, config);
  assert.equal(right.side, 'left');
  assert.equal(right.x + 635, area.x + area.width);
  assert.ok(right.x + right.width > area.x + area.width);
  assert.deepEqual(placeDesktopWindow(right, area, config, right.side, right.scale), right);
  const middle = placeDesktopWindow({ x: -960, y: 140 }, area, config, 'right');
  assert.equal(middle.side, 'left');
  assert.equal(middle.x, -1210);
  const hit = characterHitRegions({ x: 250, y: 10, width: 300, height: 290 });
  const point = (x, y) => hitsInteractiveRegion({ x, y }, { x: 0, y: 0 }, 1, hit);
  assert.equal(point(300, 100), false);
  assert.equal(point(400, 25), false);
  assert.equal(point(311, 52), false);
  assert.equal(point(400, 100), true);
});

test('desktop drag wakes a sleeping pet only after character movement', t => {
  const { runtime } = bridge(t);
  let now = 0;
  const desktop = createAntigravityAdapter(loadCharacter({ ...characterPack, customQuotesPath: undefined }), {
    stateFile: join(runtime, 'state.json'), quotaFile: join(runtime, 'quota-snapshot.json'), clock: () => now
  });
  const release = drag => {
    if (dragInteracts(drag)) desktop.interact();
    return desktop.snapshot(false, 'gemini:5h', false).state;
  };
  now = 301_000;
  assert.equal(release({ before: 'sleeping', moving: false, character: true }), 'sleeping');
  assert.equal(release({ before: 'sleeping', moving: true, character: false }), 'sleeping');
  assert.equal(release({ before: 'sleeping', moving: true, character: true }), 'idle');
});

test('sidecar returns to idle at video end and keeps music and notes pinned in a loop', t => {
  runSidecarTest(t, `
    const state = routes.get('GET /api/state');
    const finish = routes.get('POST /api/action/finished');
    const act = routes.get('POST /api/action');
    assert.equal(state().state, 'idle');
    globalThis.advanceClock = 11_000;
    const ambient = state();
    assert.notEqual(ambient.state, 'idle');
    assert.ok(ambient.oneShotToken);
    assert.equal(ambient.ambientVideo, true);
    globalThis.advanceClock += 4999;
    assert.equal(state().oneShotToken, ambient.oneShotToken);
    globalThis.advanceClock++;
    assert.equal(finish({ token: ambient.oneShotToken }).state, 'idle');
    for (const action of ['music', 'notes']) {
      const pinned = act({ action });
      assert.equal(pinned.state, action);
      assert.equal(pinned.oneShotToken, undefined);
      assert.equal(pinned.ambientVideo, false);
      globalThis.advanceClock += 20_000;
      assert.equal(state().state, action);
      assert.equal(state().oneShotToken, undefined);
    }
  `, { controlledClock: true });
});

test('sidebar keeps an ambient clip through work and starts the work clock after Done', t => {
  runSidecarTest(t, `
    const { hookStatePath } = await import('./scripts/runtime-paths.mjs');
    const state = routes.get('GET /api/state');
    const finish = token => routes.get('POST /api/action/finished')({ token });
    const tick = ms => { now += ms; return state(); };
    const work = (extra = {}) => writeJson(hookStatePath, {
      state: 'coding', event: 'PreToolUse', eventId: 'edit:' + now, turnId: 'turn', updatedAt: now, ...extra
    });
    assert.equal(state().state, 'idle');
    const ambient = tick(11_000);
    assert.equal(ambient.ambientVideo, true);
    tick(1000);
    work({ recoveryUntil: now + 2000 });
    assert.equal(state().oneShotToken, ambient.oneShotToken);
    tick(1000);
    work();
    assert.equal(state().oneShotToken, ambient.oneShotToken);
    tick(3000);
    assert.equal(finish(ambient.oneShotToken).state, 'coding');

    writeJson(hookStatePath, { state: 'done', event: 'Stop', eventId: 'finished',
      updatedAt: now, until: now + 6000 });
    const done = state();
    assert.equal(done.state, 'done');
    tick(500);
    work();
    assert.equal(state().oneShotToken, done.oneShotToken);
    assert.equal(tick(4500).oneShotToken, done.oneShotToken);
    assert.equal(finish(done.oneShotToken).state, 'holo_desk');
    assert.equal(tick(4999).state, 'holo_desk');
    assert.match(tick(1).state, /^(?:coding|coding_laptop)$/);
  `, { beforeImport: `
    let now = new Date(2026, 11, 8, 15).getTime();
    Date.now = () => now;
  ` });
});

test('legacy Low Quota pin restores automatic actions', t => {
  const { runtime } = bridge(t);
  const path = join(runtime, 'unified-config.json');
  writeJson(path, { autoMode: false, pinned: 'low_quota', characterPosition: null });
  const { autoMode, pinned } = readUnifiedConfig(path);
  assert.equal(autoMode, true);
  assert.equal(pinned, null);
  writeJson(path, { autoMode: false, pinned: 'coding', characterPosition: null });
  assert.equal(readUnifiedConfig(path).autoMode, false);
  assert.equal(readUnifiedConfig(path).pinned, 'coding');
});

test('compaction announces only increases within one conversation and uses localized CTX', () => {
  const track = createCompactionTracker();
  const sample = (conversationId, compactionCount, compactionSavedTokens) =>
    track({ available: true, conversationId, compactionCount, compactionSavedTokens });
  assert.equal(sample('a', 1, 20_000), undefined);
  assert.equal(sample('a', 1, 21_000), undefined);
  assert.deepEqual(sample('a', 2, 113_000), { id: 'a', count: 2, savedTokens: 92_000 });
  assert.equal(sample('a', 2, 113_300), undefined);
  assert.equal(sample('b', 10, 540_000), undefined);
  assert.equal(sample('a', 2, 113_300), undefined);
  assert.equal(contextRingReadout({ available: true, usedPct: 50, usedTokens: 92_000 }, 'percent', 'zh').secondary, '上下文');
  assert.equal(contextRingReadout({ available: true, usedPct: 50, usedTokens: 92_000 }, 'percent', 'zh-TW').secondary, '上下文');
  assert.equal(contextRingReadout({ available: true, usedPct: 50, usedTokens: 92_000 }, 'percent', 'ja').secondary, '文脈');
});

test('one sleeping tap keeps the nap, two quick taps wake and new work wakes independently', t => {
  const taps = createSleepTaps();
  assert.equal(taps.tap(1000), false);
  assert.equal(taps.tap(1401), false);
  assert.equal(taps.tap(1600), true);
  assert.equal(taps.tap(1900), false);
  taps.reset();
  assert.equal(taps.tap(2000), false);
  runSidecarTest(t, `
    const { hookStatePath } = await import('./scripts/runtime-paths.mjs');
    const state = routes.get('GET /api/state');
    const act = routes.get('POST /api/action');
    const finish = routes.get('POST /api/action/finished');
    const nap = () => {
      const pose = state();
      return pose.state === 'bedtime_blanket' ? finish({ token: pose.oneShotToken }) : pose;
    };
    globalThis.advanceClock = 301_000;
    assert.equal(nap().state, 'sleeping');
    const first = act({ action: 'pet' });
    assert.equal(first.state, 'sleeping');
    assert.equal(first.notice.action, 'sleeping');
    assert.equal(first.sleepyTapCount, 1);
    assert.equal(first.petCount, 0);
    globalThis.advanceClock += 100;
    const second = act({ action: 'pet' });
    assert.match(second.state, /^(?:petting|pet_nuzzle)$/);
    assert.equal(second.petCount, 1);
    globalThis.advanceClock += 301_000;
    assert.equal(nap().state, 'sleeping');
    act({ action: 'pet' });
    writeJson(hookStatePath, { state: 'thinking', event: 'PreInvocation', updatedAt: Date.now() });
    assert.equal(state().state, 'thinking');
    assert.equal(state().notice?.dream, undefined);
  `, { controlledClock: true });
});

test('desktop setup prepares an independent runtime and launches the installed plugin with its Electron', { skip: process.platform === 'win32' }, async t => {
  const { runtime } = bridge(t);
  const binaries = join(runtime, 'bin');
  const npmRecord = join(runtime, 'npm-record');
  const runtimeDir = join(runtime, 'desktop-runtime');
  const nativeName = process.platform === 'darwin' ? join('Electron.app', 'Contents', 'MacOS', 'Electron') : 'electron';
  mockElectron(runtimeDir, nativeName);
  mkdirSync(binaries);
  writeFileSync(join(binaries, 'npm'), '#!/bin/sh\nprintf "%s\\n" "$PWD" "$@" > "$GEMINI_CHAN_NPM_RECORD"\n', { mode: 0o755 });
  const setup = spawnSync(process.execPath, [join(root, 'scripts/setup-desktop.mjs')], {
    env: { ...process.env, PATH: binaries, GEMINI_CHAN_NPM_RECORD: npmRecord, GEMINI_CHAN_DATA_DIR: runtime },
    encoding: 'utf8', timeout: 5000
  });
  assert.ifError(setup.error);
  assert.equal(setup.status, 0, setup.stderr);
  assert.deepEqual(readJson(join(runtimeDir, 'package.json')).dependencies, read('desktop/package.json').devDependencies);
  const [npmDirectory, ...npmArgs] = readFileSync(npmRecord, 'utf8').trim().split('\n');
  assert.equal(realpathSync(npmDirectory), realpathSync(runtimeDir));
  assert.deepEqual(npmArgs, ['install', '--no-audit', '--no-fund']);

  const sibling = join(runtime, 'installed', 'desktop');
  const checkout = join(runtime, 'old-checkout', 'desktop');
  const launcherPath = join(runtime, 'desktop-launcher.json');
  const pidPath = join(runtime, 'desktop-pet.pid');
  writeJson(join(sibling, 'package.json'), {});
  writeJson(launcherPath, { desktopDir: checkout });
  function mockElectron(directory, name = 'electron') {
    const bin = join(directory, 'node_modules', '.bin');
    const electron = join(directory, 'node_modules', 'electron');
    mkdirSync(bin, { recursive: true });
    const executable = join(electron, 'dist', name);
    mkdirSync(dirname(executable), { recursive: true });
    writeFileSync(join(bin, 'electron'), '');
    writeFileSync(join(electron, 'path.txt'), name);
    writeFileSync(executable, '', { mode: 0o755 });
    return executable;
  }
  writeJson(join(checkout, 'package.json'), {});
  mockElectron(checkout);
  const executable = mockElectron(runtimeDir);
  const hostPid = 7321;
  const controller = createDesktopController(sibling, {
    runtimeDir, launcherPath, pidPath, hostPid, quitPath: join(runtime, 'desktop-pet-quit.json'),
    platform: 'linux', signal() {},
    launch(file, args, options) {
      assert.equal(file, executable);
      assert.equal(options.cwd, sibling);
      assert.equal(options.env.GEMINI_CHAN_HOST_PID, String(hostPid));
      assert.deepEqual(args, ['--ozone-platform=x11', '.']);
      writeJson(pidPath, { pid: 7216, startedAt: 1, heartbeatAt: Date.now() });
      const child = new EventEmitter();
      child.unref = () => {};
      return child;
    }
  });
  assert.deepEqual(await controller.ensureRunning(), { available: true, running: true });
});

test('sidebar renders desktop control and update preferences and wires their actions', async t => {
  assert.deepEqual(Object.keys(languages).map(lang => translate(lang, 'Show Desktop Controls')), [
    'Show Desktop Controls', '显示桌宠控件', '顯示桌寵控制項', 'デスクトップ操作を表示'
  ]);
  const html = readFileSync(join(root, 'sidecars/gemini_chan/index.html'), 'utf8');
  assert.match(html, /id="pref-showSidecarDesktopControls"/);
  assert.equal([...html.matchAll(/\bdata-desktop-control\b/g)].length, 7);
  for (const pattern of [
    /<button id="desktop-pet"[^>]*\bdata-desktop-control\b/,
    /<p id="desktop-notice"[^>]*\bdata-desktop-control\b/,
    /<button id="desktop-setup"[^>]*\bdata-desktop-control\b/,
    /<input id="desktop-command"[^>]*\bdata-desktop-control\b/,
    /<button id="context-link"[^>]*\bdata-desktop-control\b/,
    /<div class="menu-group"[^>]*aria-labelledby="toys-title"[^>]*\bdata-desktop-control\b/,
    /<fieldset data-desktop-control><legend data-text="Desktop Display">/
  ]) {
    assert.match(html, pattern);
  }

  const { runtime } = bridge(t);
  const configPath = join(runtime, 'unified-config.json');
  assert.equal(readUnifiedConfig(configPath).showSidecarDesktopControls, true);
  assert.equal(setUnifiedConfig({ showSidecarDesktopControls: 'no' }, configPath), false);
  assert.equal(setUnifiedConfig({ showSidecarDesktopControls: false }, configPath), true);
  assert.equal(readUnifiedConfig(configPath).showSidecarDesktopControls, false);

  assert.equal(readUnifiedConfig(configPath).showAllModelQuotas, false);
  assert.ok(setUnifiedConfig({ showAllModelQuotas: true }, configPath));
  assert.equal(readUnifiedConfig(configPath).showAllModelQuotas, true);

  function node(tag = 'div') {
    const events = new Map();
    const attrs = new Map();
    const classes = new Set();
    const item = {
      tagName: tag.toUpperCase(),
      parent: null,
      hidden: false,
      disabled: false,
      checked: false,
      value: '',
      textContent: '',
      title: '',
      dataset: {},
      style: { setProperty(name, value) { this[name] = value; } },
      children: [],
      classList: {
        toggle(name, force) {
          if (force === undefined ? !classes.has(name) : force) classes.add(name);
          else classes.delete(name);
        },
        remove(...names) { names.forEach(name => classes.delete(name)); },
        add(name) { classes.add(name); },
        contains(name) { return classes.has(name); }
      },
      addEventListener(name, callback) { events.set(name, callback); },
      removeEventListener(name) { events.delete(name); },
      dispatch(name, event) { return events.get(name)?.(event); },
      click() { return events.get('click')?.(); },
      focus() {},
      select() {},
      matches: () => false,
      setAttribute(name, value) { attrs.set(name, String(value)); },
      getAttribute(name) { return attrs.get(name) ?? null; },
      removeAttribute(name) { attrs.delete(name); },
      toggleAttribute(name, force) {
        if (force) attrs.set(name, '');
        else attrs.delete(name);
      },
      pause() {},
      async play() {},
      remove() {
        if (!item.parent) return;
        const index = item.parent.children.indexOf(item);
        if (index !== -1) item.parent.children.splice(index, 1);
        item.parent = null;
      },
      append(...items) {
        for (const child of items) {
          child.remove();
          child.parent = item;
          item.children.push(child);
        }
      },
      replaceChildren(...items) {
        for (const child of item.children) child.parent = null;
        item.children = [];
        item.append(...items);
      },
      querySelectorAll: () => [],
      querySelector(selector) {
        const key = selector.replace(/^\./, '');
        return item.children.find(child => child.className === key) ??
          item.children.map(child => child.querySelector?.(selector)).find(Boolean) ?? null;
      },
      cloneNode() {
        const copy = node(tag);
        copy.className = item.className;
        copy.append(...item.children.map(child => child.cloneNode()));
        return copy;
      }
    };
    return item;
  }

  function makeQuotaTemplate() {
    const button = node('button');
    button.className = 'pool';
    const top = node('span');
    top.className = 'pool-top';
    for (const cls of ['pool-period', 'pool-ring', 'pool-value']) {
      const span = node('span');
      span.className = cls;
      top.append(span);
    }
    const track = node('span');
    track.className = 'track';
    const fill = node('span');
    fill.className = 'fill';
    track.append(fill);
    const meter = node('span');
    const guide = node('span');
    guide.className = 'quota-guide';
    meter.append(track, guide);
    const meta = node('span');
    meta.className = 'quota-meta';
    for (const className of ['reset', 'quota-pace']) {
      const span = node('span');
      span.className = className;
      meta.append(span);
    }
    button.append(top, meter, meta);
    return { content: { firstElementChild: button } };
  }

  const sprite = node('span');
  const placeholder = node('svg');
  placeholder.className = 'placeholder';
  sprite.append(placeholder);
  const dom = new Map([['quota-row', makeQuotaTemplate()], ['sprite', sprite]]);
  const get = id => {
    if (!dom.has(id)) dom.set(id, node());
    return dom.get(id);
  };
  const dayButtons = Array.from(html.matchAll(/data-day="(\d)" data-short="(\w+)"/g), ([, day, short]) => {
    const button = node('button');
    button.dataset = { day, short };
    return button;
  });
  get('pref-weeklyQuotaDays').append(...dayButtons);
  const panel = { offsetParent: {}, getBoundingClientRect: () => ({ width: 320, height: 600 }) };
  const visibility = new EventTarget();
  const document = {
    ...node(),
    documentElement: { dataset: {} },
    hidden: false,
    hasFocus: () => true,
    querySelector: () => panel,
    getElementById: get,
    createElement: tag => node(tag),
    addEventListener: visibility.addEventListener.bind(visibility),
    removeEventListener: visibility.removeEventListener.bind(visibility)
  };

  const selections = [];
  const presentations = [];
  const copies = [];
  const updateRequests = [];
  let manualResult = { status: 'available', version: '1.0.4' };
  let clipboardWorks = true;
  let strandedQuota;
  const timeoutCallbacks = new Map();
  const update = {
    version: '1.0.4', releaseUrl: releaseFixture('v1.0.4').html_url,
    command: 'agy plugin install https://github.com/OrangeOrcaDraws/gemini-chan-antigravity-pet'
  };
  const meterNow = +new Date(2026, 11, 9, 12);
  const resetTime = new Date(2026, 11, 15, 20).toISOString();
  const snapshot = {
    state: 'idle',
    availableSkins: [{ id: 'default', name: 'Default' }, { id: 'pajamas', name: 'Star Pajamas' }],
    pinned: null,
    petCount: 0,
    language: 'en',
    update,
    context: { model: 'gemini-4-neon' },
    apiValue: { savingsUsd: 8.56, readTokens: 3000000 },
    apiCycleId: 'gemini:weekly',
    apiValueCycle: { name: 'Gemini · Weekly', savingsUsd: 132.42, readTokens: 54000000 },
    quotaSelection: 'gemini:5h',
    settings: { autoMode: true, showBubble: true, quietBubbles: true, sfxEnabled: false, showQuota: true },
    display: {
      showPet: true, showQuotaRing: true, showContextRing: true, alwaysOnTop: true,
      showSidecarDesktopControls: true, showSidecarContextCard: true, showSidecarQuotaCard: true, checkUpdates: true,
      showBubble: true, quietBubbles: true, sfxEnabled: false,
      weeklyQuotaSegmentMode: 'schedule', weeklyQuotaDays: [1, 2, 3, 4, 5, 6, 0], weeklyQuotaSegments: 7,
      side: 'left', scale: 1, skin: 'auto', contextRingMode: 'percent', quotaSelection: 'gemini:5h', language: 'en'
    },
    desktopPet: { active: false, hint: 'Could not start the desktop pet. Try again.', setupCommand: 'node setup-desktop.mjs' },
    quota: {
      plan: 'Ultra',
      available: true,
      groups: [{
        name: 'Gemini Models',
        rows: [
          { id: 'gemini:weekly', period: 'Weekly limit', fraction: 0.9, percentage: '90%', countdown: 'Resets in 6d' },
          { id: 'gemini:5h', period: '5h limit', fraction: 0.8, percentage: '80%', countdown: 'Resets in 4h' }
        ]
      }, {
        name: 'Claude and GPT models',
        rows: [{ id: 'claude:5h', period: '5h limit', fraction: 0.6, percentage: '60%', countdown: 'Resets in 2h' }]
      }]
    }
  };

  const fetch = async (path, options) => {
    if (path.startsWith('/assets/')) return new Response(null, { status: 404 });
    if (path === '/api/actions') return Response.json({ actions: [{ id: 'idle', label: 'Idle', group: 'work', frames: [] }], quoteBooks: {} });
    if (path === '/api/quota/selection') {
      const { id } = JSON.parse(options.body);
      selections.push(id);
      snapshot.quotaSelection = id;
    }
    if (path === '/api/quota/refresh' && strandedQuota) return strandedQuota;
    if (path === '/api/presentation') {
      const payload = JSON.parse(options.body);
      presentations.push(payload);
      snapshot.display[payload.key] = payload.value;
      snapshot.language = snapshot.display.language;
    }
    if (path === '/api/updates/check') {
      updateRequests.push(path);
      return Response.json(manualResult);
    }
    if (path === '/api/updates/dismiss') {
      updateRequests.push(JSON.parse(options.body));
      snapshot.update = null;
    }
    for (const row of snapshot.quota.groups.flatMap(group => group.rows)) {
      row.meter = weeklyQuotaMeter({ ...row, resetTime }, snapshot.display, meterNow);
    }
    return Response.json(snapshot);
  };

  const browserScript = readFileSync(join(root, 'sidecars/gemini_chan/app.js'), 'utf8').replace(/^import .+;$/gm, '');
  runInNewContext(browserScript, {
    hasBubbleRoom,
    createLruCache, createLoopBoundary, bindRoleDuet: () => ({ update() {}, stop() {} }),
    quotaName: (_language, name) => name,
    actionLabel, contextTooltip, normalizeLanguage, t: translate, createQuotePicker, createSoundPlayer, createQuoteThrottle,
    contextReadouts, contextTokenCount, renderContextBreakdown,
    normalizeWeeklyQuotaDays, normalizeWeeklyQuotaSegments, quotaMeterCopy, renderQuotaMeter,
    document, window: { fetch, sidecar: {}, addEventListener() {} }, performance,
    navigator: { clipboard: { async writeText(value) {
      if (!clipboardWorks) throw new Error('Clipboard unavailable');
      copies.push(value);
    } } },
    IntersectionObserverEntry: class { get isVisible() { return true; } },
    IntersectionObserver: class { observe() {} },
    location: { search: '' }, URLSearchParams, URL, Blob, AbortController,
    matchMedia: () => ({ ...node(), matches: true }),
    setTimeout(callback, ms) { timeoutCallbacks.set(ms, callback); return ms; },
    clearTimeout(ms) { timeoutCallbacks.delete(ms); }, setInterval() {}, clearInterval() {}
  });
  const flush = () => new Promise(resolve => setImmediate(resolve));
  await flush();

  await t.test('cache summaries stay scoped and browsing quotas never rebinds the ring', async () => {
    for (const [button, key, value] of [
      ['character-claude', 'characterMode', 'claude'], ['api-gemini', 'apiProvider', 'gemini'],
      ['character-auto', 'characterMode', 'auto'], ['api-auto', 'apiProvider', 'auto']
    ]) {
      await get(button).click();
      assert.deepEqual(presentations.at(-1), { key, value });
    }
    const cycleButton = get('api-value-cycle-badge');
    assert.equal(cycleButton.textContent, 'Gemini · Weekly');
    for (const value of ['5h', 'weekly']) {
      await cycleButton.click();
      assert.deepEqual(presentations.at(-1), { key: 'apiPeriod', value });
      assert.equal(cycleButton.textContent, value === '5h' ? 'Gemini · 5h' : 'Gemini · Weekly');
    }
    assert.equal(get('api-value-cache-summary').textContent, 'Saved $8.56');
    assert.equal(get('api-value-cache-hits').textContent, '3.0M cache hit');
    assert.equal(get('api-value-cycle-cache-summary').textContent, 'Saved $132.42');
    assert.equal(get('api-value-cycle-cache-hits').textContent, '54.0M cache hit');
    const visibility = () => get('pools').children.map(section => !section.hidden);
    assert.deepEqual(visibility(), [true, false]);
    get('view-claude').click();
    assert.deepEqual(visibility(), [false, true]);
    await get('refresh').click();
    await flush();
    assert.deepEqual(visibility(), [false, true]);
    for (const model of ['claude-opus', 'gpt-oss', 'gemini-4-neon']) {
      get('view-gemini').click();
      snapshot.context.model = model;
      snapshot.apiCycleId = model.startsWith('gemini') ? 'gemini:weekly' : 'claude:weekly';
      await get('refresh').click();
      await flush();
      assert.deepEqual(visibility(), model.startsWith('gemini') ? [true, false] : [false, true]);
    }
    snapshot.context.model = '';
    snapshot.apiCycleId = 'claude:weekly';
    await get('refresh').click();
    await flush();
    assert.deepEqual(visibility(), [false, true]);
    snapshot.context.model = 'gemini-4-neon';
    snapshot.apiCycleId = 'gemini:weekly';
    await get('refresh').click();
    await flush();
    const all = get('pref-showAllModelQuotas');
    for (const checked of [true, false]) {
      all.checked = checked;
      all.dispatch('change');
      await flush();
      assert.equal(get('quota-switch').hidden, checked);
      assert.deepEqual(visibility(), [true, checked]);
    }
    assert.deepEqual(selections, []);
  });

  const outfit = get('pref-skin');
  assert.deepEqual(outfit.children.map(option => [option.value, option.textContent]), [
    ['auto', 'Auto · Follow Routine'], ['default', 'Default'], ['pajamas', 'Star Pajamas']
  ]);
  assert.equal(outfit.value, 'auto');
  outfit.value = 'pajamas';
  outfit.dispatch('change');
  await flush();
  assert.deepEqual(presentations.at(-1), { key: 'skin', value: 'pajamas' });
  assert.equal(outfit.value, 'pajamas');

  const toggle = get('pref-showSidecarDesktopControls');
  assert.equal(toggle.checked, true);
  assert.equal(document.documentElement.dataset.desktopControls, 'true');
  let rows = get('pools').children[0].children.slice(1);
  assert.equal(rows[0].tagName, 'BUTTON');
  assert.notEqual(rows[0].querySelector('.pool-ring'), null);
  assert.equal(rows[1].getAttribute('aria-pressed'), 'true');
  rows[0].click();
  await flush();
  assert.deepEqual(selections, ['gemini:weekly']);
  assert.equal(rows[0].getAttribute('aria-pressed'), 'true');

  // Uncheck #pref-showSidecarDesktopControls via its change listener -> POST /api/presentation
  toggle.checked = false;
  toggle.dispatch('change');
  await flush();
  assert.deepEqual(presentations.at(-1), { key: 'showSidecarDesktopControls', value: false });
  assert.equal(document.documentElement.dataset.desktopControls, 'false');
  rows = get('pools').children[0].children.slice(1);
  assert.equal(rows[0].tagName, 'DIV');
  assert.equal(rows[0].getAttribute('aria-pressed'), null);
  assert.equal(rows[0].querySelector('.pool-ring'), null);
  rows[1].click();
  await flush();
  assert.deepEqual(selections, ['gemini:weekly']);

  // Re-check #pref-showSidecarDesktopControls via its change listener -> restores interactive buttons
  toggle.checked = true;
  toggle.dispatch('change');
  await flush();
  assert.deepEqual(presentations.at(-1), { key: 'showSidecarDesktopControls', value: true });
  assert.equal(document.documentElement.dataset.desktopControls, 'true');
  rows = get('pools').children[0].children.slice(1);
  assert.equal(rows[1].tagName, 'BUTTON');
  assert.notEqual(rows[1].querySelector('.pool-ring'), null);
  rows[1].click();
  await flush();
  assert.deepEqual(selections, ['gemini:weekly', 'gemini:5h']);

  await t.test('a stalled quota response releases the mutation queue and refresh button', async () => {
    strandedQuota = new Promise(() => {});
    const refreshing = get('refresh').click();
    await flush();
    assert.equal(get('refresh').disabled, true);
    const dock = get('pref-showDockIcon');
    dock.checked = true;
    dock.dispatch('change');
    await flush();
    assert.notDeepEqual(presentations.at(-1), { key: 'showDockIcon', value: true });
    timeoutCallbacks.get(125_000)();
    await refreshing;
    await flush();
    assert.equal(get('refresh').disabled, false);
    assert.deepEqual(presentations.at(-1), { key: 'showDockIcon', value: true });
    strandedQuota = undefined;
  });

  await t.test('desktop slider preserves an in-progress drag across a settings update', async () => {
    const edge = get('pref-edgeInset');
    edge.value = '48';
    edge.dispatch('input');
    const dock = get('pref-showDockIcon');
    dock.checked = true;
    dock.dispatch('change');
    await flush();
    assert.deepEqual(presentations.at(-1), { key: 'showDockIcon', value: true });
    assert.equal(edge.value, '48');
    assert.equal(get('pref-edgeInset-value').textContent, '48px');
    edge.dispatch('change');
    await flush();
    assert.deepEqual(presentations.at(-1), { key: 'edgeInset', value: 48 });
  });

  await t.test('weekly settings preserve number drafts, sync weekdays and never clear the last day', async () => {
    const input = get('pref-weeklyQuotaSegments');
    const mode = get('pref-weeklyQuotaSegmentMode');
    const days = get('pref-weeklyQuotaDays');
    const countRow = get('weekly-segment-count');
    const [weekly, short] = get('pools').children[0].children.slice(1);
    assert.equal(get('pools').children[0].dataset.provider, 'gemini');
    const guide = weekly.querySelector('.quota-guide');
    const pace = weekly.querySelector('.quota-pace');
    const track = weekly.querySelector('.track');
    assert.deepEqual(dayButtons.map(button => Number(button.dataset.day)), [1, 2, 3, 4, 5, 6, 0]);
    assert.equal(dayButtons.map(button => button.textContent).join(''), 'MTWTFSS');
    assert.equal(days.hidden, false);
    assert.equal(countRow.hidden, true);
    assert.equal(guide.title, 'Today’s floor: keep 86% for 6 more days');
    assert.equal(guide.hidden, false);
    assert.equal(guide.style['--quota-expected'], 6 / 7 * 100 + '%');
    assert.equal(pace.hidden, false);
    assert.equal(pace.textContent, 'Today +4%');
    assert.equal(track.getAttribute('data-segmented'), '');
    assert.equal(track.style['--quota-gap-half'], '1px');
    assert.equal(short.querySelector('.track').getAttribute('data-segmented'), null);

    for (const button of dayButtons.slice(1)) button.click();
    assert.equal(dayButtons[0].getAttribute('aria-disabled'), 'true');
    dayButtons[0].click();
    await flush();
    assert.deepEqual(presentations.at(-1), { key: 'weeklyQuotaDays', value: [1] });
    assert.deepEqual(snapshot.display.weeklyQuotaDays, [1]);
    assert.equal(track.getAttribute('data-segmented'), null);
    assert.equal(guide.hidden, true);
    assert.equal(pace.textContent, 'Over −10%');
    dayButtons[6].click();
    await flush();
    assert.deepEqual(presentations.at(-1), { key: 'weeklyQuotaDays', value: [1, 0] });

    mode.value = 'custom';
    mode.dispatch('change');
    assert.equal(days.hidden, true);
    assert.equal(countRow.hidden, false);
    await flush();
    assert.equal(input.value, '7');
    assert.equal(guide.hidden, true);
    input.value = '21.1';
    input.valueAsNumber = 21.1;
    input.dispatch('input');
    get('pref-showDockIcon').dispatch('change');
    await flush();
    assert.equal(input.value, '21.1');
    const count = presentations.length;
    input.dispatch('change');
    input.dispatch('blur');
    await flush();
    assert.equal(presentations.length, count + 1);
    assert.deepEqual(presentations.at(-1), { key: 'weeklyQuotaSegments', value: 20 });
    assert.equal(input.value, '20');
    assert.equal(track.style['--quota-gap-half'], '0.5px');
    assert.equal(weekly.querySelector('.fill').style.width, '90%');
    assert.equal(guide.hidden, true);
    assert.equal(pace.hidden, true);

    input.value = '';
    input.valueAsNumber = NaN;
    input.dispatch('input');
    let prevented = false;
    input.dispatch('keydown', { key: 'Enter', preventDefault() { prevented = true; } });
    await flush();
    assert.equal(prevented, true);
    assert.deepEqual(presentations.at(-1), { key: 'weeklyQuotaSegments', value: 7 });
    assert.equal(guide.hidden, true);
    mode.value = 'off';
    mode.dispatch('change');
    assert.equal(countRow.hidden, true);
    await flush();
    assert.equal(track.getAttribute('data-segmented'), null);
    assert.equal(guide.hidden, true);
    assert.equal(pace.hidden, true);
    mode.value = 'schedule';
    mode.dispatch('change');
    await flush();
    assert.equal(days.hidden, false);
    assert.equal(countRow.hidden, true);
    assert.equal(track.getAttribute('data-segmented'), '');
    assert.equal(guide.hidden, true);
    assert.equal(pace.hidden, false);
  });

  await t.test('update banner, actions, and manual status render in four languages', async () => {
    assert.match(html, /<section id="update-banner"[^>]+hidden>/);
    assert.match(html, /id="update-release"[^>]+target="_blank"[^>]+rel="noopener noreferrer"/);
    assert.match(html, /<legend data-text="Sidebar">[\s\S]*?id="pref-checkUpdates"[\s\S]*?id="update-now"/);
    assert.equal(get('update-banner').hidden, false);
    assert.equal(get('update-release').getAttribute('href'), update.releaseUrl);
    await get('update-copy').click();
    assert.deepEqual(copies, [update.command]);
    clipboardWorks = false;
    await get('update-copy').click();
    assert.equal(get('update-command').hidden, false);
    assert.equal(get('update-command').value, update.command);

    const switchLabel = ['Check for updates', '检查新版本', '檢查新版本', 'アップデート確認'];
    const manualLabel = ['Check now', '立即检查', '立即檢查', '今すぐ確認'];
    const available = ['New version 1.0.4', '发现新版本 1.0.4', '發現新版本 1.0.4', '新バージョン 1.0.4'];
    const latest = ['You’re up to date.', '已是最新版本。', '已是最新版本。', '最新版です。'];
    const failure = ['Update check failed.', '检查失败。', '檢查失敗。', 'アップデートを確認できませんでした。'];
    for (const [index, lang] of Object.keys(languages).entries()) {
      get('pref-language').value = lang;
      get('pref-language').dispatch('change');
      await flush();
      assert.equal(translate(lang, 'Check for updates'), switchLabel[index]);
      assert.equal(translate(lang, 'Check now'), manualLabel[index]);
      assert.equal(get('update-version').textContent, available[index]);
      for (const [result, expected] of [
        [{ status: 'available', version: update.version }, available[index]],
        [{ status: 'latest' }, latest[index]],
        [{ status: 'skipped' }, latest[index]],
        [{ status: 'failed' }, failure[index]]
      ]) {
        manualResult = result;
        await get('update-now').click();
        assert.equal(get('update-status').textContent, expected);
      }
    }

    const checkToggle = get('pref-checkUpdates');
    assert.equal(checkToggle.checked, true);
    checkToggle.checked = false;
    checkToggle.dispatch('change');
    await flush();
    assert.deepEqual(presentations.at(-1), { key: 'checkUpdates', value: false });
    assert.equal(get('update-banner').hidden, true);
    assert.equal(get('update-release').getAttribute('href'), null);
    await get('update-now').click();
    assert.equal(updateRequests.at(-1), '/api/updates/check');
    checkToggle.checked = true;
    checkToggle.dispatch('change');
    await flush();
    assert.equal(get('update-banner').hidden, false);
    assert.equal(get('update-command').hidden, true);
    get('update-dismiss').click();
    await flush();
    assert.deepEqual(updateRequests.at(-1), { version: '1.0.4' });
    assert.equal(get('update-banner').hidden, true);
  });
});

const releaseFixture = tag => ({
  tag_name: tag,
  html_url: 'https://github.com/OrangeOrcaDraws/gemini-chan-antigravity-pet/releases/tag/' + tag,
  draft: false,
  prerelease: false
});

test('release versions use strict SemVer precedence, including tags, prereleases and build metadata', () => {
  assert.equal(compareVersions('1.0.9', 'v1.0.10'), -1);
  assert.equal(compareVersions('v1.0.3+build.007', '1.0.3+other'), 0);
  assert.equal(compareVersions('1.0.3', '1.0.3-rc.9'), 1);
  assert.equal(compareVersions('1.0.3-rc.2', '1.0.3-rc.10'), -1);
  assert.equal(compareVersions('1.0.3-rc', '1.0.3-rc.0'), -1);
  assert.equal(compareVersions('1.0.3-2', '1.0.3-alpha'), -1);
  assert.equal(compareVersions('9007199254740993.0.0', '9007199254740992.0.0'), 1);
  for (const invalid of ['1.0', '01.0.3', '1.0.03', '1.0.3-rc.01', '1.0.3+', '1.0.3\n', 'V1.0.3', null]) {
    assert.equal(compareVersions(invalid, '1.0.3'), null);
  }
});

test('update checks share a private 24-hour cache and remember a dismissal until a higher version', async t => {
  const directory = mkdtempSync(join(tmpdir(), 'gemini-updates-'));
  t.after(() => rmSync(directory, { recursive: true }));
  const cachePath = join(directory, 'update-cache.json');
  let now = 100_000;
  let release = releaseFixture('v1.0.4');
  let requests = 0;
  let finish;
  const settings = {
    cachePath, currentVersion: '1.0.3', readConfig: () => ({ checkUpdates: true }), now: () => now,
    fetchRelease() {
      requests++;
      return requests === 1 ? new Promise(resolve => { finish = resolve; }) : release;
    }
  };
  const checker = createUpdateChecker(settings);
  const otherPane = createUpdateChecker(settings);
  const first = checker.check();
  assert.deepEqual(await otherPane.check(), { status: 'skipped' });
  const manual = checker.check(true);
  finish(release);
  assert.deepEqual(await first, { status: 'available', version: '1.0.4' });
  assert.deepEqual(await manual, await first);
  assert.equal(requests, 1);
  assert.deepEqual(readJson(cachePath), {
    checkedAt: now, latestVersion: '1.0.4', releaseUrl: release.html_url, dismissedVersion: null
  });
  if (process.platform !== 'win32') assert.equal(statSync(cachePath).mode & 0o777, 0o600);
  assert.equal(otherPane.available(true)?.version, '1.0.4');
  assert.equal(otherPane.available(false), null);
  assert.equal(checker.dismiss('1.0.4'), true);
  assert.equal(otherPane.available(true), null);
  assert.equal(readJson(cachePath).dismissedVersion, '1.0.4');
  now += updateCacheMs - 1;
  assert.deepEqual(await otherPane.check(), { status: 'skipped' });
  assert.equal(requests, 1);
  now++;
  release = releaseFixture('1.0.5');
  assert.deepEqual(await otherPane.check(), { status: 'available', version: '1.0.5' });
  assert.equal(requests, 2);
  assert.equal(checker.available(true)?.version, '1.0.5');
  assert.equal(checker.dismiss('1.0.4'), true);
  assert.equal(checker.available(true)?.version, '1.0.5');
  assert.equal(checker.dismiss('1.0.5'), true);
  release = releaseFixture('1.0.4');
  await checker.check(true);
  assert.equal(checker.available(true), null);
});

test('update check failures and unstable releases preserve the last known stable version', async t => {
  const directory = mkdtempSync(join(tmpdir(), 'gemini-updates-'));
  t.after(() => rmSync(directory, { recursive: true }));
  const cachePath = join(directory, 'update-cache.json');
  let enabled = false;
  let release;
  let requests = 0;
  const checker = createUpdateChecker({
    cachePath, currentVersion: '1.0.3', readConfig: () => ({ checkUpdates: enabled }),
    async fetchRelease() {
      requests++;
      if (!release) throw new Error('offline');
      return release;
    }
  });
  assert.deepEqual(await checker.check(), { status: 'skipped' });
  assert.equal(existsSync(cachePath), false);
  assert.equal(requests, 0);
  enabled = true;
  assert.deepEqual(await Promise.all([checker.check(), checker.check(true)]), [
    { status: 'failed' }, { status: 'failed' }
  ]);
  assert.equal(checker.available(true), null);
  assert.deepEqual(await checker.check(), { status: 'skipped' });
  assert.equal(requests, 1);
  const unstable = [
    { ...releaseFixture('v4.0.0'), draft: true },
    { ...releaseFixture('v4.0.0'), prerelease: true },
    releaseFixture('v4.0.0-rc.1')
  ];
  for (const ignored of unstable) {
    release = ignored;
    assert.deepEqual(await checker.check(true), { status: 'latest' });
    assert.equal(checker.available(true), null);
  }
  release = releaseFixture('1.0.3');
  assert.deepEqual(await checker.check(true), { status: 'latest' });
  release = releaseFixture('1.0.5');
  assert.equal((await checker.check(true)).status, 'available');
  for (const ignored of unstable) {
    release = ignored;
    assert.deepEqual(await checker.check(true), { status: 'available', version: '1.0.5' });
  }
  for (const invalid of [
    undefined,
    releaseFixture('bad-tag'),
    { ...releaseFixture('7.0.0'), html_url: 'https://example.org/' }
  ]) {
    release = invalid;
    assert.deepEqual(await checker.check(true), { status: 'failed' });
  }
  assert.equal(checker.available(true)?.version, '1.0.5');
});

test('sidecar update routes keep checks anonymous, respect the persisted switch, and return Windows commands', t => {
  runSidecarTest(t, String.raw`
    const state = routes.get('GET /api/state');
    const setting = routes.get('POST /api/presentation');
    const check = routes.get('POST /api/updates/check');
    const dismiss = routes.get('POST /api/updates/dismiss');
    assert.equal(releaseRequests.length, 0);
    assert.equal(state().display.checkUpdates, false);
    assert.equal(state().update, null);
    assert.equal(setting({ key: 'checkUpdates', value: 'true' }).status, 400);
    const [major, minor, patch] = readJson('./plugin.json').version.split('.').map(Number);
    const nextVersion = [major, minor, patch + 1].join('.');
    globalThis.mockRelease = {
      tag_name: 'v' + nextVersion,
      html_url: 'https://github.com/OrangeOrcaDraws/gemini-chan-antigravity-pet/releases/tag/v' + nextVersion,
      draft: false, prerelease: false
    };
    assert.deepEqual(await (await check()).json(), { status: 'available', version: nextVersion });
    assert.equal(state().update, null);
    assert.equal(releaseRequests.length, 1);
    const [{ url, options }] = releaseRequests;
    assert.equal(url, 'https://api.github.com/repos/OrangeOrcaDraws/gemini-chan-antigravity-pet/releases/latest');
    assert.deepEqual(options.headers, {
      Accept: 'application/vnd.github+json', 'User-Agent': 'Gemini-chan-update-check'
    });
    assert.equal(options.signal.aborted, false);
    assert.equal(timeoutMs, 5000);
    const enabled = setting({ key: 'checkUpdates', value: true });
    assert.equal(readJson(configPath).checkUpdates, true);
    assert.deepEqual(enabled.update, {
      version: nextVersion, releaseUrl: mockRelease.html_url,
      command: 'git pull; if ($LASTEXITCODE -eq 0) { powershell -NoProfile -ExecutionPolicy Bypass -File .\\scripts\\install.ps1 }'
    });
    assert.equal(releaseRequests.length, 1);
    assert.equal(dismiss({ version: nextVersion }).update, null);
    assert.equal(state().update, null);
    globalThis.releaseStatus = 302;
    assert.deepEqual(await (await check()).json(), { status: 'failed' });
    assert.equal(releaseRequests.length, 2);
    assert.equal(setting({ key: 'checkUpdates', value: false }).display.checkUpdates, false);
    assert.equal(readJson(configPath).checkUpdates, false);
  `, {
    simulateWindows: true,
    beforeImport: `
      const { setUnifiedConfig, unifiedConfigPath: configPath } = await import('./scripts/runtime-paths.mjs');
      setUnifiedConfig({ checkUpdates: false });
      const originalTimeout = AbortSignal.timeout;
      let timeoutMs;
      AbortSignal.timeout = delay => { timeoutMs = delay; return originalTimeout(delay); };
    `
  });
});

test('ignoreReducedMotion defaults to false, validates booleans, and has ja/zh translations', ctx => {
  const { runtime } = bridge(ctx);
  const configPath = join(runtime, 'unified-config.json');
  assert.equal(readUnifiedConfig(configPath).ignoreReducedMotion, false);
  assert.equal(setUnifiedConfig({ ignoreReducedMotion: 'yes' }, configPath), false);
  assert.equal(setUnifiedConfig({ ignoreReducedMotion: true }, configPath), true);
  assert.equal(readUnifiedConfig(configPath).ignoreReducedMotion, true);
  assert.equal(translate('ja', 'Ignore Reduced Motion'), 'OS のアニメーション設定を無視');
  assert.equal(translate('zh', 'Ignore Reduced Motion'), '忽略系统减少动画设置');
});

test('edgeInset defaults to 0, validates 0..96 integers, shifts edges, and has ja/zh translations', ctx => {
  const { runtime } = bridge(ctx);
  const configPath = join(runtime, 'unified-config.json');
  assert.equal(readUnifiedConfig(configPath).edgeInset, 0);
  assert.equal(setUnifiedConfig({ edgeInset: -1 }, configPath), false);
  assert.equal(setUnifiedConfig({ edgeInset: 97 }, configPath), false);
  assert.equal(setUnifiedConfig({ edgeInset: 12.5 }, configPath), false);
  assert.equal(setUnifiedConfig({ edgeInset: 64 }, configPath), true);
  assert.equal(readUnifiedConfig(configPath).edgeInset, 64);

  const area = { x: 0, y: 0, width: 1920, height: 1040 };
  const base = placeDesktopWindow({ x: 2000, y: 500 }, area, { side: 'left', scale: 1, showPet: true, showQuotaRing: true, showContextRing: true, edgeInset: 0 });
  const inset = placeDesktopWindow({ x: 2000, y: 500 }, area, { side: 'left', scale: 1, showPet: true, showQuotaRing: true, showContextRing: true, edgeInset: 64 });
  assert.equal(inset.x - base.x, -64);
  assert.equal(translate('ja', 'Edge Inset'), '画面端の余白詰め');
  assert.equal(translate('zh', 'Edge Inset'), '贴边缩进');
});

test('desktop setup runs Electron 45 install.js when npm install omits the binary', { skip: process.platform === 'win32' }, t => {
  const { runtime } = bridge(t);
  const binaries = join(runtime, 'bin');
  const marker = join(runtime, 'installer-ran');
  mkdirSync(binaries);
  const executableName = process.platform === 'darwin' ? join('Electron.app', 'Contents', 'MacOS', 'Electron') : 'electron';
  const fakeNpm = `#!${process.execPath}
const { mkdirSync, writeFileSync } = require('node:fs');
mkdirSync('node_modules/.bin', { recursive: true });
mkdirSync('node_modules/electron', { recursive: true });
writeFileSync('node_modules/.bin/electron', '');
writeFileSync('node_modules/electron/install.js', [
  "const { mkdirSync, writeFileSync } = require('node:fs');",
  "const { join } = require('node:path');",
  "writeFileSync(process.env.GEMINI_CHAN_INSTALLER_MARKER, 'ran');",
  "if (process.env.GEMINI_CHAN_INSTALLER_FAIL === '1') process.exit(1);",
  "const name = " + JSON.stringify(${JSON.stringify(executableName)}) + ";",
  "const binary = join(__dirname, 'dist', name);",
  "mkdirSync(require('node:path').dirname(binary), { recursive: true });",
  "writeFileSync(join(__dirname, 'path.txt'), name);",
  "writeFileSync(binary, '', { mode: 0o755 });"
].join('\\n'));
`;
  writeFileSync(join(binaries, 'npm'), fakeNpm, { mode: 0o755 });

  const ok = spawnSync(process.execPath, [join(root, 'scripts/setup-desktop.mjs')], {
    env: { ...process.env, PATH: binaries, GEMINI_CHAN_DATA_DIR: runtime, GEMINI_CHAN_INSTALLER_MARKER: marker },
    encoding: 'utf8', timeout: 5000
  });
  assert.ifError(ok.error);
  assert.equal(ok.status, 0, ok.stderr);
  assert.equal(readFileSync(marker, 'utf8'), 'ran');
  const runtimeDir = join(runtime, 'desktop-runtime');
  assert.equal(electronExecutable(runtimeDir), join(runtimeDir, 'node_modules', 'electron', 'dist', executableName));

  const runtimeFail = bridge(t).runtime;
  const failBins = join(runtimeFail, 'bin');
  const failMarker = join(runtimeFail, 'installer-ran');
  mkdirSync(failBins);
  writeFileSync(join(failBins, 'npm'), fakeNpm, { mode: 0o755 });
  const failed = spawnSync(process.execPath, [join(root, 'scripts/setup-desktop.mjs')], {
    env: {
      ...process.env, PATH: failBins, GEMINI_CHAN_DATA_DIR: runtimeFail,
      GEMINI_CHAN_INSTALLER_MARKER: failMarker, GEMINI_CHAN_INSTALLER_FAIL: '1'
    },
    encoding: 'utf8', timeout: 5000
  });
  assert.notEqual(failed.status, 0);
  assert.match(failed.stderr, /Download Electron by running node/);
});

test('Linux desktop launches pass --ozone-platform=x11 and selectively use ShapeInput on Wayland', () => {
  assert.deepEqual(electronArgs('linux'), ['--ozone-platform=x11', '.']);
  assert.deepEqual(electronArgs('darwin'), ['.']);
  assert.deepEqual(electronArgs('win32'), ['.']);

  assert.equal(usesWindowShape('linux', { WAYLAND_DISPLAY: 'wayland-1' }), true);
  assert.equal(usesWindowShape('linux', { XDG_SESSION_TYPE: 'wayland' }), true);
  assert.equal(usesWindowShape('linux', { DISPLAY: ':0', XDG_SESSION_TYPE: 'x11' }), false);
  assert.equal(usesWindowShape('darwin', { WAYLAND_DISPLAY: 'wayland-1' }), false);
  assert.equal(usesWindowShape('win32', { XDG_SESSION_TYPE: 'wayland' }), false);


});

test('X11 input shape client parses display and Xauthority and encodes SHAPE ShapeInput requests', async () => {
  assert.deepEqual(parseX11Display(':0'), { socketPath: '/tmp/.X11-unix/X0', host: '', displayNumber: '0' });
  assert.deepEqual(parseX11Display('unix:2.1'), { socketPath: '/tmp/.X11-unix/X2', host: '', displayNumber: '2' });
  assert.equal(parseX11Display('127.0.0.1:10.0'), null);
  assert.equal(parseX11Display('/tmp/unknown-display'), null);
  assert.deepEqual(parseX11Display('/tmp/.X11-unix/X2'), parseX11Display(':2'));
  assert.equal(parseX11Display('invalid'), null);

  function authEntry(family, address, number, name, data) {
    const parts = [address, number, name].map(text => Buffer.from(text, 'utf8'));
    parts.push(Buffer.from(data));
    const total = 2 + parts.reduce((sum, part) => sum + 2 + part.length, 0);
    const buffer = Buffer.alloc(total);
    buffer.writeUInt16BE(family, 0);
    let offset = 2;
    for (const part of parts) {
      buffer.writeUInt16BE(part.length, offset);
      part.copy(buffer, offset + 2);
      offset += 2 + part.length;
    }
    return buffer;
  }
  const cookieA = Buffer.from([1, 2, 3, 4]);
  const cookieB = Buffer.from([5, 6, 7, 8]);
  const rawAuth = Buffer.concat([
    authEntry(65535, '', '0', 'MIT-MAGIC-COOKIE-1', cookieA),
    authEntry(256, 'workstation', '0', 'MIT-MAGIC-COOKIE-1', cookieB)
  ]);
  const parsedAuth = parseXauthority(rawAuth);
  assert.equal(parsedAuth.length, 2);
  assert.deepEqual(selectXauthority(parsedAuth, parseX11Display(':0'), 'workstation').data, cookieB);
  assert.deepEqual(selectXauthority(parsedAuth, parseX11Display(':0'), 'other-host').data, cookieA);

  const setup = encodeSetupRequest({ name: 'MIT-MAGIC-COOKIE-1', data: cookieB });
  assert.equal(setup[0], 0x6c);
  assert.equal(setup.readUInt16LE(2), 11);
  assert.equal(setup.readUInt16LE(6), 18);
  assert.equal(setup.readUInt16LE(8), 4);
  assert.equal(setup.length % 4, 0);

  const query = encodeQueryExtension('SHAPE');
  assert.equal(query[0], 98);
  assert.equal(query.readUInt16LE(4), 5);
  assert.equal(query.subarray(8, 13).toString('ascii'), 'SHAPE');

  const rectPacket = encodeShapeInputRectangles(129, 0x2000003, [{ x: 10, y: 20, width: 30, height: 40 }]);
  assert.equal(rectPacket[0], 129);
  assert.equal(rectPacket[1], 1);
  assert.equal(rectPacket.readUInt16LE(2), 6);
  assert.equal(rectPacket[4], 0); // ShapeSet
  assert.equal(rectPacket[5], 2); // ShapeInput
  assert.equal(rectPacket.readUInt32LE(8), 0x2000003);
  assert.deepEqual([
    rectPacket.readInt16LE(16), rectPacket.readInt16LE(18),
    rectPacket.readUInt16LE(20), rectPacket.readUInt16LE(22)
  ], [10, 20, 30, 40]);

  const resetPacket = encodeResetInputShape(129, 0x2000003);
  assert.equal(resetPacket[0], 129);
  assert.equal(resetPacket[1], 2); // X_ShapeMask
  assert.equal(resetPacket[5], 2); // ShapeInput
  assert.equal(resetPacket.readUInt32LE(16), 0); // None

  // Handshake against a mock X11 socket
  const writes = [];
  const socket = new EventEmitter();
  socket.write = data => {
    writes.push(Buffer.from(data));
    if (writes.length === 1) {
      const header = Buffer.alloc(8);
      header[0] = 1;
      header.writeUInt16LE(5, 6); // 20-byte body
      const body = Buffer.alloc(20);
      body.writeUInt16LE(1024, 18); // maxRequestWords
      socket.emit('data', Buffer.concat([header, body]));
    } else if (writes.length === 2) {
      const reply = Buffer.alloc(32);
      reply[0] = 1;
      reply[8] = 1; // SHAPE present
      reply[9] = 131; // major opcode
      socket.emit('data', reply);
    }
  };
  socket.end = () => socket.emit('close');
  socket.destroy = () => socket.emit('close');
  const pending = connectX11InputShape({
    env: { DISPLAY: ':0' },
    connect() {
      queueMicrotask(() => socket.emit('connect'));
      return socket;
    }
  });
  const client = await pending;
  assert.ok(client);
  assert.equal(client.maxRects, 510);
  assert.equal(client.setRectangles(0x2000003, [{ x: 1, y: 2, width: 3, height: 4 }]), true);
  assert.equal(writes[2][0], 131);
  assert.equal(writes[2][1], 1);
  assert.equal(writes[2][5], 2);
  assert.equal(client.setRectangles(0x2000003, null), true);
  assert.equal(writes[3][0], 131);
  assert.equal(writes[3][1], 2);
  const nativeHandle = Buffer.alloc(4);
  nativeHandle.writeUInt32LE(0x2000003);
  const ignored = [];
  const input = createOverlayInput({
    isDestroyed: () => false, getNativeWindowHandle: () => nativeHandle,
    setIgnoreMouseEvents: value => ignored.push(value)
  }, client);
  input.place({ x: 0, y: 0 }, 1, 1);
  input.setRegions([{ x: 0, y: 0, width: 52, height: 52, circle: true }]);
  input.poll({ x: 26, y: 26 });
  assert.equal(input.nativeShapeActive, true);
  // A fragmented BadWindow after QueryExtension. The socket stays connected
  // until the whole error is present, then all native shapes become unusable.
  const error = Buffer.alloc(32);
  error[1] = 3;
  error.writeUInt16LE(4, 2);
  error.writeUInt32LE(0x2000003, 4);
  socket.emit('data', error.subarray(0, 11));
  assert.equal(input.nativeShapeActive, true);
  socket.emit('data', error.subarray(11));
  assert.equal(input.nativeShapeActive, false);
  assert.equal(client.setRectangles(0x2000003, null), false);
  input.poll({ x: 26, y: 26 });
  input.poll({ x: 1, y: 1 });
  assert.deepEqual(ignored, [true, false, true]);
});

function mockX11Shape({ restoreDelayMs = 20, extraReplyWords = 0 } = {}) {
  const writes = [];
  const socket = new EventEmitter();
  socket.write = data => {
    writes.push(Buffer.from(data));
    if (writes.length === 1) {
      const header = Buffer.alloc(8);
      header[0] = 1;
      header.writeUInt16LE(5, 6);
      const body = Buffer.alloc(20);
      body.writeUInt16LE(1024, 18);
      socket.emit('data', Buffer.concat([header, body]));
    } else if (writes.length === 2) {
      const reply = Buffer.alloc(32 + extraReplyWords * 4);
      reply[0] = 1;
      reply.writeUInt32LE(extraReplyWords, 4);
      reply[8] = 1;   // SHAPE present
      reply[9] = 129; // major opcode
      reply[10] = 64; // shapeEventBase
      socket.emit('data', reply);
    }
  };
  let destroyCalls = 0;
  socket.destroy = () => { destroyCalls++; socket.emit('close'); };

  const ready = connectX11InputShape({
    env: { DISPLAY: ':0' },
    restoreDelayMs,
    connect() {
      queueMicrotask(() => socket.emit('connect'));
      return socket;
    }
  });
  return { ready, socket, writes, get destroyCalls() { return destroyCalls; } };
}

function makeShapeNotify({ xid, shaped, width = 255, height = 318, kind = 2 }) {
  const event = Buffer.alloc(32);
  event[0] = 64;
  event[1] = kind;
  event.writeUInt32LE(xid, 4);
  event.writeUInt16LE(width, 12);
  event.writeUInt16LE(height, 14);
  event[20] = shaped;
  return event;
}

test('X11 input shape subscribes to ShapeNotify and coalesces ShapeInput restoration when Chromium resets window regions', async () => {
  const { ready, socket, writes } = mockX11Shape();
  const client = await ready;
  assert.ok(client);
  const ringXid = 0x2000005;
  assert.equal(client.setRectangles(ringXid, [{ x: 108, y: 139, width: 39, height: 39 }]), true);

  assert.equal(writes.length, 4);
  assert.equal(writes[2][0], 129);
  assert.equal(writes[2][1], 6, 'sends SelectInput before the first setRectangles packet');
  assert.equal(writes[2].readUInt32LE(4), ringXid);
  assert.equal(writes[2][8], 1);
  assert.equal(writes[3][0], 129);
  assert.equal(writes[3][1], 1, 'sends ShapeRectangles right after SelectInput');
  const selectWrites = () => writes.filter(buf => buf[0] === 129 && buf[1] === 6).length;
  const rectWrites = () => writes.filter(buf => buf[0] === 129 && buf[1] === 1).length;
  assert.equal(selectWrites(), 1);
  assert.equal(rectWrites(), 1);

  for (let i = 0; i < 30; i++) socket.emit('data', makeShapeNotify({ xid: ringXid, shaped: 0 }));
  assert.equal(rectWrites(), 1, 'debounces ShapeNotify burst instead of ping-ponging synchronously');
  await new Promise(resolve => setTimeout(resolve, 40));
  assert.equal(rectWrites(), 2, 'coalesces burst into a single trailing ShapeInput restore');

  client.setPaused(true);
  for (let i = 0; i < 10; i++) socket.emit('data', makeShapeNotify({ xid: ringXid, shaped: 0 }));
  await new Promise(resolve => setTimeout(resolve, 40));
  assert.equal(rectWrites(), 2, 'suppresses ShapeInput writes while paused');
  client.setPaused(false);
  await new Promise(resolve => setTimeout(resolve, 40));
  assert.equal(rectWrites(), 3, 'flushes deferred ShapeInput restore once after unpausing');

  socket.emit('data', makeShapeNotify({ xid: ringXid, shaped: 1, width: 39, height: 39 }));
  await new Promise(resolve => setTimeout(resolve, 35));
  assert.equal(rectWrites(), 3);

  assert.equal(client.setRectangles(ringXid, null), true);
  assert.equal(selectWrites(), 1, 'sends SelectInput only once per XID');
  socket.emit('data', makeShapeNotify({ xid: ringXid, shaped: 0 }));
  await new Promise(resolve => setTimeout(resolve, 35));
  assert.equal(rectWrites(), 3);
  client.close();
});

test('X11 forgetWindow cancels restores and resubscribes when an XID is reused', async t => {
  const { ready, socket, writes } = mockX11Shape();
  const client = await ready;
  t.after(() => client.close());
  const first = 31, second = 32;
  const rectangles = [{ x: 1, y: 2, width: 3, height: 4 }];
  const notify = xid => socket.emit('data', makeShapeNotify({ xid, shaped: 0 }));
  client.setRectangles(first, rectangles);
  client.setRectangles(second, rectangles);
  notify(first);
  notify(second);
  client.forgetWindow(first);
  client.forgetWindow(first);
  notify(first);
  await new Promise(resolve => setTimeout(resolve, 40));
  assert.deepEqual(writes.slice(6).map(packet => packet.readUInt32LE(8)), [second]);

  client.setRectangles(first, rectangles);
  assert.equal(writes.at(-2)[1], 6, 'a reused XID gets a fresh ShapeNotify subscription');
  client.setPaused(true);
  notify(first);
  client.forgetWindow(first);
  client.setPaused(false);
  const count = writes.length;
  await new Promise(resolve => setTimeout(resolve, 40));
  assert.equal(writes.length, count, 'forgetting a paused window discards its deferred shape');
});

test('X11 disconnect paths cancel restores and close the connection idempotently', async t => {
  const restoreDelayMs = 1000;
  const schedule = t.mock.method(globalThis, 'setTimeout');
  const cancel = t.mock.method(globalThis, 'clearTimeout');
  const mapClear = Map.prototype.clear;
  const setClear = Set.prototype.clear;
  const clearedMaps = [], clearedSets = [];
  t.mock.method(Map.prototype, 'clear', function () {
    clearedMaps.push([...this]);
    mapClear.call(this);
  });
  t.mock.method(Set.prototype, 'clear', function () {
    clearedSets.push([...this]);
    setClear.call(this);
  });
  for (const reason of ['close', 'error', 'protocol error', 'explicit close']) {
    const mock = mockX11Shape({ restoreDelayMs });
    const { socket, writes } = mock;
    const client = await mock.ready;
    const xid = 31;
    client.setRectangles(xid, [{ x: 1, y: 2, width: 3, height: 4 }]);
    client.setRectangles(32, []);
    const event = makeShapeNotify({ xid, shaped: 0 });
    client.setPaused(true);
    socket.emit('data', event);
    client.setPaused(false);
    const restore = schedule.mock.calls.at(-1);
    assert.equal(restore.arguments[1], restoreDelayMs);
    const mapStart = clearedMaps.length;
    const setStart = clearedSets.length;

    const frame = reason === 'protocol error' ? Buffer.alloc(32) : event;
    socket.emit('data', frame.subarray(0, 12));
    if (reason === 'protocol error') socket.emit('data', Buffer.concat([frame.subarray(12), event.subarray(0, 12)]));
    else if (reason === 'close') socket.emit('close');
    else if (reason === 'error') socket.emit('error', new Error('Connection lost'));
    else client.close();

    assert.equal(client.available, false, reason);
    assert.ok(cancel.mock.calls.some(call => call.arguments[0] === restore.result), reason);
    assert.deepEqual(clearedMaps.slice(mapStart), [[[xid, restore.result]], [[xid, writes[3]], [32, writes[5]]]], reason);
    assert.deepEqual(clearedSets.slice(setStart), [[xid], [xid, 32]], reason);
    client.setPaused(true);
    client.setPaused(false);
    socket.emit('data', event);
    assert.equal(client.setRectangles(xid, []), false, reason);
    client.close();
    assert.equal(mock.destroyCalls, reason === 'close' ? 0 : 1, reason);
    assert.equal(writes.length, 6, reason);
  }
});

test('X11 input shape rejects a QueryExtension reply with trailing words', async () => {
  const mock = mockX11Shape({ extraReplyWords: 1 });
  assert.equal(await mock.ready, null);
  assert.equal(mock.destroyCalls, 1);
  assert.equal(mock.writes.length, 2);
});

test('showDockIcon hides macOS Dock by default, validates booleans, and wires Dock/Taskbar toggles', t => {
  const directory = mkdtempSync(join(tmpdir(), 'gemini-dock-toggle-'));
  t.after(() => rmSync(directory, { recursive: true }));
  const configPath = join(directory, 'unified-config.json');
  assert.equal(readUnifiedConfig(configPath).showDockIcon, false);
  assert.equal(setUnifiedConfig({ showDockIcon: 'yes' }, configPath), false);
  assert.equal(setUnifiedConfig({ showDockIcon: true }, configPath), true);
  assert.equal(readUnifiedConfig(configPath).showDockIcon, true);

  const sidecarHtml = readFileSync(join(root, 'sidecars/gemini_chan/index.html'), 'utf8');
  assert.ok(sidecarHtml.includes('id="pref-showDockIcon"'));

  const desktopMain = readFileSync(join(root, 'desktop/main.mjs'), 'utf8');
  assert.match(desktopMain, /app\.dock\?\.hide\(\)/);
  assert.match(desktopMain, /app\.dock\?\.show\(\)/);
  assert.match(desktopMain, /window\.setSkipTaskbar\(!show\)/);
  assert.match(desktopMain, /skipTaskbar: win \|\| !presentation\.showDockIcon/);
  assert.match(desktopMain, /createTaskbarHost\(BrowserWindow/);
  assert.match(desktopMain, /onClick: toggleVisibility/);
  // A macOS Dock click restores hidden overlays and leaves visible overlays alone.
  assert.match(desktopMain, /app\.on\('activate', restore\)/);

  for (const lang of Object.keys(languages)) {
    assert.ok(translate(lang, 'Show Dock Icon').length > 0);
    assert.ok(translate(lang, 'Show Taskbar Icon').length > 0);
    assert.ok(translate(lang, 'Show Dock / Taskbar Icon').length > 0);
  }
});

test('3-state ring display supports always/click/hidden, two-way syncs booleans, and coexists with single-click headpat', t => {
  const directory = mkdtempSync(join(tmpdir(), 'gemini-ring-click-'));
  t.after(() => rmSync(directory, { recursive: true }));
  const configPath = join(directory, 'unified-config.json');
  const defaults = readUnifiedConfig(configPath);
  assert.equal(defaults.quotaRingDisplay, 'always');
  assert.equal(defaults.contextRingDisplay, 'always');
  assert.equal(setUnifiedConfig({ quotaRingDisplay: 'sometimes' }, configPath), false);
  assert.equal(setUnifiedConfig({ contextRingDisplay: 1 }, configPath), false);

  assert.equal(setUnifiedConfig({ quotaRingDisplay: 'click', contextRingDisplay: 'hidden' }, configPath), true);
  const updated = readUnifiedConfig(configPath);
  assert.equal(updated.quotaRingDisplay, 'click');
  assert.equal(updated.showQuotaRing, true);
  assert.equal(updated.contextRingDisplay, 'hidden');
  assert.equal(updated.showContextRing, false);

  assert.equal(setUnifiedConfig({ showContextRing: true }, configPath), true);
  assert.equal(readUnifiedConfig(configPath).contextRingDisplay, 'always');
  assert.equal(setUnifiedConfig({ showQuotaRing: false }, configPath), true);
  assert.equal(readUnifiedConfig(configPath).quotaRingDisplay, 'hidden');

  const sidecarHtml = readFileSync(join(root, 'sidecars/gemini_chan/index.html'), 'utf8');
  assert.ok(sidecarHtml.includes('id="pref-quotaRingDisplay"'));
  assert.ok(sidecarHtml.includes('id="pref-contextRingDisplay"'));
  assert.match(sidecarHtml, /<option value="click" data-text="Click to Show">/);

  const desktopMain = readFileSync(join(root, 'desktop/main.mjs'), 'utf8');
  assert.match(desktopMain, /\['Always Show', 'always'\], \['Click to Show', 'click'\], \['Hide', 'hidden'\]/);

  assert.match(desktopMain, /ringsRevealed = !ringsRevealed;\s*syncVisibility\(\);/);

  for (const lang of Object.keys(languages)) {
    assert.ok(translate(lang, 'Always Show').length > 0);
    assert.ok(translate(lang, 'Click to Show').length > 0);
    assert.ok(translate(lang, 'Hide').length > 0);
  }
});

test('desktop controls and their new hints have four-language copy', () => {
  for (const key of [
    'Ignore Reduced Motion', 'Edge Inset', 'Show Dock Icon', 'Show Taskbar Icon', 'Show Dock / Taskbar Icon',
    'Always Show', 'Click to Show', 'Hide', 'Reset Desktop Positions',
    'Click to pet & toggle rings · Drag to move · Right-click for actions'
  ]) {
    assert.equal(translate('en', key), key);
    for (const language of ['zh', 'zh-TW', 'ja']) assert.notEqual(translate(language, key), key, language);
  }
});

test('desktop saves independent points, migrates existing config once and resets all three through the shared store', t => {
  const { runtime } = bridge(t);
  const path = join(runtime, 'unified-config.json');
  writeJson(path, { autoMode: true, pinned: null, scale: 0.8, revision: 7 });
  writeJson(join(runtime, 'desktop-settings.json'), { position: { x: -500, y: 230 }, positionSide: 'left' });
  let config = readUnifiedConfig(path);
  assert.deepEqual(config.characterPosition, { x: -144, y: 364 });
  assert.equal(config.revision, 7);
  const quota = { x: -276, y: 516 };
  const context = { x: 625, y: -210 };
  assert.ok(setUnifiedConfig({ quotaRingPosition: quota }, path));
  assert.ok(setUnifiedConfig({ contextRingPosition: context }, path));
  assert.ok(setUnifiedConfig({ characterPosition: { x: 711, y: 400 } }, path));
  assert.equal(setUnifiedConfig({ contextRingPosition: { x: Infinity, y: 1 } }, path), false);
  assert.ok(setUnifiedConfig({ showQuotaRing: false, scale: 0.6 }, path));
  config = readUnifiedConfig(path);
  assert.deepEqual(config.quotaRingPosition, quota);
  assert.deepEqual(config.contextRingPosition, context);
  assert.deepEqual(config.characterPosition, { x: 711, y: 400 });
  assert.ok(setUnifiedConfig({ quotaRingPosition: { ...quota } }, path));
  assert.equal(readUnifiedConfig(path).revision, config.revision);
  assert.ok(resetDesktopPositions(path));
  for (const key of Object.values(desktopPositionKeys)) assert.equal(readUnifiedConfig(path)[key], null);
  assert.equal(readUnifiedConfig(path).showQuotaRing, false);
  assert.equal(readUnifiedConfig(path).scale, 0.6);
});

test('ring click modes work with all eight desktop combinations and restore after a global pause', t => {
  const { runtime } = bridge(t);
  const path = join(runtime, 'unified-config.json');
  for (let mask = 0; mask < 8; mask++) {
    const flags = displayKeys.map((_, bit) => Boolean(mask & (1 << bit)));
    const [character, quota, context] = flags;
    assert.ok(setUnifiedConfig({
      showPet: character, quotaRingDisplay: quota ? 'click' : 'hidden', contextRingDisplay: context ? 'always' : 'hidden'
    }, path));
    const config = readUnifiedConfig(path);
    assert.equal(desktopMask(config), mask);
    assert.deepEqual(visibleDesktopElements(config, false), { character, quota: quota && !character, context });
    assert.deepEqual(visibleDesktopElements(config, true), { character, quota, context });
    assert.deepEqual(visibleDesktopElements(config, true, true), { character: false, quota: false, context: false });
  }
  assert.ok(toggleDesktopMask(path));
  assert.equal(desktopMask(readUnifiedConfig(path)), 0);
  assert.ok(toggleDesktopMask(path));
  assert.equal(readUnifiedConfig(path).quotaRingDisplay, 'click');
  assert.equal(desktopMask(readUnifiedConfig(path)), 7);
});

test('docked rings follow the pet and independent ring centers can span displays at every scale', () => {
  const right = { x: 0, y: 24, width: 1440, height: 876 };
  const left = { x: -1280, y: -130, width: 1280, height: 840 };
  const dock = { showPet: true, showQuotaRing: true, showContextRing: true };
  for (const scale of desktopScales) {
    const pet = { x: 600, y: 400 };
    const movedPet = { x: 780, y: 400 };
    const quota = dockedRingPoint('quota', pet, 'left', scale, dock);
    const context = dockedRingPoint('context', pet, 'left', scale, dock);
    assert.ok(context.x < quota.x);
    assert.equal(dockedRingPoint('quota', movedPet, 'left', scale, dock).x, quota.x + 180);
    assert.equal(dockedRingPoint('context', movedPet, 'left', scale, dock).x, context.x + 180);
    const detached = placeRingWindow({ x: -753, y: 0 }, left, scale, 0);
    assert.deepEqual(detached.center, { x: -753, y: 0 });
    assert.equal(detached.bounds.x + detached.ring.x * detached.scale, detached.center.x);
    assert.equal(detached.bounds.y + detached.ring.y * detached.scale, detached.center.y);
    const independent = placeRingWindow({ x: 1188, y: 801 }, right, scale, 0);
    assert.deepEqual(independent.center, { x: 1188, y: 801 });
    const flush = placeRingWindow({ x: -3000, y: -999 }, left, scale, 0);
    const inset = placeRingWindow({ x: -3000, y: -999 }, left, scale, 60);
    assert.equal(inset.center.x - flush.center.x, Math.round(60 * scale));
    assert.equal(inset.center.y, flush.center.y);
    for (const [area, item] of [[left, inset], [right, independent]]) {
      const { x, y, width, height } = item.bounds;
      assert.ok(x >= area.x && y >= area.y);
      assert.ok(x + width <= area.x + area.width && y + height <= area.y + area.height);
    }
  }
});

test('ring cards fit beside their own meter at all screen edges', () => {
  const viewport = { width: 340, height: 424 };
  const report = { width: 244, height: 176 };
  for (const x of [38, 170, 302]) {
    for (const y of [38, 212, 386]) {
      const placement = ringReportPlacement({ x, y }, 28, viewport, report);
      const visibleHeight = Math.min(report.height, placement.maxHeight);
      assert.ok(placement.x >= 10 && placement.x + report.width <= viewport.width - 10);
      assert.ok(placement.y >= 10 && placement.y + visibleHeight <= viewport.height - 10);
      assert.ok(placement.y >= y + 28 || placement.y + visibleHeight <= y - 28);
    }
  }
});

test('character silhouettes keep the gap beside the lower body and boots open at compact and small sizes', () => {
  const stage = { x: 255, y: 14, width: 380, height: 296 };
  for (const scale of [0.6, 0.8, 1]) {
    for (const video of [false, true]) {
      const regions = characterHitRegions(stage, video);
      const hit = (x, y) => hitsInteractiveRegion({ x: x * scale, y: y * scale }, { x: 0, y: 0 }, scale, regions);
      assert.ok(hit(448, 114), 'hair or head');
      assert.ok(hit(431, 206), 'body');
      assert.ok(hit(470, 273), 'boot');
      assert.equal(hit(340, 114), false);
      assert.equal(hit(365, 258), false);
      assert.equal(hit(390, 274), false);
      assert.equal(hit(541, 275), false);
    }
  }
});

test('each overlay receives its own input shape, even while another is dragged or its card is opened', () => {
  const updates = [];
  const shape = { available: true, setRectangles(id, rects) { updates.push({ id, rects }); return true; } };
  const makeWindow = id => {
    const handle = Buffer.alloc(4);
    handle.writeUInt32LE(id);
    const ignored = [];
    return { ignored, isDestroyed: () => false, getNativeWindowHandle: () => handle,
      setIgnoreMouseEvents: value => ignored.push(value) };
  };
  const circle = { x: 20, y: 20, width: 52, height: 52, circle: true };
  const card = { x: 10, y: 90, width: 150, height: 90, cornerRadius: 12 };
  const windows = [31, 32, 33].map(makeWindow);
  const [pet, quota, context] = windows.map(window => createOverlayInput(window, shape));
  for (const [index, input] of [pet, quota, context].entries()) {
    input.place({ x: -200, y: 250 }, 0.8, 2);
    input.setRegions(index === 0 ? [] : [circle]);
    input.poll();
  }
  assert.deepEqual(updates.map(({ id }) => id), [31, 32, 33]);
  assert.deepEqual(updates[0].rects, []);
  assert.deepEqual(updates[1].rects, updates[2].rects);
  assert.equal(Math.min(...updates[1].rects.map(rect => rect.x)), 32);
  quota.capture(true);
  quota.poll();
  assert.deepEqual(updates.at(-1), { id: 32, rects: null });
  context.setRegions([circle, card]);
  context.poll();
  assert.equal(updates.at(-1).id, 33);
  assert.ok(updates.at(-1).rects.some(rect => rect.y >= 144));
  quota.capture(false);
  quota.poll();
  assert.deepEqual(updates.at(-1), updates[1]);
  assert.equal(quota.nativeShapeActive, true);
  quota.invalidate();
  assert.equal(quota.nativeShapeActive, false);
  quota.poll();
  assert.deepEqual(updates.at(-1), updates[1]);
  shape.available = false;
  context.poll({ x: -180, y: 256 });
  context.poll({ x: -164, y: 286 });
  assert.deepEqual(windows[2].ignored, [true, false]);
});

test('Windows overlay menus restore the taskbar icon only if it is still enabled on dismiss', () => {
  const calls = [];
  let dismiss;
  const window = {
    isDestroyed: () => false, setFocusable: value => calls.push(value), focus: () => calls.push('focus'),
    setSkipTaskbar: value => calls.push(['skipTaskbar', value])
  };
  const menu = { popup(options) { assert.equal(options.window, window); dismiss = options.callback; } };
  let taskbarIcon = true;
  const showTaskbarIcon = () => taskbarIcon;
  const onClose = () => calls.push('closed');
  popupOverlayMenu(menu, window, onClose, 'win32', { showTaskbarIcon });
  assert.deepEqual(calls, [true, 'focus']);
  dismiss();
  assert.deepEqual(calls, [true, 'focus', false, ['skipTaskbar', false], 'closed']);
  calls.length = 0;
  popupOverlayMenu(menu, window, onClose, 'win32', { showTaskbarIcon });
  assert.deepEqual(calls, [true, 'focus']);
  taskbarIcon = false;
  dismiss();
  assert.deepEqual(calls, [true, 'focus', false, 'closed']);

  popupOverlayMenu(menu, window, onClose, 'darwin');
  dismiss();
  assert.deepEqual(calls.slice(-2), ['closed', 'closed']);

  calls.length = 0;
  const position = { x: 25, y: 40 };
  const tray = { popUpContextMenu: (...args) => calls.push(args) };
  popupOverlayMenu(menu, window, onClose, 'win32', {
    showTaskbarIcon, tray, position
  });
  assert.deepEqual(calls, [[menu, position], 'closed']);
});

test('Windows taskbar host stays minimized, toggles on click and quits on close', async () => {
  const { EventEmitter } = await import('node:events');
  const calls = [];
  let created;
  class MockWindow extends EventEmitter {
    constructor(options) { super(); this.options = options; this.destroyed = false; created = this; }
    minimize() { calls.push('minimize'); }
    isDestroyed() { return this.destroyed; }
    destroy() { this.destroyed = true; calls.push('destroy'); }
  }
  const host = createTaskbarHost(MockWindow, {
    title: 'Gemini-chan', icon: 'logo.png', onClick: () => calls.push('toggle'), onClose: () => calls.push('quit')
  });
  assert.equal(created.options.skipTaskbar, false);
  assert.equal(created.options.show, false);
  assert.equal(created.options.opacity, 0);
  assert.deepEqual(calls, ['minimize']);

  created.emit('restore');
  assert.deepEqual(calls, ['minimize', 'toggle']);
  await new Promise(resolve => setTimeout(resolve, 5));
  assert.deepEqual(calls, ['minimize', 'toggle', 'minimize']);

  let prevented = false;
  created.emit('close', { preventDefault: () => { prevented = true; } });
  assert.equal(prevented, true);
  assert.equal(calls.at(-1), 'quit');

  host.destroy();
  assert.equal(calls.at(-1), 'destroy');
  created.emit('restore');
  assert.equal(calls.at(-1), 'destroy');
});

test('desktop logger skips multiply linked files without appending or rotating', t => {
  const { runtime } = bridge(t);
  const log = join(runtime, 'desktop.log');
  const original = join(runtime, 'original');
  writeFileSync(original, 'keep original');
  linkSync(original, log);
  createLogger(log)('must not append');
  assert.equal(readFileSync(original, 'utf8'), 'keep original');
  const large = 'x'.repeat(512 * 1024);
  writeFileSync(original, large);
  for (const platform of ['darwin', 'win32']) {
    createLogger(log, platform)('must not truncate');
    assert.equal(readFileSync(original, 'utf8'), large);
  }
});

test('Windows log rotation verifies the reopened file before truncation', t => {
  const { runtime } = bridge(t);
  const result = spawnSync(process.execPath, ['--input-type=module', '--eval', `
    import assert from 'node:assert/strict';
    import fs from 'node:fs';
    import { join } from 'node:path';
    import { syncBuiltinESMExports } from 'node:module';
    const log = join(${JSON.stringify(runtime)}, 'desktop.log');
    const sentinel = log + '.sentinel';
    const original = 'x'.repeat(512 * 1024);
    fs.writeFileSync(log, original);
    fs.writeFileSync(sentinel, 'keep original');
    const open = fs.openSync;
    let swapped = false;
    fs.openSync = (path, flags, mode) => {
      if (path === log && typeof flags === 'number' && !(flags & fs.constants.O_APPEND)) {
        assert.equal(flags & fs.constants.O_TRUNC, 0, 'opening must not truncate');
        assert.equal(flags & fs.constants.O_CREAT, 0, 'rotation must not create a replacement');
        swapped = true;
        return open(sentinel, flags, mode);
      }
      return open(path, flags, mode);
    };
    syncBuiltinESMExports();
    const { createLogger } = await import('./desktop/logger.mjs');
    createLogger(log, 'win32')('leave both files alone');
    assert.ok(swapped);
    assert.equal(fs.readFileSync(sentinel, 'utf8'), 'keep original');
    assert.equal(fs.readFileSync(log, 'utf8'), original);
    fs.openSync = open;
    syncBuiltinESMExports();
    const write = createLogger(log, 'win32');
    write('first entry after rotation');
    write('second entry after rotation');
    const written = fs.readFileSync(log, 'utf8');
    assert.ok(written.length < 200 && !written.includes('\\0'));
    assert.match(written, /first entry after rotation\\n.*second entry after rotation/);
  `], { cwd: root, encoding: 'utf8' });
  assert.ifError(result.error);
  assert.equal(result.status, 0, result.stderr);
});

test('Windows atomic writes retry transient rename errors and stop after bounded backoff', t => {
  const { runtime } = bridge(t);
  const result = spawnSync(process.execPath, ['--input-type=module', '--eval', `
    import assert from 'node:assert/strict';
    import fs from 'node:fs';
    import { join } from 'node:path';
    import { syncBuiltinESMExports } from 'node:module';
    Object.defineProperty(process, 'platform', { value: 'win32' });
    const directory = ${JSON.stringify(runtime)};
    const target = join(directory, 'data');
    const rename = fs.renameSync;
    let errors = ['EACCES', 'EPERM', 'EBUSY'];
    let attempts = 0;
    const waits = [];
    Atomics.wait = (_array, _index, _value, ms) => waits.push(ms);
    fs.renameSync = (source, destination) => {
      const code = errors[attempts++];
      if (code) throw Object.assign(new Error(code), { code });
      rename(source, destination);
    };
    syncBuiltinESMExports();
    const { writeAtomic } = await import('./scripts/runtime-paths.mjs');
    writeAtomic(target, 'new state');
    assert.equal(attempts, 4);
    assert.deepEqual(waits.splice(0), [5, 10, 15]);
    assert.equal(fs.readFileSync(target, 'utf8'), 'new state');
    attempts = 0;
    errors = Array(8).fill('EBUSY');
    assert.throws(() => writeAtomic(target, 'failed replacement'), { code: 'EBUSY' });
    assert.equal(attempts, 6);
    assert.deepEqual(waits, [5, 10, 15, 20, 25]);
    assert.equal(fs.readFileSync(target, 'utf8'), 'new state');
    assert.deepEqual(fs.readdirSync(directory), ['data']);
  `], { cwd: root, encoding: 'utf8' });
  assert.ifError(result.error);
  assert.equal(result.status, 0, result.stderr);
});

test('quota fallback does not run on generic CLI failures or malformed output', async () => {
  const executable = join(root, 'agy');
  for (const error of [Object.assign(new Error('Permission denied'), { code: 2 }),
    Object.assign(new Error('Unknown subcommand: usage'), { code: 2, killed: true })]) {
    const attempts = [];
    const quota = await fetchAgyQuota({
      executable, runFile: async (_file, args) => { attempts.push(args); throw error; }
    });
    assert.equal(quota, emptyQuota);
    assert.deepEqual(attempts, [['usage', '--json']]);
  }
  let calls = 0;
  await fetchAgyQuota({ executable, runFile: async () => { calls++; return { stdout: 'not json' }; } });
  assert.equal(calls, 1);
});


test('sidebar launches from 000 when either ring is enabled in click mode and stops on hidden', t => {
  runSidecarTest(t, String.raw`
    const change = routes.get('POST /api/presentation');
    change({ key: 'showPet', value: false });
    change({ key: 'quotaRingDisplay', value: 'hidden' });
    change({ key: 'contextRingDisplay', value: 'hidden' });
    assert.equal(desktopOperations.at(-1), 'stop');
    for (const key of ['quotaRingDisplay', 'contextRingDisplay']) {
      const shown = change({ key, value: 'click' });
      assert.equal(shown.display[key], 'click');
      assert.equal(desktopOperations.at(-1), 'start');
      const hidden = change({ key, value: 'hidden' });
      assert.equal(hidden.display[key], 'hidden');
      assert.equal(desktopOperations.at(-1), 'stop');
    }
  `);
});


test('all three desktop window titles have exact copy in each supported language', () => {
  const titles = {
    en: ['Desktop Pet', 'Quota Ring', 'Context Ring'],
    zh: ['桌宠', '额度圆盘', '上下文圆盘'],
    'zh-TW': ['桌寵', '額度圓盤', '上下文圓盤'],
    ja: ['デスクトップペット', '利用枠メーター', 'コンテキストメーター']
  };
  for (const language of Object.keys(languages)) {
    assert.deepEqual(titles.en.map(title => translate(language, title)), titles[language]);
  }
});

test('video silhouette leaves the transparent space above and between the ears open', () => {
  const stage = { x: 0, y: 0, width: 380, height: 296 };
  const regions = characterHitRegions(stage, true);
  const hit = (x, y) => hitsInteractiveRegion({ x, y }, stage, 1, regions);
  assert.equal(hit(190, 76), false);
  assert.equal(hit(220, 83), false);
  assert.equal(hit(190, 79), true);
  assert.equal(hit(252, 81), true);
  assert.equal(hit(190, 96), true);
});

function runDesktopMain(t, config, scenario, firstLoads = {}, beforeImport = '') {
  const { runtime } = bridge(t);
  const electron = `
    import { EventEmitter } from 'node:events';
    export const app = Object.assign(new EventEmitter(), {
      commandLine: { appendSwitch() {} }, requestSingleInstanceLock: () => true,
      whenReady: async () => { app.ready = true; }, quit() {
        if (this.quitting) return;
        this.quitting = true;
        this.emit('before-quit');
      }, exit(code) { process.exit(code); }
    });
    const createProtocol = () => ({
      handlers: new Map(),
      handle(scheme, handler) {
        if (!app.ready) throw new Error('Handler registered before ready');
        this.handlers.set(scheme, handler);
      }
    });
    export const protocol = Object.assign(createProtocol(), {
      registerSchemesAsPrivileged(schemes) {
        if (app.ready) throw new Error('Scheme registered after ready');
        this.schemes = schemes;
      }
    });
    const handlers = new Map();
    export const ipcMain = Object.assign(new EventEmitter(), { handle: (name, handler) => handlers.set(name, handler) });
    const primary = { id: 1, scaleFactor: 1, workArea: { x: 0, y: 24, width: 1200, height: 800 } };
    const secondary = { id: 2, scaleFactor: 1, workArea: { x: 1200, y: 24, width: 900, height: 800 } };
    export const screen = Object.assign(new EventEmitter(), {
      primary, secondary, hasSecondary: true, point: { x: 600, y: 400 }, reads: 0,
      getPrimaryDisplay: () => primary,
      getDisplayNearestPoint: ({ x }) => screen.hasSecondary && x >= 1200 ? secondary : primary,
      getCursorScreenPoint() { this.reads++; return this.point; }
    });
    export const windows = new Map();
    export class BrowserWindow extends EventEmitter {
      constructor({ webPreferences }) {
        super();
        this.kind = webPreferences.partition.replace('overlay-', '');
        windows.set(this.kind, this);
        this.id = windows.size;
        this.visible = false;
        this.loads = 0;
        this.startupFailures = (${JSON.stringify(firstLoads)})[this.kind] ?? 0;
        this.messages = new Map();
        this.webContents = Object.assign(new EventEmitter(), {
          isCrashed: () => Boolean(this.crashed), setWindowOpenHandler() {}, setZoomFactor: scale => { this.scale = scale; },
          send: (name, value) => { this.messages.set(name, value); }, mainFrame: {},
          session: { protocol: createProtocol() }
        });
        this.event = { sender: this.webContents, senderFrame: this.webContents.mainFrame };
      }
      send(name, ...args) { return ipcMain.emit('pet:' + name, this.event, ...args); }
      invoke(name, ...args) { return handlers.get('pet:' + name)(this.event, ...args); }
      async loadFile() {
        this.loads++;
        if (this.loads === 1) this.protocolsOnFirstLoad = new Set(this.webContents.session.protocol.handlers.keys());
        if (this.failLoads || this.loads <= this.startupFailures) throw new Error('mock navigation failure');
        this.crashed = false;
        this.invoke('init');
        this.send('ready');
      }
      crash() {
        this.crashed = true;
        this.webContents.emit('render-process-gone', {}, { reason: 'crashed' });
      }
      isDestroyed() { return Boolean(this.destroyed); }
      isVisible() {
        if (this.isDestroyed()) throw new Error('Native window has already been destroyed');
        return this.visible;
      }
      showInactive() { this.visible = true; this.emit('show'); }
      hide() { if (this.visible) { this.visible = false; this.emit('hide'); } }
      setBounds(bounds) { this.bounds = bounds; }
      getBounds() { return this.bounds; }
      getNativeWindowHandle() {
        if (this.isDestroyed()) throw new Error('Native window has already been destroyed');
        return Buffer.from([this.id, 0, 0, 0]);
      }
      setIgnoreMouseEvents(value) { this.ignored = value; }
      setMenuBarVisibility() {}
      setVisibleOnAllWorkspaces() {}
      setWindowButtonVisibility() {}
      setAlwaysOnTop(enabled, level) { this.level = enabled && level; }
      setSkipTaskbar() {}
    }
    export class Tray extends EventEmitter { setToolTip() {} setContextMenu() {} }
    export const Menu = { buildFromTemplate: items => ({ items,
      popup({ callback } = {}) { Menu.shown = items; callback?.(); }
    }) };
    export const globalShortcut = {
      register(_shortcut, callback) { this.toggle = callback; return true; },
      unregisterAll() {}
    };
    export const nativeImage = { createFromPath: () => ({ resize: () => ({ toPNG() {}, addRepresentation() {} }) }) };
  `;
  const electronUrl = 'data:text/javascript,' + encodeURIComponent(electron);
  const shapeUrl = 'data:text/javascript,' + encodeURIComponent(`
    export async function connectX11InputShape() {
      return {
        available: true,
        setRectangles: () => true,
        forgetWindow(xid) { globalThis.forgottenXid = xid; },
        setPaused(paused) { globalThis.shapePaused = paused; },
        close() {}
      };
    }
  `);
  const quotaClientUrl = 'data:text/javascript,' + encodeURIComponent(`
    export async function fetchAgyQuota(options) {
      return typeof globalThis.mockQuota === 'function'
        ? await globalThis.mockQuota(options)
        : (globalThis.mockQuota ?? { available: false, windows: {} });
    }
  `);
  const loader = `
    export function resolve(name, context, next) {
      if (name === 'electron') return { url: ${JSON.stringify(electronUrl)}, shortCircuit: true };
      if (name === './host-focus.mjs') return {
        url: 'data:text/javascript,' + encodeURIComponent('export function watchHostFocus(cb) { globalThis.focusChanged = cb; return () => { globalThis.focusChanged = null; }; }'),
        shortCircuit: true
      };
      if (name === './x11-input-shape.mjs' && context.parentURL.endsWith('/desktop/main.mjs')) {
        return { url: ${JSON.stringify(shapeUrl)}, shortCircuit: true };
      }
      if (name === '../sidecars/gemini_chan/quota-client.mjs' && context.parentURL.endsWith('/desktop/quota-fallback.mjs')) {
        return { url: ${JSON.stringify(quotaClientUrl)}, shortCircuit: true };
      }
      return next(name, context);
    }
  `;
  const script = `
    import assert from 'node:assert/strict';
    import { register } from 'node:module';
    import { setTimeout as delay } from 'node:timers/promises';
    Object.defineProperty(process, 'platform', { value: 'linux' });
    register(${JSON.stringify('data:text/javascript,' + encodeURIComponent(loader))});
    const { app, Menu, windows, screen, globalShortcut, protocol } = await import('electron');
    const { setUnifiedConfig, readUnifiedConfig, writeJson, readJson, desktopToyPath, desktopPidPath, unifiedConfigPath } =
      await import('./scripts/runtime-paths.mjs');
    assert.ok(setUnifiedConfig(${JSON.stringify(config)}));
    const eventually = async condition => {
      for (let i = 0; i < 100; i++) {
        if (condition()) return;
        await delay(15);
      }
      assert.fail('Expected desktop event did not arrive');
    };
    ${beforeImport}
    await import('./desktop/main.mjs');
    await eventually(() => readJson(desktopPidPath));
    const cat = windows.get('character'), quota = windows.get('quota'), context = windows.get('context');
    try { ${scenario} } finally { app.quit(); }
  `;
  const result = spawnSync(process.execPath, ['--input-type=module', '--eval', script], {
    cwd: root, encoding: 'utf8', timeout: 7000,
    env: { ...process.env, GEMINI_CHAN_DATA_DIR: runtime, GEMINI_CHAN_HOST_PID: '',
      XDG_SESSION_TYPE: 'wayland' }
  });
  assert.ifError(result.error);
  assert.equal(result.status, 0, result.stderr || result.stdout);
  assert.equal(readJson(join(runtime, 'desktop-pet.pid')), null, 'normal exit removes the published PID');
}

for (const os of ['darwin', 'win32', 'linux']) test(os + ' follows Antigravity without overriding manual hiding or global pinning', t => {
  runDesktopMain(t, { alwaysOnTop: false }, `
    const all = visible => [cat, quota, context].every(w => w.visible === visible);
    assert.ok(all(false));
    globalThis.focusChanged(true);
    await eventually(() => all(true));
    assert.equal(cat.level, 'floating');
    globalShortcut.toggle();
    globalThis.focusChanged(false);
    globalThis.focusChanged(true);
    assert.ok(all(false));
    globalShortcut.toggle();
    assert.ok(all(true));
    globalThis.focusChanged(false);
    assert.ok(all(false));
    setUnifiedConfig({ alwaysOnTop: true });
    await eventually(() => all(true));
    assert.equal(cat.level, 'screen-saver');
    assert.equal(globalThis.focusChanged, null);
    setUnifiedConfig({ alwaysOnTop: false });
    await eventually(() => all(false));
    globalThis.focusChanged(true);
    assert.ok(all(true));
    globalThis.focusChanged(null);
    assert.ok(all(true));
    assert.equal(cat.level, false);
  `, {}, `Object.defineProperty(process, 'platform', { value: '${os}' });`);
});

test('desktop keeps an ambient clip through work and starts the work clock after Done', t => {
  runDesktopMain(t, { showPet: true }, `
    const { hookStatePath } = await import('./scripts/runtime-paths.mjs');
    const state = () => cat.invoke('init');
    const finish = token => cat.send('one-shot-ended', token);
    const tick = ms => { now += ms; return state(); };
    const work = (extra = {}) => writeJson(hookStatePath, {
      state: 'coding', event: 'PreToolUse', eventId: 'edit:' + now, turnId: 'turn', updatedAt: now, ...extra
    });
    assert.equal(state().action.id, 'idle');
    const ambient = tick(11_000);
    assert.ok(ambient.playbackToken);
    assert.notEqual(ambient.action.id, 'idle');
    tick(1000);
    work({ recoveryUntil: now + 2000 });
    assert.equal(state().playbackToken, ambient.playbackToken);
    tick(1000);
    work();
    assert.equal(state().playbackToken, ambient.playbackToken);
    tick(3000);
    finish(ambient.playbackToken);
    assert.equal(state().action.id, 'coding');

    writeJson(hookStatePath, { state: 'done', event: 'Stop', eventId: 'finished',
      updatedAt: now, until: now + 6000 });
    const done = state();
    assert.equal(done.action.id, 'done');
    tick(500);
    work();
    assert.equal(state().playbackToken, done.playbackToken);
    assert.equal(tick(4500).playbackToken, done.playbackToken);
    finish(done.playbackToken);
    assert.equal(state().action.id, 'holo_desk');
    assert.equal(tick(4999).action.id, 'holo_desk');
    assert.match(tick(1).action.id, /^(?:coding|coding_laptop)$/);
  `, {}, `
    let now = new Date(2026, 11, 8, 15).getTime();
    Date.now = () => now;
  `);
});

test('feather gets cursor positions with native Wayland input in one-window and three-window modes', t => {
  runDesktopMain(t, { showQuotaRing: false, showContextRing: false }, `
    writeJson(desktopToyPath, { id: 'feather-smoke', kind: 'feather', requestedAt: Date.now() });
    await eventually(() => cat.messages.has('pet:cursor'));
    const verify = async point => {
      cat.messages.delete('pet:cursor');
      screen.point = point;
      const reads = screen.reads;
      await eventually(() => cat.messages.has('pet:cursor'));
      assert.ok(screen.reads > reads);
      assert.deepEqual(cat.messages.get('pet:cursor'), {
        x: (point.x - cat.bounds.x) / cat.scale, y: (point.y - cat.bounds.y) / cat.scale
      });
    };
    assert.equal(quota.visible || context.visible, false);
    await verify({ x: 744, y: 700 });
    assert.ok(setUnifiedConfig({ showQuotaRing: true, showContextRing: true }));
    await eventually(() => quota.visible && context.visible);
    await verify({ x: 640, y: 550 });
  `);
});

test('hidden overlays slow feather polling, apply external config and send fresh state on every restore', t => {
  runDesktopMain(t, { showQuotaRing: false, showContextRing: false }, `
    writeJson(desktopToyPath, { id: 'feather-hidden', kind: 'feather', requestedAt: Date.now() });
    await eventually(() => cat.messages.has('pet:cursor'));
    assert.equal(interval, 15);
    const action = cat.messages.get('pet:update').action.id;
    globalShortcut.toggle();
    assert.equal(cat.visible, false);
    assert.equal(interval, 250);
    const reads = screen.reads;
    await delay(35);
    assert.equal(screen.reads, reads);
    cat.messages.delete('pet:update');
    globalShortcut.toggle();
    assert.equal(cat.messages.get('pet:update').action.id, action);
    assert.equal(cat.messages.get('pet:update').overlayRestored, true);

    globalShortcut.toggle();
    const config = readJson(unifiedConfigPath);
    writeJson(unifiedConfigPath, { ...config, scale: 0.8 });
    await eventually(() => cat.scale === 0.8);
    assert.equal(cat.visible, false);
    assert.equal(interval, 250);
  `, {}, `
    let interval;
    const schedule = globalThis.setInterval;
    globalThis.setInterval = (callback, ms, ...args) => {
      if (callback.name === 'pollInput') interval = ms;
      return schedule(callback, ms, ...args);
    };
  `);
});

test('desktop quota overlay receives weekly readings and follows external segment settings', t => {
  runDesktopMain(t, { showQuotaRing: true }, `
    const initial = quota.invoke('init');
    assert.equal(initial.weeklyQuotaSegmentMode, 'schedule');
    assert.deepEqual(initial.weeklyQuotaDays, [1, 2, 3, 4, 5, 6, 0]);
    assert.equal(initial.quotaSelection, 'gemini:5h');
    assert.equal(initial.quotaResetTime, resetTime);
    assert.equal(initial.weeklyQuotaSegments, 7);
    assert.deepEqual(initial.quotaRows.map(row => [row.id, row.fraction, row.resetTime]), [
      ['gemini:weekly', 0.832, resetTime],
      ['gemini:5h', 0.37, resetTime]
    ]);
    assert.ok(setUnifiedConfig({ weeklyQuotaSegments: 14, weeklyQuotaSegmentMode: 'custom', quotaSelection: 'gemini:weekly' }));
    await eventually(() => quota.messages.get('pet:update')?.weeklyQuotaSegments === 14);
    assert.equal(quota.messages.get('pet:update').weeklyQuotaSegmentMode, 'custom');
    assert.equal(quota.messages.get('pet:update').quotaSelection, 'gemini:weekly');
    assert.ok(setUnifiedConfig({ weeklyQuotaDays: [3, 1, 3], weeklyQuotaSegmentMode: 'schedule' }));
    await eventually(() => quota.messages.get('pet:update')?.weeklyQuotaSegmentMode === 'schedule');
    assert.deepEqual(quota.messages.get('pet:update').weeklyQuotaDays, [1, 3]);
    assert.ok(setUnifiedConfig({ weeklyQuotaSegmentMode: 'off' }));
    await eventually(() => quota.messages.get('pet:update')?.weeklyQuotaSegmentMode === 'off');
  `, {}, `
    const now = Date.now();
    const resetTime = new Date(now + 3 * 86400 * 1000).toISOString();
    const { dirname, join } = await import('node:path');
    writeJson(join(dirname(unifiedConfigPath), 'quota-snapshot.json'), {
      quota: {
        available: true, windows: {
          geminiWeekly: { fraction: 0.832, resetTime },
          gemini5h: { fraction: 0.37, resetTime }
        }
      },
      updatedAt: now, quotaUpdatedAt: now
    });
  `);
});

test('desktop quota SVG masks both arcs and places the guide on the matching radial cut', () => {
  const html = readFileSync(join(root, 'desktop/index.html'), 'utf8');
  const ring = html.slice(html.indexOf('id="quota-ring"'), html.indexOf('id="context-ring"'));
  assert.match(ring, /<mask id="quota-ring-mask" maskUnits="userSpaceOnUse"/);
  assert.match(ring, /<g class="quota-ring-arcs">\s*<circle class="quota-track"[^>]*><\/circle>\s*<circle class="quota-progress"/);
  assert.match(ring, /<line class="quota-ring-guide"[^>]* hidden>/);
  const element = () => ({
    attrs: new Map(),
    querySelector: () => ({}),
    setAttribute(key, value) { this.attrs.set(key, String(value)); },
    removeAttribute(key) { this.attrs.delete(key); },
    toggleAttribute(key, value) { if (value) this.setAttribute(key, ''); else this.removeAttribute(key); }
  });
  const quotaRing = element(), quotaRingArcs = element(), quotaRingCuts = element(), quotaRingGuide = element();
  const source = readFileSync(join(root, 'desktop/renderer.js'), 'utf8');
  const renderRing = source.slice(source.indexOf('function renderQuotaRing('), source.indexOf('function renderContextRing('));
  const now = +new Date(2026, 11, 9, 12);
  const state = {
    language: 'en', quotaSelection: 'gemini:weekly', quotaResetTime: new Date(2026, 11, 14, 20).toISOString(),
    weeklyQuotaSegmentMode: 'schedule', weeklyQuotaDays: [1, 2, 3, 4, 5]
  };
  const render = runInNewContext(`let quotaRingSegments; ${renderRing}; renderQuotaRing`, {
    state, quotaRingArcs, quotaRingCuts, quotaRingGuide, quotaValue: {}, quotaLabel: {},
    quotaRing, quotaProgress: element(), formatPercent, quotaMeterCopy, lowQuotaThreshold,
    label: (key, values) => translate('en', key, values), quotaName: (_lang, name) => name,
    weeklyQuotaMeter: (pool, config) => weeklyQuotaMeter(pool, config, now)
  });
  render(true, 0.75, 'Gemini Weekly');
  assert.equal(quotaRingArcs.attrs.get('mask'), 'url(#quota-ring-mask)');
  assert.match(quotaRingCuts.attrs.get('d'), /^M20 6 L20 1/);
  assert.equal(quotaRingCuts.attrs.get('d').match(/M/g).length, 5);
  assert.equal(quotaRingCuts.attrs.get('stroke-width'), '1.35');
  assert.equal(quotaRingGuide.attrs.has('hidden'), false);
  assert.equal(quotaRingGuide.attrs.get('transform'), 'rotate(216 20 20)');

  state.quotaResetTime = new Date(2026, 11, 9, 19).toISOString();
  render(true, 0.199);
  assert.equal(quotaRing.attrs.has('data-low'), true);
  render(true, 0.2);
  assert.equal(quotaRing.attrs.has('data-low'), false);
  assert.equal(quotaRingGuide.attrs.has('hidden'), true);
  assert.equal(quotaRingArcs.attrs.has('mask'), true);
  state.weeklyQuotaDays = [3];
  render(true, 0.2);
  assert.equal(quotaRingArcs.attrs.has('mask'), false);
  state.weeklyQuotaSegmentMode = 'custom';
  state.weeklyQuotaSegments = 20;
  render(true, 0.2);
  assert.equal(quotaRingCuts.attrs.get('d').match(/M/g).length, 20);
  assert.equal(quotaRingCuts.attrs.get('stroke-width'), '.75');
  assert.equal(quotaRingGuide.attrs.has('hidden'), true);
  state.quotaSelection = 'claude:5h';
  render(true, 0.2);
  assert.equal(quotaRingArcs.attrs.has('mask'), false);
  assert.equal(quotaRingGuide.attrs.has('hidden'), true);
  state.quotaSelection = 'claude:weekly';
  state.weeklyQuotaSegmentMode = 'off';
  render(true, 0.2);
  assert.equal(quotaRingArcs.attrs.has('mask'), false);
  assert.equal(quotaRingGuide.attrs.has('hidden'), true);
});

test('desktop renderer idles on WebM, keeps one rAF through landing and resyncs on restore', async () => {
  const pending = new Map();
  const handlers = new Map();
  const elements = new Map();
  const makeElement = () => ({
    querySelector: makeElement, querySelectorAll: () => [], addEventListener() {},
    setAttribute() {}, toggleAttribute() {}, dataset: {}, classList: { contains: () => false },
    style: { removeProperty() {} }, getBoundingClientRect: () => ({})
  });
  const media = [];
  let transformWrites = 0;
  let nextId = 0;
  const document = {
    hidden: false, documentElement: makeElement(), body: makeElement(),
    getElementById(id) {
      if (!elements.has(id)) elements.set(id, makeElement());
      return elements.get(id);
    },
    addEventListener: (event, handler) => handlers.set(event, handler)
  };
  Object.defineProperty(document.getElementById('frames').style, 'transform', {
    set() { transformWrites++; }
  });
  const source = readFileSync(join(root, 'desktop/renderer.js'), 'utf8').replace(/^import .+;$/gm, '')
    .replace('void init();', `role = 'character';
      ({ render, ensureTick, press: () => {
        press = { id: 1, at: 0, element: character };
      } });`);
  const renderer = runInNewContext(source, {
    hasBubbleRoom,
    window: { addEventListener() {}, pet: { setHitRegions() {}, finishDrag: async () => true } },
    document, clearTimeout, performance: { now: () => 20 }, getComputedStyle: () => ({ borderTopLeftRadius: '0' }),
    requestAnimationFrame: callback => { pending.set(++nextId, callback); return nextId; },
    cancelAnimationFrame: id => pending.delete(id),
    matchMedia: () => ({ matches: false, addEventListener() {} }),
    ResizeObserver: class { observe() {} },
    createVideoSlots: () => ({ hasVideo: true, load() {}, sync: (...args) => media.push(args) }),
    createToyRenderer: () => ({ render() {}, draw: () => 0 }),
    bindRoleDuet: () => ({ update() {}, stop() {} }),
    createLruCache, createQuoteThrottle: () => ({ reset() {}, discardPending() {} }),
    bindRingPopover: () => ({}), createSoundPlayer: () => ({}),
    measureVisibleHitRegions: () => [], characterHitRegions: () => [],
    t: (_language, label) => label
  });
  const idle = { showPet: true, side: 'left', language: 'en', action: { id: 'idle', video: 'idle.webm' } };
  renderer.render(idle);
  assert.equal(pending.size, 0);
  await handlers.get('pointerup')({ pointerId: 1, screenX: 0, screenY: 0 });
  assert.equal(pending.size, 0);
  renderer.press();
  await handlers.get('pointerup')({ pointerId: 1, screenX: 0, screenY: 0 });
  renderer.ensureTick();
  assert.equal(pending.size, 1);
  let now = 20;
  while (pending.size && now < 3000) {
    assert.equal(pending.size, 1);
    const [[id, next]] = pending;
    pending.delete(id);
    next(now += 16);
  }
  assert.equal(pending.size, 0);
  assert.ok(transformWrites > 1);

  document.hidden = true;
  handlers.get('visibilitychange')();
  document.hidden = false;
  renderer.render({ ...idle, toy: 'feather' });
  const [[id, next]] = pending;
  pending.delete(id);
  next(now += 16);
  const writes = transformWrites;
  const [[nextFrameId, nextFrame]] = pending;
  pending.delete(nextFrameId);
  nextFrame(now += 16);
  assert.equal(transformWrites, writes);
  document.hidden = true;
  handlers.get('visibilitychange')();
  assert.equal(pending.size, 0);
  assert.deepEqual(media.at(-1), [false, true]);
  document.hidden = false;
  renderer.render({ ...idle, toy: 'feather', overlayRestored: true });
  assert.deepEqual(media.at(-1), [true, true]);
  assert.equal(pending.size, 1);
});

test('desktop display events separate clamped rings and restore saved positions when the display returns', t => {
  const quotaRingPosition = { x: 1435, y: 500 };
  const contextRingPosition = { x: 1670, y: 505 };
  runDesktopMain(t, { quotaRingPosition, contextRingPosition, edgeInset: 25 }, `
    const center = win => {
      const ring = win.messages.get('pet:ring-layout');
      return { x: win.bounds.x + ring.x * win.scale, y: win.bounds.y + ring.y * win.scale };
    };
    const saved = [readUnifiedConfig().quotaRingPosition, readUnifiedConfig().contextRingPosition];
    assert.deepEqual([center(quota), center(context)], saved);
    const revision = readUnifiedConfig().revision;
    screen.hasSecondary = false;
    screen.emit('display-removed', {}, screen.secondary);
    const [a, b] = [center(quota), center(context)];
    const right = screen.primary.workArea.width;
    assert.ok(a.x < right && b.x < right);
    assert.ok(Math.hypot(a.x - b.x, a.y - b.y) >= 58);
    assert.equal(readUnifiedConfig().revision, revision);
    screen.hasSecondary = true;
    screen.emit('display-added', {}, screen.secondary);
    assert.deepEqual([center(quota), center(context)], saved);
  `);
});

test('drag IPC keeps the gesture latched after an out-and-back move and ignores live cursor on release', t => {
  runDesktopMain(t, { quotaRingPosition: { x: 640, y: 400 }, scale: 0.6 }, `
    const original = readUnifiedConfig();
    const point = { x: 640, y: 400 };
    quota.send('drag-start', point);
    screen.point = { x: 790, y: 480 }; // cursor is already elsewhere when the IPC is handled
    assert.equal(quota.invoke('drag-end', point), false);
    assert.equal(readUnifiedConfig().revision, original.revision);
    quota.send('drag-start', point);
    const ringX = () => quota.bounds.x + quota.messages.get('pet:ring-layout').x * quota.scale;
    quota.send('drag-move', { x: 656, y: 400 });
    assert.equal(ringX(), 656);
    assert.equal(quota.invoke('drag-end', point), true);
    assert.equal(ringX(), 640);
    assert.deepEqual(readUnifiedConfig().quotaRingPosition, point);
    quota.send('drag-start', point);
    assert.equal(quota.invoke('drag-end', { x: 651, y: 407 }), true);
    assert.deepEqual(readUnifiedConfig().quotaRingPosition, { x: 651, y: 407 });
  `);
});

test('Linux X11 drag uses host cursor without coordinate feedback, throttles moves, keeps constant bounds, and locks side mid-drag', t => {
  runDesktopMain(t, { side: 'left', scale: 0.6, characterPosition: { x: 600, y: 300 } }, `
    assert.equal(cat.invoke('init').hostDragCursor, true);
    assert.equal(cat.messages.get('pet:update').side, 'left');

    let setBoundsCalls = 0;
    const seenSizes = new Set();
    const origSetBounds = cat.setBounds.bind(cat);
    cat.setPosition = () => { throw new Error('must not call setPosition on X11 fractional scaling'); };
    cat.setBounds = bounds => {
      setBoundsCalls++;
      seenSizes.add(bounds.width + 'x' + bounds.height);
      const stale = cat.bounds ?? bounds;
      origSetBounds({ x: stale.x, y: stale.y, width: bounds.width + 1, height: bounds.height + 1 });
      queueMicrotask(() => {
        origSetBounds({ x: bounds.x + 1, y: bounds.y, width: bounds.width + 1, height: bounds.height + 1 });
      });
    };

    screen.point = { x: 600, y: 300 };
    cat.send('drag-start', { x: 600, y: 300 });

    for (let i = 1; i <= 20; i++) {
      screen.point = { x: 600 - Math.round(560 * i / 20), y: 300 };
      cat.send('drag-move');
    }
    assert.equal(globalThis.shapePaused, true, 'pauses ShapeNotify auto-restore during active drag');
    assert.ok(setBoundsCalls <= 2, 'coalesces rapid drag-move burst within frame interval');
    assert.deepEqual([...seenSizes], ['384x192'], 'keeps requested DIP size constant without fractional getBounds inflation');
    assert.equal(cat.messages.get('pet:update').side, 'left', 'keeps layout side locked mid-drag to prevent 150px origin oscillation');

    // Fast release while a throttled drag-move is pending immediately flushes the live release cursor.
    screen.point = { x: 40, y: 312 };
    cat.send('drag-move');
    assert.equal(await cat.invoke('drag-end'), true);
    assert.equal(globalThis.shapePaused, false, 'resumes ShapeNotify after drag finishes');
    assert.deepEqual(readUnifiedConfig().characterPosition, { x: 46, y: 312 });
    assert.equal(cat.messages.get('pet:update').side, 'right', 'flips layout side cleanly once on drop near left edge');

    // Drag cancellation mid-drag clears pending throttle timer and unpauses ShapeNotify.
    screen.point = { x: 46, y: 312 };
    cat.send('drag-start', { x: 46, y: 312 });
    screen.point = { x: 220, y: 312 };
    cat.send('drag-move');
    screen.point = { x: 260, y: 312 };
    cat.send('drag-move');
    assert.equal(globalThis.shapePaused, true);
    cat.send('drag-cancel');
    assert.equal(globalThis.shapePaused, false, 'resumes ShapeNotify on drag cancellation');
    const callsAfterCancel = setBoundsCalls;
    await delay(100);
    assert.equal(setBoundsCalls, callsAfterCancel, 'ignores 1-DIP fractional rounding and fires no extra setBounds');

    // Bounded post-drag WM-clamp calibration realigns ring layout & cache once without re-calling setBounds.
    let quotaSetBoundsCalls = 0;
    const origQuotaSetBounds = quota.setBounds.bind(quota);
    quota.setBounds = bounds => {
      quotaSetBoundsCalls++;
      const stale = quota.bounds ?? bounds;
      origQuotaSetBounds({ x: stale.x, y: stale.y, width: bounds.width + 1, height: bounds.height + 1 });
      queueMicrotask(() => {
        // Simulate WM panel strut clamping the window upward by 30 DIPs.
        origQuotaSetBounds({ x: bounds.x, y: bounds.y - 30, width: bounds.width + 1, height: bounds.height + 1 });
      });
    };
    const qStart = { x: 500, y: 500 };
    screen.point = qStart;
    quota.send('drag-start', qStart);
    screen.point = { x: 520, y: 540 };
    quota.send('drag-move');
    assert.equal(await quota.invoke('drag-end'), true);
    const beforeCalibrateRingY = quota.messages.get('pet:ring-layout').y;
    const callsBeforeCalibrate = quotaSetBoundsCalls;
    await eventually(() => quota.messages.get('pet:ring-layout').y === beforeCalibrateRingY + 30 / quota.scale);
    assert.equal(quotaSetBoundsCalls, callsBeforeCalibrate, 'post-drag WM calibration is bounded and does not re-issue setBounds');
  `);

  runDesktopMain(t, { side: 'left', scale: 0.6, characterPosition: { x: 600, y: 300 } }, `
    assert.equal(cat.invoke('init').hostDragCursor, false);
    cat.send('drag-start', { x: 600, y: 300 });
    cat.send('drag-move', { x: 40, y: 300 });
    assert.equal(cat.messages.get('pet:update').side, 'right', 'preserves immediate mid-drag side flip on non-Linux platforms');
    assert.equal(await cat.invoke('drag-end', { x: 40, y: 300 }), true);
  `, {}, `Object.defineProperty(process, 'platform', { value: 'win32' });`);
});

test('X11 ring calibration survives a stationary pet press and drag cancellation without moving windows', t => {
  runDesktopMain(t, { scale: 1, showPet: true, showQuotaRing: true }, `
    await delay(100);
    const counts = new Map();
    for (const overlay of windows.values()) {
      const setBounds = overlay.setBounds.bind(overlay);
      counts.set(overlay.kind, 0);
      overlay.setBounds = bounds => {
        counts.set(overlay.kind, counts.get(overlay.kind) + 1);
        setBounds(bounds);
        if (overlay === quota) queueMicrotask(() => { quota.bounds = { ...bounds, y: bounds.y - 30 }; });
      };
    }
    let boundsReads = 0;
    const getBounds = quota.getBounds.bind(quota);
    const send = quota.webContents.send;
    const layouts = [];
    quota.getBounds = () => { boundsReads++; return getBounds(); };
    quota.webContents.send = (name, value) => {
      if (name === 'pet:ring-layout') layouts.push(value);
      send(name, value);
    };

    for (const cancel of [false, true]) {
      const start = { x: 500, y: 500 };
      screen.point = start;
      quota.send('drag-start', start);
      screen.point = { x: cancel ? 620 : 560, y: 540 };
      quota.send('drag-move');
      assert.equal(await quota.invoke('drag-end'), true);
      const before = quota.messages.get('pet:ring-layout');
      const priorWrites = [...counts];
      const priorReads = boundsReads;
      const priorLayouts = layouts.length;
      quota.send('hit-regions', [{ x: before.x, y: before.y, width: 10, height: 10 }]);
      const point = { x: quota.bounds.x + before.x + 5, y: quota.bounds.y + before.y + 5 };
      screen.point = point;
      cat.send('drag-start', point);
      await delay(120);
      assert.equal(quota.ignored, true, 'hit testing still uses the pre-calibration origin');
      assert.equal(boundsReads, priorReads);
      assert.equal(layouts.length, priorLayouts);

      if (cancel) cat.send('drag-cancel');
      else assert.equal(await cat.invoke('drag-end', point), false);
      await eventually(() => layouts.length > priorLayouts);
      await delay(100);
      assert.deepEqual(layouts.slice(priorLayouts), [{ x: before.x, y: before.y + 30 / quota.scale }]);
      assert.equal(quota.ignored, false, 'hit testing uses the calibrated origin');
      assert.equal(boundsReads, priorReads + 1);
      assert.deepEqual([...counts], priorWrites);
    }
  `, {}, `process.env.XDG_SESSION_TYPE = 'x11'; delete process.env.WAYLAND_DISPLAY;`);
});

test('Windows sends ring layouts on display changes even if ring centers stay fixed', t => {
  runDesktopMain(t, { showQuotaRing: true, showContextRing: true }, `
    for (const overlay of [quota, context]) {
      const previous = overlay.invoke('init').ring;
      assert.ok(previous);
      overlay.messages.delete('pet:ring-layout');
      screen.emit('display-metrics-changed');
      assert.deepEqual(overlay.messages.get('pet:ring-layout'), previous);
    }
  `, {}, `Object.defineProperty(process, 'platform', { value: 'win32' });`);
});

test('X11 ring calibration resumes once after hiding and restoring overlays with the shortcut', t => {
  runDesktopMain(t, { scale: 1, showPet: true, showQuotaRing: true }, `
    await delay(100);
    let boundsWrites = 0;
    let boundsReads = 0;
    for (const overlay of windows.values()) {
      const setBounds = overlay.setBounds.bind(overlay);
      overlay.setBounds = bounds => {
        boundsWrites++;
        setBounds(bounds);
        if (overlay === quota) queueMicrotask(() => { quota.bounds = { ...bounds, y: bounds.y - 30 }; });
      };
    }
    quota.getBounds = () => { boundsReads++; return quota.bounds; };
    const start = { x: 500, y: 500 };
    screen.point = start;
    quota.send('drag-start', start);
    screen.point = { x: 560, y: 540 };
    quota.send('drag-move');
    assert.equal(await quota.invoke('drag-end'), true);
    const before = quota.messages.get('pet:ring-layout');
    const writesAfterDrop = boundsWrites;
    const readsAfterDrop = boundsReads;
    screen.point = { x: quota.bounds.x + before.x + 5, y: quota.bounds.y + before.y + 5 };
    quota.send('hit-regions', [{ x: before.x, y: before.y, width: 10, height: 10 }]);
    assert.equal(quota.ignored, true);

    globalShortcut.toggle();
    assert.equal(quota.visible, false);
    await delay(120);
    assert.equal(boundsReads, readsAfterDrop);
    assert.deepEqual(quota.messages.get('pet:ring-layout'), before);

    globalShortcut.toggle();
    assert.equal(quota.visible, true);
    assert.equal(boundsReads, readsAfterDrop);
    await eventually(() => quota.messages.get('pet:ring-layout').y === before.y + 30);
    await delay(100);
    assert.deepEqual(quota.messages.get('pet:ring-layout'), { x: before.x, y: before.y + 30 });
    assert.equal(quota.ignored, false);
    assert.equal(boundsReads, readsAfterDrop + 1);
    assert.equal(boundsWrites, writesAfterDrop);
  `, {}, `process.env.XDG_SESSION_TYPE = 'x11'; delete process.env.WAYLAND_DISPLAY;`);
});

test('closing an X11 overlay releases its cached native window ID', t => {
  runDesktopMain(t, { showQuotaRing: true }, `
    quota.destroyed = true;
    quota.visible = false;
    quota.emit('closed');
    assert.equal(globalThis.forgottenXid, quota.id);
  `);
});

test('closing an X11 ring during movement cancels the drag and lets the pet start a new drag', t => {
  runDesktopMain(t, { showPet: true, showQuotaRing: true, showContextRing: true }, `
    await delay(100);
    const savedQuota = readUnifiedConfig().quotaRingPosition;
    const start = { x: 500, y: 500 };
    screen.point = start;
    context.send('drag-start', start);
    screen.point = { x: 560, y: 540 };
    context.send('drag-move');
    assert.equal(await context.invoke('drag-end'), true);
    let contextReads = 0;
    context.getBounds = () => { contextReads++; return context.bounds; };

    screen.point = start;
    quota.send('drag-start', start);
    screen.point = { x: 570, y: 550 };
    quota.send('drag-move');
    screen.point = { x: 600, y: 580 };
    quota.send('drag-move');
    assert.equal(globalThis.shapePaused, true);
    quota.destroyed = true;
    quota.visible = false;
    quota.getBounds = quota.setBounds = () => assert.fail('The destroyed ring was laid out');
    quota.emit('closed');
    assert.equal(globalThis.shapePaused, false);
    assert.deepEqual(readUnifiedConfig().quotaRingPosition, savedQuota);
    await eventually(() => contextReads === 1);

    assert.equal(cat.visible, true);
    screen.point = start;
    cat.send('drag-start', start);
    screen.point = { x: 620, y: 560 };
    cat.send('drag-move');
    assert.equal(globalThis.shapePaused, true);
    assert.equal(await cat.invoke('drag-end'), true);
    assert.equal(globalThis.shapePaused, false);
    assert.deepEqual(readUnifiedConfig().quotaRingPosition, savedQuota);
  `);
});

test('desktop reloads a crashed renderer twice and quits cleanly when the only requested window cannot recover', t => {
  runDesktopMain(t, { showPet: false, showQuotaRing: true, showContextRing: false }, `
    assert.equal(quota.visible, true);
    assert.equal(cat.visible || context.visible, false);
    quota.crash();
    await eventually(() => quota.loads === 2 && quota.visible);
    assert.equal(app.quitting, undefined);
    quota.failLoads = true;
    quota.crash();
    await eventually(() => app.quitting);
    assert.equal(quota.loads, 3);
    assert.equal(quota.visible, false);
  `);
});

test('a permanently crashed ring does not shut down another available window', t => {
  runDesktopMain(t, { showPet: false }, `
    quota.failLoads = true;
    quota.crash();
    await eventually(() => quota.loads === 3);
    await delay(25);
    assert.equal(app.quitting, undefined);
    assert.equal(quota.visible, false);
    assert.equal(context.visible, true);
  `);
});

test('both quota commands hard-stop a child that ignores SIGTERM and allow another fetch', {
  skip: process.platform === 'win32'
}, async t => {
  const { runtime } = bridge(t);
  const executable = join(runtime, 'agy-fixture');
  const payload = JSON.stringify(usagePayload({ buckets: [usageBucket('gemini-5h', 0.75)] }));
  for (const fallback of [false, true]) {
    const pidFile = join(runtime, fallback ? 'fallback.pid' : 'usage.pid');
    const rejectUsage = fallback ? `if [ "$1" = usage ]; then echo 'Unknown subcommand: usage' >&2; exit 2; fi` : '';
    writeFileSync(executable, `#!/bin/sh
${rejectUsage}
trap '' TERM
printf '%s\n' "$$" > '${pidFile}'
while :; do /bin/sleep 0.05; done
`, { mode: 0o755 });
    const start = performance.now();
    assert.equal(await fetchAgyQuota({ executable, timeoutMs: 1200 }), emptyQuota);
    const elapsed = performance.now() - start;
    assert.ok(elapsed >= 1400 && elapsed < 3300, 'the force deadline bounds the fetch after the TERM grace');
    const pid = Number(readFileSync(pidFile, 'utf8'));
    const dead = () => {
      try { process.kill(pid, 0); return false; }
      catch (error) { return error.code === 'ESRCH'; }
    };
    for (let i = 0; i < 25 && !dead(); i++) await new Promise(resolve => setTimeout(resolve, 10));
    assert.ok(dead(), 'the TERM-resistant child was reaped');
    writeFileSync(executable, `#!${process.execPath}\nconsole.log(${JSON.stringify(payload)});\n`, { mode: 0o755 });
    assert.equal(quotaPool(await fetchAgyQuota({ executable, timeoutMs: 1500 }), 'gemini:5h').fraction, 0.75);
  }
});

test('two sidecar instances merge an old quota heartbeat with the newest measured quota', t => {
  runSidecarTest(t, `
    const { hookStatePath, quotaSnapshotPath } = await import('./scripts/runtime-paths.mjs');
    const older = routes.get('POST /api/quota/refresh');
    await older({});
    const old = readJson(quotaSnapshotPath);
    assert.equal(old.quota.windows.gemini5h.fraction, 0.22);
    globalThis.advanceClock += 1000;
    globalThis.mockQuota = { available: true, windows: { gemini5h: { fraction: 0.81, resetTime: null } } };
    await import('./sidecars/gemini_chan/main.mjs?other-pane');
    await routes.get('POST /api/quota/refresh')({});
    const fresh = readJson(quotaSnapshotPath);
    assert.equal(fresh.quota.windows.gemini5h.fraction, 0.81);
    assert.ok(fresh.quotaUpdatedAt > old.quotaUpdatedAt);
    globalThis.advanceClock += 5000;
    writeJson(hookStatePath, { state: 'wrench', event: 'PreToolUse', updatedAt: Date.now() });
    heartbeats[0]();
    const merged = readJson(quotaSnapshotPath);
    assert.equal(merged.activeCount, 1);
    assert.ok(merged.updatedAt > fresh.updatedAt);
    assert.equal(merged.quotaUpdatedAt, fresh.quotaUpdatedAt);
    assert.deepEqual(merged.quota, fresh.quota);
  `, {
    controlledClock: true,
    beforeImport: `
      const heartbeats = [];
      const schedule = globalThis.setInterval;
      globalThis.setInterval = (callback, ms, ...args) => {
        if (ms === 5000) heartbeats.push(callback);
        return schedule(callback, ms, ...args);
      };
      globalThis.mockQuota = { available: true, windows: { gemini5h: { fraction: 0.22, resetTime: null } } };
    `
  });
});

test('foreground lease compare and write are serialized against an interleaved pane', t => {
  const { runtime } = bridge(t);
  const path = join(runtime, 'active-conversation.json');
  const now = Date.now();
  assert.ok(reportVisibleConversation({ conversationId: 'initial', activatedAt: 10 }, path, now));
  assert.ok(withFileLock(path, () => {
    const contender = spawnSync(process.execPath, ['--input-type=module', '--eval', `
      import { reportVisibleConversation } from './scripts/runtime-paths.mjs';
      process.exitCode = reportVisibleConversation({ conversationId: 'older-pane', activatedAt: 20 },
        ${JSON.stringify(path)}, ${now}) ? 1 : 0;
    `], { cwd: root, timeout: 3000, encoding: 'utf8' });
    assert.ifError(contender.error);
    assert.equal(contender.status, 0, contender.stderr);
    writeJson(path, { conversationId: 'newer-pane', activatedAt: 30, updatedAt: now });
    return true;
  }));
  assert.equal(reportVisibleConversation({ conversationId: 'older-pane', activatedAt: 20 }, path, now + 1), false);
  assert.equal(readJson(path).conversationId, 'newer-pane');
});

test('desktop log rejects a symlink and an atomic node-path write replaces only the link', {
  skip: process.platform === 'win32'
}, t => {
  runSidecarTest(t, `
    const { lstatSync, readFileSync } = await import('node:fs');
    const { createLogger } = await import('./desktop/logger.mjs');
    assert.equal(readFileSync(sentinel, 'utf8'), 'keep original');
    assert.ok(lstatSync(join(runtime, 'node-path')).isFile());
    assert.equal(readFileSync(join(runtime, 'node-path'), 'utf8').trim(), process.execPath);
    const logPath = join(runtime, 'desktop.log');
    symlinkSync(sentinel, logPath);
    createLogger(logPath)('should not be written');
    assert.ok(lstatSync(logPath).isSymbolicLink());
    assert.equal(readFileSync(sentinel, 'utf8'), 'keep original');
  `, {
    beforeImport: `
      const { symlinkSync, writeFileSync } = await import('node:fs');
      const { join } = await import('node:path');
      const runtime = process.env.GEMINI_CHAN_DATA_DIR;
      const sentinel = join(runtime, 'sentinel');
      writeFileSync(sentinel, 'keep original');
      symlinkSync(sentinel, join(runtime, 'node-path'));
    `
  });
});

test('Windows setup quotes literal paths with spaces, dollars and apostrophes', t => {
  const { runtime } = bridge(t);
  const sibling = join(runtime, "client's $demo", 'desktop');
  const desktop = createDesktopController(sibling, {
    platform: 'win32', pidPath: join(runtime, 'unused.pid'), launcherPath: join(runtime, 'unused-launcher.json'),
    runtimeDir: join(runtime, 'unused-runtime')
  });
  assert.equal(desktop.status().setupCommand,
    "node '" + join(sibling, '..', 'scripts', 'setup-desktop.mjs').replaceAll("'", "''") + "'");
  assert.match(desktop.status().setupCommand, /client''s \$demo/);
});

test('runtime data directory accepts a normalized absolute path and rejects relative overrides', t => {
  const { runtime } = bridge(t);
  assert.equal(resolveRuntimeDirectory('./some/pane', runtime), join(runtime, '.antigravity-gemini-chan'));
  assert.equal(resolveRuntimeDirectory(runtime + '/foo/../data', runtime), join(runtime, 'data'));
});

test('low quota announcements preserve raw pool data and localize the period in each language', () => {
  const pool = { name: 'Gemini · 5h', fraction: 0.17, resetTime: null };
  const { alert } = trackQuotaStep({ ...pool, fraction: 0.24, bucket: 20 }, pool);
  assert.deepEqual(alert, { pool, percent: '17%' });
  assert.deepEqual(Object.keys(languages).map(language => formatQuotaAlert(language, alert)), [
    'Gemini · 5h · 17%', 'Gemini · 5 小时 · 17%', 'Gemini · 5 小時 · 17%', 'Gemini · 5 時間 · 17%'
  ]);
});

test('the resting model can reach both screen edges and the inset scales with it', () => {
  const area = { x: -1400, y: 24, width: 1400, height: 850 };
  for (const scale of [0.6, 0.8, 1, 1.4]) {
    const prefs = { scale, side: 'left', showPet: true, contourEdges: true };
    const left = placeDesktopWindow({ x: -5000, y: 300 }, area, prefs);
    const right = placeDesktopWindow({ x: 5000, y: 300 }, area, prefs);
    const leftInset = placeDesktopWindow({ x: -5000, y: 300 }, area, { ...prefs, edgeInset: 20 });
    const rightInset = placeDesktopWindow({ x: 5000, y: 300 }, area, { ...prefs, edgeInset: 20 });
    assert.ok(Math.abs(left.x + (5 + 114) * scale - area.x) <= 1);
    assert.ok(Math.abs(right.x + (255 + 270) * scale - (area.x + area.width)) <= 1);
    assert.equal(leftInset.x - left.x, 20 * scale);
    assert.equal(right.x - rightInset.x, 20 * scale);
    assert.equal(ringRadius, 26);
  }
});

test('the overlay menus hide just their own elements and close all from any window', t => {
  runDesktopMain(t, { quotaRingDisplay: 'click', language: 'zh' }, `
    const clickMenu = (view, action) => {
      view.send('menu');
      const item = action(Menu.shown);
      assert.ok(item);
      item.click();
    };
    assert.ok(cat.visible && context.visible);
    assert.equal(quota.visible, false);
    clickMenu(cat, items => {
      assert.equal(items[0].label, '隐藏猫娘');
      return items[0];
    });
    assert.equal(cat.visible, false);
    assert.ok(quota.visible && context.visible);
    assert.equal(readUnifiedConfig().quotaRingDisplay, 'click');

    clickMenu(quota, items => {
      assert.equal(items[0].label, '隐藏用量圆盘');
      return items[0];
    });
    assert.equal(quota.visible, false);
    assert.equal(context.visible, true);
    assert.equal(app.quitting, undefined);
    clickMenu(context, items => {
      assert.equal(items[0].label, '隐藏上下文圆盘');
      assert.equal(items.at(-1).label, '关闭全部桌面浮窗');
      return items.at(-1);
    });
    assert.equal(app.quitting, true);
  `);
});

test('one independent ring report closes when its sibling opens a report', t => {
  runDesktopMain(t, { showPet: false }, `
    await eventually(() => quota.visible && context.visible);
    let quotaOpen = true;
    let contextOpen = false;
    for (const [ring, close] of [[quota, () => { quotaOpen = false; }], [context, () => { contextOpen = false; }]]) {
      const send = ring.webContents.send;
      ring.webContents.send = (name, value) => {
        if (name === 'pet:dismiss-report') close();
        send(name, value);
      };
    }
    quota.send('report-open');
    assert.equal(quotaOpen, true);
    contextOpen = true;
    context.send('report-open');
    assert.equal(quotaOpen, false);
    assert.equal(contextOpen, true);
    quotaOpen = true;
    quota.send('report-open');
    assert.equal(quotaOpen, true);
    assert.equal(contextOpen, false);
  `);
});

test('failed initial window loads share the two reloads and leave healthy overlays running', t => {
  runDesktopMain(t, { showPet: false, showQuotaRing: false }, `
    await eventually(() => quota.loads === 3 && context.loads === 2);
    assert.equal(quota.visible, false);
    assert.equal(context.visible, true);
    assert.equal(app.quitting, undefined);
    assert.ok(readJson(desktopPidPath).heartbeatAt);
    context.crash();
    await eventually(() => context.loads === 3 && context.visible);
    context.crash();
    await eventually(() => app.quitting);
    assert.equal(context.loads, 3);
  `, { quota: 3, context: 1 });
});

test('LRU reads refresh recency and evictions release replaced, deleted and cleared values', () => {
  const evicted = [];
  const cache = createLruCache(2, (value, key) => evicted.push([key, value]));
  cache.set('a', 1);
  cache.set('b', 2);
  assert.equal(cache.get('a'), 1);
  cache.set('c', 3);
  assert.equal(cache.get('b'), undefined);
  cache.set('a', 4);
  cache.set('a', 4);
  assert.equal(cache.delete('c'), true);
  cache.clear();
  assert.equal(cache.size, 0);
  assert.deepEqual(evicted, [['b', 2], ['a', 1], ['c', 3], ['a', 4]]);
});

test('sidecar image cache retries failures and revokes evicted URLs; video cache holds eight blobs', t => {
  runSidecarTest(t, `
    const { Script } = await import('node:vm');
    const response = routes.get('GET /app.js')();
    const bundle = await response.text();
    const revocations = [];
    const requests = [];
    let release;
    const pending = new Promise(resolve => { release = resolve; });
    let failImage;
    const staleFailure = new Promise(resolve => { failImage = resolve; });
    const context = {
      window: { sidecar: {}, fetch: async path => {
        requests.push(path);
        if (path.endsWith('pending.png')) await pending;
        const attempt = requests.filter(request => request === path).length;
        if (path.endsWith('retry.png') && attempt === 1) return new Response(null, { status: 503 });
        if (path.endsWith('stale.png') && attempt === 1) {
          await staleFailure;
          throw new Error('Image request failed');
        }
        return new Response(path);
      } },
      document: {
        querySelector() {},
        getElementById: () => ({ children: [], querySelector: () => ({ cloneNode() {}, querySelectorAll: () => [] }), addEventListener() {} }),
        addEventListener() {}
      },
      setTimeout, clearTimeout, performance,
      location: { search: '' }, URLSearchParams, AbortController,
      matchMedia: () => ({}), URL: {
        createObjectURL: blob => 'mock:' + blob.size,
        revokeObjectURL: url => revocations.push(url)
      }
    };
    const app = new Script(bundle.replace('void start();', 'globalThis.app = { spriteUrl, videoBlob, imageCache };'));
    app.runInNewContext(context);
    const { spriteUrl, videoBlob, imageCache } = context.app;
    const evicted = spriteUrl('/packs/skins/night/pending.png');
    for (let i = 0; i < 12; i++) await spriteUrl('img_' + i + '.png');
    assert.equal(imageCache.size, 12);
    assert.deepEqual(revocations, []);
    release();
    const url = await evicted;
    assert.deepEqual(revocations, [url]);
    assert.ok(requests.includes('/assets/states/img_0.png'));
    imageCache.clear();
    await Promise.resolve();
    assert.equal(revocations.length, 13);
    assert.equal(await spriteUrl('retry.png'), null);
    assert.equal(imageCache.get('/assets/states/retry.png'), undefined);
    assert.match(await spriteUrl('retry.png'), /^mock:/);
    const stale = spriteUrl('stale.png');
    imageCache.clear();
    const fresh = spriteUrl('stale.png');
    failImage();
    assert.equal(await stale, null);
    assert.equal(spriteUrl('stale.png'), fresh);
    assert.match(await fresh, /^mock:/);
    for (let i = 0; i < 9; i++) await videoBlob('/assets/videos/' + i + '.webm');
    await videoBlob('/assets/videos/0.webm');
    await videoBlob('/assets/videos/8.webm');
    assert.equal(requests.filter(path => path.endsWith('/0.webm')).length, 2);
    assert.equal(requests.filter(path => path.endsWith('/8.webm')).length, 1);
  `);
});

test('sidecar starts with a broken skin present and serves only exact validated media routes', t => {
  runSidecarTest(t, `
    const { renameSync, symlinkSync, unlinkSync } = await import('node:fs');
    const apiActions = async () => routes.get('GET /api/actions')().json();
    const state = routes.get('GET /api/state');
    const initial = await apiActions();
    assert.equal(initial.activeSkinId, 'default');
    assert.equal(initial.actions.length, 37);
    assert.deepEqual(initial.availableSkins.map(({ id }) => id), ['default', 'pajamas', 'night']);
    assert.equal(setUnifiedConfig({ skin: 'night' }), true);
    const route = '/packs/skins/night/moon.png';
    const idle = (await apiActions()).actions.find(action => action.id === 'idle');
    assert.deepEqual(idle.frames, [route]);
    assert.equal(idle.video, undefined);
    assert.equal(state().activeSkinId, 'night');
    const { quotes, ...idleAsset } = idle;
    assert.deepEqual(state().action, idleAsset);
    assert.deepEqual(state().availableSkins, initial.availableSkins);
    assert.deepEqual(state().action.frames, [route]);
    assert.equal(await routes.get('GET ' + route)().text(), 'moon');
    for (const path of ['/packs/skins/night/pack.json', '/packs/skins/night/Extra.PNG', '/packs/skins/night/draft.png',
      '/packs/skins/broken/moon.png', '/packs/skins/night/../night/moon.png']) {
      assert.equal(routes.has('GET ' + path), false, path);
    }
    assert.equal(routes.has('POST ' + route), false);
    const media = join(skinPacksDir, 'night', 'moon.png');
    renameSync(media, join(skinPacksDir, 'night', 'moved.png'));
    assert.equal(routes.get('GET ' + route)().status, 404);
    try {
      symlinkSync(join(skinPacksDir, 'broken', 'moon.png'), media, 'file');
      assert.equal(routes.get('GET ' + route)().status, 404);
      unlinkSync(media);
    } catch (error) {
      if (process.platform !== 'win32' || !['EPERM', 'EACCES'].includes(error.code)) throw error;
    }
    assert.equal(setUnifiedConfig({ skin: 'later' }), true);
    assert.equal(state().activeSkinId, 'default');
    assert.equal(state().action.video, '/assets/videos/idle.webm');
  `, { beforeImport: `
    const { mkdirSync, writeFileSync } = await import('node:fs');
    const { join } = await import('node:path');
    const { setUnifiedConfig, skinPacksDir } = await import('./scripts/runtime-paths.mjs');
    const night = join(skinPacksDir, 'night');
    const broken = join(skinPacksDir, 'broken');
    for (const dir of [night, broken]) mkdirSync(dir, { recursive: true });
    writeFileSync(join(broken, 'pack.json'), '{');
    writeFileSync(join(broken, 'moon.png'), 'broken');
    writeFileSync(join(night, 'pack.json'), JSON.stringify({ actions: { idle: { frames: ['moon.png'] } } }));
    writeFileSync(join(night, 'moon.png'), 'moon');
    writeFileSync(join(night, 'Extra.PNG'), 'extra');
    writeFileSync(join(night, 'draft.png'), 'draft');
    setUnifiedConfig({ skin: 'broken' });
  ` });
});

test('desktop serves only allowlisted skin media via the registered protocol and revalidates each read', t => {
  runDesktopMain(t, { skin: 'broken', autoMode: false, pinned: 'idle' }, `
    const { fileURLToPath } = await import('node:url');
    const { basename, join } = await import('node:path');
    const { renameSync, truncateSync, writeFileSync } = await import('node:fs');
    const { skinPacksDir } = await import('./scripts/runtime-paths.mjs');
    assert.deepEqual(protocol.schemes, [{ scheme: 'gemini-skin', privileges: { standard: true, stream: true } }]);
    assert.equal(protocol.handlers.has('gemini-skin'), false, 'default session');
    assert.equal(quota.webContents.session.protocol.handlers.has('gemini-skin'), false, 'quota session');
    assert.equal(context.webContents.session.protocol.handlers.has('gemini-skin'), false, 'context session');
    assert.ok(cat.protocolsOnFirstLoad.has('gemini-skin'));
    const handler = cat.webContents.session.protocol.handlers.get('gemini-skin');
    assert.equal(typeof handler, 'function');
    const get = (url, method = 'GET') => handler({ url, method });
    assert.equal(cat.invoke('init').activeSkinId, 'default');
    assert.equal(cat.invoke('init').actions.length, 37);
    assert.ok(setUnifiedConfig({ skin: 'night' }));
    await eventually(() => cat.messages.get('pet:update')?.activeSkinId === 'night');
    const snapshot = cat.messages.get('pet:update');
    assert.equal(snapshot.action.id, 'idle');
    assert.equal(snapshot.action.video, undefined);
    const url = 'gemini-skin://gemini/night/moon.png';
    assert.equal(snapshot.action.frames[0], url);
    const image = get(url);
    assert.equal(image.headers.get('Content-Type'), 'image/png');
    assert.equal(await image.text(), 'moon');
    const video = get('gemini-skin://gemini/night/clip.webm');
    assert.equal(video.headers.get('Content-Type'), 'video/webm');
    assert.equal(await video.text(), 'clip');
    for (const invalid of ['gemini-skin://gemini/night/draft.png', 'gemini-skin://gemini/night/../broken/moon.png',
      'gemini-skin://gemini/night/%2e%2e/broken/moon.png', url + '?x=1', 'file:///moon.png']) {
      assert.equal(get(invalid).status, 404, invalid);
    }
    assert.equal(get(url, 'POST').status, 404);
    const path = join(skinPacksDir, 'night', 'moon.png');
    truncateSync(path, 32 * 1024 * 1024 + 1);
    assert.equal(get(url).status, 404);
    renameSync(path, path + '.old');
    writeFileSync(path, 'different file at the same path');
    assert.equal(get(url).status, 404);
    assert.equal(basename(fileURLToPath(snapshot.fallbackFrame)), 'idle_01.png');
    assert.deepEqual(snapshot.availableSkins.map(({ id }) => id), ['default', 'pajamas', 'night']);
  `, {}, `
    const { mkdirSync, writeFileSync } = await import('node:fs');
    const { join } = await import('node:path');
    const { skinPacksDir } = await import('./scripts/runtime-paths.mjs');
    const night = join(skinPacksDir, 'night');
    const broken = join(skinPacksDir, 'broken');
    for (const dir of [night, broken]) mkdirSync(dir, { recursive: true });
    writeFileSync(join(broken, 'pack.json'), '{');
    writeFileSync(join(night, 'pack.json'), JSON.stringify({
      actions: { idle: { frames: ['moon.png'] }, sleeping: { video: 'clip.webm' } }
    }));
    writeFileSync(join(night, 'moon.png'), 'moon');
    writeFileSync(join(night, 'clip.webm'), 'clip');
    writeFileSync(join(night, 'draft.png'), 'draft');
  `);
});

test('only the bound pool triggers low-quota warnings while both surfaces stay idle', t => {
  const { runtime } = bridge(t);
  const quotaFile = join(runtime, 'quota-snapshot.json');
  const now = Date.now();
  const quota = { available: true, windows: { gemini5h: { fraction: 0.9 }, claude5h: { fraction: 0.08 } } };
  writeJson(quotaFile, { quota, updatedAt: now, quotaUpdatedAt: now });
  const desktop = createAntigravityAdapter(loadCharacter({ ...characterPack, customQuotesPath: undefined }), {
    stateFile: join(runtime, 'state.json'), quotaFile, clock: () => now
  });
  for (const [pool, low] of [['gemini:5h', false], ['claude:5h', true], ['claude:weekly', false]]) {
    const snapshot = desktop.snapshot(false, pool, false);
    assert.equal(snapshot.state, 'idle');
    assert.equal(snapshot.quotaLow, low);
  }
  assert.deepEqual(boundQuotaTier(quota, 'claude:weekly'), { tier: 'normal', low: false, fraction: null });

  for (const [fraction, tier, low] of [[0, 'empty', true], [0.099, 'critical', true], [0.1, 'low', true],
    [0.199, 'low', true], [0.2, 'half', false], [0.5, 'half', false], [0.501, 'normal', false]]) {
    assert.deepEqual(boundQuotaTier({ available: true, windows: { gemini5h: { fraction } } }, 'gemini:5h'),
      { tier, low, fraction, poolLabel: 'Gemini · 5h' });
  }

  runSidecarTest(t, `
    const state = routes.get('GET /api/state');
    assert.equal(state().state, 'idle');
    setQuotaSelection('claude:5h');
    const low = state();
    assert.equal(low.state, 'idle');
    assert.equal(low.notice.action, 'low_quota');
    setQuotaSelection('claude:weekly');
    assert.equal(state().state, 'idle');
    const preview = routes.get('POST /api/action')({ action: 'low_quota' });
    assert.equal(preview.state, 'low_quota');
    assert.ok(preview.oneShotToken);
    assert.equal(routes.get('POST /api/action/finished')({ token: preview.oneShotToken }).state, 'idle');
  `, { beforeImport: `
    const { quotaSnapshotPath } = await import('./scripts/runtime-paths.mjs');
    Date.now = () => new Date(2026, 11, 8, 15).getTime();
    writeJson(quotaSnapshotPath, { quota: ${JSON.stringify(quota)}, updatedAt: Date.now(), quotaUpdatedAt: Date.now() });
  ` });
});

const pajamasFixture = `
  const { mkdirSync, writeFileSync } = await import('node:fs');
  const { join } = await import('node:path');
  const { skinPacksDir } = await import('./scripts/runtime-paths.mjs');
  const pajamas = join(skinPacksDir, 'pajamas');
  mkdirSync(pajamas, { recursive: true });
  writeFileSync(join(pajamas, 'pack.json'), JSON.stringify({
    name: 'Star Pajamas', autoTrigger: { routineSlots: ['late_night'] },
    actions: { idle: { video: 'idle.webm' }, sleeping: { video: 'sleeping.webm' } }
  }));
  for (const file of ['idle.webm', 'sleeping.webm']) writeFileSync(join(pajamas, file), 'fixture');
  let now = new Date(2026, 11, 8, 21, 59, 59).getTime();
  Date.now = () => now;
`;

test('sidecar holds the prior outfit through a headpat across 22:00 and applies settings immediately afterward', t => {
  runSidecarTest(t, `
    const state = routes.get('GET /api/state');
    const finish = routes.get('POST /api/action/finished');
    const change = value => routes.get('POST /api/presentation')({ key: 'skin', value });
    assert.equal(state().activeSkinId, 'default');
    const pet = routes.get('POST /api/action')({ action: 'pet' });
    assert.match(pet.state, /^(?:petting|pet_nuzzle)$/);
    now += 1000;
    assert.equal(state().activeSkinId, 'default');
    assert.equal(state().oneShotToken, pet.oneShotToken);
    assert.equal((await routes.get('GET /api/actions')().json()).activeSkinId, 'default');
    const dressed = finish({ token: pet.oneShotToken });
    assert.equal(dressed.activeSkinId, 'pajamas');
    assert.equal(dressed.action.video, '/packs/skins/pajamas/idle.webm');
    assert.ok(routes.has('GET /packs/skins/pajamas/idle.webm'));
    assert.equal(change('default').activeSkinId, 'default');
    assert.equal(change('auto').activeSkinId, 'pajamas');
    assert.equal(readJson(join(skinPacksDir, '..', '..', 'unified-config.json')).skin, 'auto');
  `, { beforeImport: pajamasFixture });
});

test('desktop waits out a completion clip across 22:00 and saves outfit choices from the menu', t => {
  runDesktopMain(t, { skin: 'auto' }, `
    assert.equal(cat.invoke('init').activeSkinId, 'default');
    const { hookStatePath } = await import('./scripts/runtime-paths.mjs');
    writeJson(hookStatePath, { state: 'done', event: 'Stop', eventId: 'outfit-clip',
      updatedAt: now, until: now + 6000 });
    const running = cat.invoke('init');
    assert.equal(running.action.id, 'done');
    assert.ok(running.playbackToken);
    now += 1000;
    assert.equal(cat.invoke('init').activeSkinId, 'default');
    assert.equal(cat.invoke('init').playbackToken, running.playbackToken);
    cat.send('one-shot-ended', running.playbackToken);
    const dressed = cat.invoke('init');
    assert.equal(dressed.activeSkinId, 'pajamas');
    assert.equal(dressed.action.video, 'gemini-skin://gemini/pajamas/idle.webm');
    cat.send('menu');
    const menu = Menu.shown.find(({ label }) => label === 'Outfit').submenu;
    assert.deepEqual(menu.map(({ label, checked }) => [label, checked]), [
      ['Auto · Follow Routine', true], ['Default', false], ['Star Pajamas', false]
    ]);
    menu[1].click();
    assert.equal(readUnifiedConfig().skin, 'default');
    assert.equal(cat.invoke('init').activeSkinId, 'default');
    menu[2].click();
    assert.equal(readUnifiedConfig().skin, 'pajamas');
    assert.equal(cat.invoke('init').activeSkinId, 'pajamas');
  `, {}, pajamasFixture);
});

test('hook-bridge records session appDataDir so desktop CTX resolves isolated transcripts without GUI cross-talk', t => {
  const { runtime } = bridge(t);
  const stateFile = join(runtime, 'state.json');
  const isolatedHost = join(runtime, 't3/providers/antigravity/abc/antigravity-acp');
  const guiHost = join(runtime, 'gui-antigravity');
  const convId = 'acp-session-42';
  const logsDir = join(isolatedHost, 'brain', convId, '.system_generated', 'logs');
  mkdirSync(logsDir, { recursive: true });
  mkdirSync(join(guiHost, 'brain'), { recursive: true });
  const transcriptPath = join(logsDir, 'transcript_full.jsonl');
  writeFileSync(transcriptPath, [
    JSON.stringify({ step_index: 0, type: 'USER_INPUT', content: 'Hello' }),
    JSON.stringify({ step_index: 1, type: 'PLANNER_RESPONSE', model: 'gemini-4-neon-high', input_tokens: 42000, cache_read_tokens: 38000, output_tokens: 1200 })
  ].join('\n') + '\n');

  assert.equal(resolveHookAppDataDir({ transcriptPath }), isolatedHost);
  assert.equal(resolveHookAppDataDir({ conversationId: convId }, { ANTIGRAVITY_APP_DATA_DIR: isolatedHost, ANTIGRAVITY_CONVERSATION_ID: 'other' }), null);
  assert.equal(resolveHookAppDataDir({ transcriptPath: 'relative/brain/a/transcript.jsonl' }, {}), null);

  const hookRun = spawnSync(process.execPath, [join(root, 'scripts/hook-bridge.mjs')], {
    input: JSON.stringify({ hookEventName: 'PreToolUse', conversationId: convId, transcriptPath, toolCall: { name: 'run_command' } }),
    env: { ...process.env, GEMINI_CHAN_DATA_DIR: runtime, GEMINI_CHAN_DISABLE_AUTOSTART: '1', ANTIGRAVITY_APP_DATA_DIR: '' },
    encoding: 'utf8', timeout: 5000
  });
  assert.equal(hookRun.status, 0);
  const stored = readJson(stateFile);
  assert.equal(stored.sessions[convId].appDataDir, isolatedHost);

  const now = Date.now(), activeFile = join(runtime, 'active-conversation.json'), contextFile = join(runtime, 'context-snapshot.json');
  writeJson(activeFile, { conversationId: 'old-gui', appDataDir: guiHost, activatedAt: now - 30_000, updatedAt: now - 30_000 });
  writeJson(contextFile, {
    context: { conversationId: convId, available: false, isEmpty: true, usedTokens: 0, etag: 'stale' },
    appDataDir: guiHost, activity: stored.sessions[convId].eventId, updatedAt: now
  });

  const adapter = createAntigravityAdapter(loadCharacter({ ...characterPack, skin: 'default' }), {
    stateFile, quotaFile: join(runtime, 'quota-snapshot.json'), refreshFile: join(runtime, 'quota-refresh.json'),
    activeConversationFile: activeFile, contextFile, clock: () => now
  });
  const snap = adapter.snapshot(false, 'gemini:5h', true);
  assert.equal(snap.conversationId, convId);
  assert.equal(snap.context.usedTokens, 81200);
});

test('desktop quota fallback yields to active sidecar, follows isolated usage-home tokens, retries failures, and wires desktop main', async t => {
  const { runtime } = bridge(t);
  const home = join(runtime, 'home');
  const providerDir = join(home, '.t3/userdata/providers/antigravity/prov-live');
  const acpAppData = join(providerDir, 'antigravity-acp'), usageHome = join(providerDir, 'usage-home');
  mkdirSync(acpAppData, { recursive: true });
  mkdirSync(join(usageHome, '.gemini/antigravity-cli'), { recursive: true });
  writeFileSync(join(usageHome, '.gemini/antigravity-cli/antigravity-oauth-token'), 'oauth-token', { mode: 0o600 });

  const fakeAgy = join(runtime, 'agy');
  const payload = JSON.stringify(usagePayload({
    buckets: [usageBucket('gemini-weekly', 0.71, late), usageBucket('gemini-5h', 0.91, late)]
  }));
  writeFileSync(fakeAgy, `#!/bin/sh
if [ "$HOME" = '${usageHome}' ] && [ -n "$SSH_TTY" ] && [ -z "$DBUS_SESSION_BUS_ADDRESS" ] && [ "$XDG_CONFIG_HOME" = '${usageHome}/.config' ] && [ "$1" = "usage" ]; then
  printf '%s\\n' '${payload}'; exit 0
fi
echo 'Please sign in' >&2; exit 1
`, { mode: 0o755 });

  assert.equal(resolveAgyExecutable({ env: { GEMINI_CHAN_AGY_BIN: fakeAgy, PATH: '' }, home: runtime, platform: 'linux' }), fakeAgy);
  assert.equal(resolveAgyExecutable({ env: { GEMINI_CHAN_AGY_BIN: 'rel/agy', PATH: '' }, home: runtime, platform: 'linux' }), undefined);

  const hostEnv = { HOME: home, PATH: '', DBUS_SESSION_BUS_ADDRESS: 'unix:path=/run/user/1000/bus' };
  assert.deepEqual(await fetchAgyQuota({ executable: fakeAgy, home, platform: 'linux', env: hostEnv }), emptyQuota);
  const isolatedQuota = await fetchAgyQuota({ executable: fakeAgy, home, usageHome, platform: 'linux', env: hostEnv });
  assert.equal(isolatedQuota.windows.geminiWeekly.fraction, 0.71);

  const stateFile = join(runtime, 'state.json'), activeFile = join(runtime, 'active-conversation.json');
  const quotaFile = join(runtime, 'quota-snapshot.json');
  let now = 1_700_000_000_000;
  const seenHomes = [];
  const poller = createDesktopQuotaPoller({
    quotaFile, stateFile, activeConversationFile: activeFile, home, env: hostEnv, clock: () => now,
    fetchQuota: ({ signal, usageHome: candidate }) => {
      seenHomes.push(candidate ?? null);
      return fetchAgyQuota({ executable: fakeAgy, signal, home, usageHome: candidate, platform: 'linux', env: hostEnv });
    }
  });

  // Yields completely while an IDE sidecar heartbeat is fresh
  writeJson(quotaFile, { quota: emptyQuota, quotaUpdatedAt: 0, updatedAt: now - 5_000 });
  assert.equal(hasActiveSidecarQuota(readJson(quotaFile), now), true);
  assert.equal(await poller.refresh({ force: true }), false);
  assert.equal(seenHomes.length, 0);

  // Active T3 session queries its sibling usage-home directly on try #1
  now += 25_000;
  writeJson(stateFile, { latestConversationId: 'c1', sessions: { c1: { conversationId: 'c1', appDataDir: acpAppData, updatedAt: now } } });
  assert.equal(preferredActiveUsageHome({ stateFile, activeConversationFile: activeFile, now }), usageHome);
  assert.equal(await poller.refresh({ force: false }), true);
  assert.deepEqual(seenHomes, [usageHome]);
  assert.equal(readJson(quotaFile).source, 'desktop');

  // Native agy session tries default HOME first, then falls back to usage-home when signed out
  seenHomes.length = 0;
  now += 5_000;
  writeJson(stateFile, { latestConversationId: 'c2', sessions: { c2: { conversationId: 'c2', appDataDir: join(home, '.gemini/antigravity'), updatedAt: now } } });
  assert.equal(preferredActiveUsageHome({ stateFile, activeConversationFile: activeFile, now }), null);
  assert.equal(await poller.refresh({ force: true }), true);
  assert.deepEqual(seenHomes, [null, usageHome]);
  poller.stop();

  // Aborts cleanly on stop and retries transient failures
  let aborted = false, attempts = 0;
  const abortPoller = createDesktopQuotaPoller({
    quotaFile: join(runtime, 'abort.json'), stateFile, clock: () => now,
    fetchQuota: ({ signal }) => new Promise(r => signal.addEventListener('abort', () => { aborted = true; r(emptyQuota); }, { once: true }))
  });
  const pending = abortPoller.refresh({ force: true });
  abortPoller.stop();
  assert.equal(await pending, false);
  assert.equal(aborted, true);

  const retryFile = join(runtime, 'retry.json');
  const retryPoller = createDesktopQuotaPoller({
    quotaFile: retryFile, stateFile, home: join(runtime, 'empty'), env: {}, clock: () => now, retryIntervalMs: 20,
    fetchQuota: async () => (++attempts >= 2 ? isolatedQuota : emptyQuota)
  });
  retryPoller.start();
  for (let i = 0; i < 40 && !readJson(retryFile)?.quota?.available; i++) await new Promise(r => setTimeout(r, 10));
  retryPoller.stop();
  assert.equal(readJson(retryFile)?.quota?.available, true);

  runDesktopMain(t, { showPet: false, showQuotaRing: true, showContextRing: false }, `
    const { quotaSnapshotPath } = await import('./scripts/runtime-paths.mjs');
    await eventually(() => readJson(quotaSnapshotPath)?.quota?.windows?.gemini5h?.fraction === 0.64);
    globalThis.mockQuota = { available: true, windows: { gemini5h: { fraction: 0.72, resetTime: null } } };
    quota.send('report-quota');
    await eventually(() => readJson(quotaSnapshotPath)?.quota?.windows?.gemini5h?.fraction === 0.72);
  `, {}, `globalThis.mockQuota = { available: true, windows: { gemini5h: { fraction: 0.64, resetTime: null } } };`);
});

test('the sidecar follows a scoped Claude task and switches from its shared settings', t => {
  runSidecarTest(t, `
    const { hookStatePath } = await import('./scripts/runtime-paths.mjs');
    const state = routes.get('GET /api/state');
    const save = routes.get('POST /api/presentation');
    const id = '235313e8-33db-4444-aaaa-98abd980bc5a';
    const other = '235313e8-33db-4444-bbbb-98abd980bc5a';
    writeJson(hookStatePath, { conversationId: id, modelSlug: 'claude-sonnet-4-6', state: 'coding',
      event: 'PreInvocation', updatedAt: Date.now() });
    const brief = state({ conversationId: id });
    assert.equal(brief.characterId, 'claude');
    assert.ok(!brief.action.video || brief.action.video.includes('/assets/characters/claude/'));
    assert.equal(state({ conversationId: other }).characterId, 'gemini');
    assert.equal(save({ conversationId: id, key: 'characterMode', value: 'gemini' }).characterId, 'gemini');
    assert.equal(save({ conversationId: other, key: 'characterMode', value: 'claude' }).characterId, 'claude');
  `);
});

test('the desktop character menu updates playback in place and stores the shared mode', t => {
  runDesktopMain(t, { showPet: true }, `
    assert.equal(cat.invoke('init').characterId, 'gemini');
    cat.send('menu');
    const picker = Menu.shown.find(entry => entry.label === 'Character').submenu;
    assert.equal(picker[0].checked, true);
    picker.find(entry => entry.label === 'Claude-chan').click();
    assert.equal(readUnifiedConfig().characterMode, 'claude');
    const switched = cat.invoke('init');
    assert.equal(switched.characterId, 'claude');
    assert.ok(!switched.action.video || switched.action.video.includes('/assets/characters/claude/'));
    cat.send('menu');
    const poses = () => Menu.shown.filter(entry => ['Work States', 'Reactions & Specials', 'Chill & Vibes'].includes(entry.label)).flatMap(entry => entry.submenu);
    assert.equal(poses().length, 14);
    assert.ok(Menu.shown.some(entry => entry.label === 'Claude-chan'));
    poses().find(entry => entry.label === 'Coding').click();
    assert.equal(cat.invoke('init').action.mediaId, 'coding');
    Menu.shown.find(entry => entry.label === 'Character').submenu[0].click();
    cat.send('menu');
    assert.equal(poses().length, 37);
    assert.equal(cat.invoke('init').characterId, 'gemini');
  `);
});

test('hook model observation is scoped to invoking conversations and ignores downstream tool models', t => {
  const hook = bridge(t);
  const id = '235313e8-33db-4444-aaaa-98abd980bc5a';
  const other = '235313e8-33db-4444-bbbb-98abd980bc5a';
  const session = { conversationId: id, rootConversationId: id };
  assert.equal(hook('PreInvocation', { ...session, modelName: 'Claude Sonnet 4.6' }).modelSlug, 'claude-sonnet-4.6');
  assert.equal(hook('PostToolUse', { ...session, modelName: 'gemini-flash' }).modelSlug, 'claude-sonnet-4.6');
  assert.equal(hook('PreInvocation', { conversationId: other, rootConversationId: id,
    modelName: 'gemini-flash' }).modelSlug, undefined);
  assert.equal(hook('PreInvocation', session).modelSlug, undefined);
});

test('parallel work evidence requires fresh root turns of different families on the same host', t => {
  const runtime = mkdtempSync(join(tmpdir(), 'gemini-duet-hook-'));
  t.after(() => rmSync(runtime, { recursive: true }));
  const path = join(runtime, 'state.json');
  const inject = (conversationId, rootConversationId, modelName) => {
    const run = spawnSync(process.execPath, [join(root, 'scripts/hook-bridge.mjs')], {
      env: { ...process.env, GEMINI_CHAN_DATA_DIR: runtime, GEMINI_CHAN_DISABLE_AUTOSTART: '1' },
      input: JSON.stringify({ hookEventName: 'PreInvocation', conversationId, rootConversationId, modelName })
    });
    assert.equal(run.status, 0);
  };
  inject('root-a', 'root-a', 'gemini-4-neon');
  inject('sub-b', 'root-a', 'claude-sonnet');
  inject('unknown-root', undefined, 'claude-sonnet');
  inject('root-g', 'root-g', 'gemini-4-neon');
  assert.equal(readParallelDuet('root-a', Date.now(), path), undefined);
  assert.equal(readJson(path).sessions['sub-b'].mainConversation, false);
  inject('root-b', 'root-b', 'claude-sonnet');
  const stored = readJson(path);
  const time = Date.now();
  const pairs = JSON.parse(readParallelDuet('root-a', time, path));
  assert.equal(pairs.length, 2);
  assert.equal(pairs.filter(([, related]) => related).length, 1);
  assert.equal(JSON.parse(readParallelDuet(undefined, time, path)).some(([, related]) => related), false);
  stored.sessions['root-b'].updatedAt = time + 2000;
  writeJson(path, stored);
  assert.equal(readParallelDuet('root-a', time, path), undefined, 'future lease is invalid');
  stored.sessions['root-b'].updatedAt = time - workLeaseMs - 1;
  writeJson(path, stored);
  assert.equal(readParallelDuet('root-a', time, path), undefined, 'expired lease is invalid');
  stored.sessions['root-b'].updatedAt = time;
  stored.sessions['root-b'].appDataDir = '/mock-other-host';
  stored.sessions['root-a'].appDataDir = '/mock-front-host';
  writeJson(path, stored);
  assert.equal(JSON.parse(readParallelDuet('root-a', time, path)).some(([, related]) => related), false);
});

test('sidecar serves the Claude catalog and all installed duet WebMs through validated exact routes', t => {
  runSidecarTest(t, `
    const state = routes.get('GET /api/state')();
    for (const name of ['thinking', 'wave', 'running_progress']) {
      const path = '/assets/characters/claude/videos/' + name + '.webm';
      const response = routes.get('GET ' + path)();
      assert.equal(response.status, 200);
      assert.ok((await response.arrayBuffer()).byteLength > 0);
    }
    for (const name of ['highfive', 'parallel', 'relief', 'relief_claude']) {
      const path = '/assets/duets/' + name + '.webm';
      assert.equal(state.combinedDuets[name], path);
      assert.equal(await routes.get('GET ' + path)().text(), name);
    }
    assert.equal(routes.has('GET /assets/duets/unrelated.webm'), false);
  `, { copyPlugin: true, beforeImport: `
    const { mkdirSync, writeFileSync } = await import('node:fs');
    mkdirSync('assets/duets', { recursive: true });
    for (const name of ['highfive', 'parallel', 'relief', 'relief_claude', 'unrelated']) {
      writeFileSync('assets/duets/' + name + '.webm', name);
    }
  ` });
});

test('quota handoff recognizes only an actual empty and current family window', () => {
  const now = 1_800_000_000_000;
  const future = new Date(now + 60_000).toISOString();
  const past = new Date(now - 1000).toISOString();
  const quota = { available: true, windows: {
    gemini5h: { fraction: 0.01, resetTime: future },
    geminiWeekly: { fraction: 0, resetTime: past },
    claude5h: { fraction: 0, resetTime: future }
  } };
  assert.equal(exhaustedQuotaFamilies(freshQuota(quota, now, now), now), 'claude');
  assert.equal(exhaustedQuotaFamilies(freshQuota(quota, now - quotaSnapshotMaxAgeMs, now), now), undefined);
  assert.equal(exhaustedQuotaFamilies(freshQuota(quota, now + 1, now), now), undefined);
  quota.windows.gemini5h.fraction = 0;
  assert.equal(exhaustedQuotaFamilies(freshQuota(quota, now - 1, now), now), 'gemini,claude');
});

test('focus readers ignore stale X11 answers, fall back on exit and stop cleanly', async () => {
  const { watchHostFocus } = await import('../desktop/host-focus.mjs');
  const { PassThrough } = await import('node:stream');
  for (const platform of ['win32', 'linux']) {
    const child = new EventEmitter();
    child.stdout = new PassThrough();
    child.kill = () => child.killed = true;
    const seen = [], queries = [];
    const stop = watchHostFocus(value => seen.push(value), () => {}, platform, () => child,
      (file, args, opts, finish) => queries.push(finish), { DISPLAY: ':0' });
    if (platform === 'linux') {
      child.stdout.write('_NET_ACTIVE_WINDOW(WINDOW): window id # 0x11\n_NET_ACTIVE_WINDOW(WINDOW): window id # 0x12\n');
      queries[1](null, 'WM_CLASS(STRING) = "antigravity", "Antigravity"');
      queries[0](null, 'WM_CLASS(STRING) = "other", "Other"');
      child.stdout.write('_NET_ACTIVE_WINDOW(WINDOW): window id # 0x0\n');
    } else child.stdout.write('1\r\n0\r\n');
    child.emit('close');
    child.stdout.write('1\n');
    stop();
    assert.equal(child.killed, true);
    assert.deepEqual(seen, [true, false, null]);
  }
});

test('the overhead bubble leaves jumping clips extra headroom', () => {
  const done = { id: 'done', video: 'done.webm' };
  assert.equal(hasBubbleRoom(done, 'gemini'), false);
  assert.equal(hasBubbleRoom(done, 'claude'), true);
  assert.equal(hasBubbleRoom({ id: 'idle' }, 'claude'), false);
});
