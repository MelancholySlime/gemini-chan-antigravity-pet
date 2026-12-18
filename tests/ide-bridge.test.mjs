import assert from 'node:assert/strict';
import { spawn } from 'node:child_process';
import { cpSync, existsSync, mkdirSync, mkdtempSync, readFileSync, rmSync, writeFileSync } from 'node:fs';
import { createRequire } from 'node:module';
import { tmpdir } from 'node:os';
import { basename, dirname, join } from 'node:path';
import { test } from 'node:test';
import { fileURLToPath, pathToFileURL } from 'node:url';
import vm from 'node:vm';
import { packVsix } from '../ide/scripts/pack-vsix.mjs';
import { SidecarApp } from '../ide/runtime/sidecar-sdk.mjs';

const require = createRequire(import.meta.url);
const {
  IdeDaemonClient,
  assembleWebviewHtml,
  buildSanitizedChildEnv,
  isStrictAbsolutePath,
  resolveNodeExecutable,
  validateWebviewMessage
} = require('../ide/extension.js');

const repoRoot = dirname(dirname(fileURLToPath(import.meta.url)));
const ideRoot = join(repoRoot, 'ide');
const loaderUrl = pathToFileURL(join(ideRoot, 'runtime', 'register-loader.mjs')).href;

function createPluginFixture(sandbox) {
  if (process.platform !== 'win32') return repoRoot;
  const pluginRoot = join(sandbox, 'plugin');
  mkdirSync(pluginRoot, { recursive: true });
  for (const entry of ['assets', 'desktop', 'hooks.json', 'plugin.json', 'scripts', 'sidecars']) {
    cpSync(join(repoRoot, entry), join(pluginRoot, entry), {
      recursive: true,
      filter: p => basename(p) !== 'node_modules'
    });
  }
  return pluginRoot;
}

test('Review #1: Node discovery enforces strict trusted paths and runs version probes with allowlisted env', () => {
  // Path validation rejects relative, rooted, drive-relative, and UNC network paths
  assert.equal(isStrictAbsolutePath('node.exe', 'win32'), false);
  assert.equal(isStrictAbsolutePath('\\Windows\\node.exe', 'win32'), false);
  assert.equal(isStrictAbsolutePath('C:relative\\node.exe', 'win32'), false);
  assert.equal(isStrictAbsolutePath('\\\\remote\\share\\node.exe', 'win32'), false);
  assert.equal(isStrictAbsolutePath('C:\\Program Files\\nodejs\\node.exe', 'win32'), true);
  assert.equal(isStrictAbsolutePath('relative/node', 'linux'), false);
  assert.equal(isStrictAbsolutePath('/usr/local/bin/node', 'linux'), true);

  // Mock filesystem & probe runner verify non-node basenames, symlinks, and untrusted env vars never reach probe
  const probed = [];
  const validNode = 'C:\\CustomTools\\node.exe';
  const fakeFs = {
    lstatSync(target) {
      if (target.endsWith('node-path')) {
        return { isFile: () => true, isSymbolicLink: () => false };
      }
      if (target === validNode) {
        return { isFile: () => true, isSymbolicLink: () => false };
      }
      throw Object.assign(new Error('ENOENT'), { code: 'ENOENT' });
    },
    statSync(target) {
      if (target === 'C:\\CustomTools') return { isDirectory: () => true };
      throw Object.assign(new Error('ENOENT'), { code: 'ENOENT' });
    },
    readFileSync(target) {
      // Tampered node-path pointing to a non-node binary must be ignored without probing
      if (target.endsWith('node-path')) return 'C:\\Windows\\System32\\cmd.exe\n';
      throw new Error('unexpected read');
    }
  };

  const resolved = resolveNodeExecutable(null, {
    platform: 'win32',
    home: 'C:\\Users\\demo',
    fsImpl: fakeFs,
    env: {
      Path: '.;relative;\\rooted;C:drive-rel;\\\\unc\\share;"C:\\CustomTools"',
      SYSTEMROOT: 'C:\\Windows',
      NODE_OPTIONS: '--require=evil.js',
      ANTIGRAVITY_CSRF_TOKEN: 'test-token',
      OPENAI_API_KEY: 'test-key',
      GITHUB_TOKEN: 'test-pat'
    },
    runProbe(bin, args, opts) {
      probed.push({ bin, args, opts });
      return { status: 0, stdout: '24.13.0\n' };
    },
    fallbackExecPath: 'C:\\IDE\\Antigravity IDE.exe'
  });

  assert.deepEqual(resolved, { executable: validNode, electronNode: false });
  assert.equal(probed.length, 1);
  assert.equal(probed[0].bin, validNode);
  assert.equal(probed[0].opts.shell, false);
  assert.equal(probed[0].opts.env.NODE_OPTIONS, undefined);
  assert.equal(probed[0].opts.env.ANTIGRAVITY_CSRF_TOKEN, undefined);
  assert.equal(probed[0].opts.env.OPENAI_API_KEY, undefined);
  assert.equal(probed[0].opts.env.GITHUB_TOKEN, undefined);
  assert.equal(probed[0].opts.env.PATH, 'C:\\CustomTools');

  // Webview & SidecarApp boundary checks remain intact
  assert.equal(validateWebviewMessage({ type: 'sidecar-fetch', id: 1, method: 'DELETE', path: '/api/state' }).valid, false);
  assert.equal(validateWebviewMessage({ type: 'sidecar-fetch', id: 1, method: 'GET', path: '//evil.example/x' }).valid, false);
  const app = new SidecarApp();
  app.api('/api/boom', () => { throw new Error('Internal /secret/path'); }, 'GET');
  return app.dispatch({ method: 'GET', path: '/api/boom' }).then((res) => {
    assert.equal(res.status, 500);
    assert.equal(Buffer.from(res.bodyBase64, 'base64').toString('utf8'), '{"error":"Internal sidecar error"}');
  });
});

test('Review #2: ELECTRON_RUN_AS_NODE fallback never overwrites shared native node-path', async (t) => {
  const sandbox = mkdtempSync(join(tmpdir(), 'gemini-chan-ide-nodepath-'));
  t.after(() => {
    try { rmSync(sandbox, { recursive: true, force: true }); } catch {}
  });

  const pluginRoot = createPluginFixture(sandbox);
  const sidecarDir = join(pluginRoot, 'sidecars', 'gemini_chan');
  const runtimeDir = join(sandbox, 'runtime');
  const execDataDir = join(sandbox, 'appData', 'sidecar_data', 'gemini-chan', 'gemini_chan', 'data');
  mkdirSync(runtimeDir, { recursive: true });
  mkdirSync(join(sandbox, 'appData', 'brain'), { recursive: true });
  mkdirSync(execDataDir, { recursive: true });

  const preservedNodePath = '/opt/native/bin/node\n';
  const nodePathFile = join(runtimeDir, 'node-path');
  writeFileSync(nodePathFile, preservedNodePath, 'utf8');

  const env = buildSanitizedChildEnv({
    PATH: process.env.PATH || process.env.Path || '',
    SYSTEMROOT: process.env.SYSTEMROOT || process.env.SystemRoot || '',
    WINDIR: process.env.WINDIR || '',
    HOME: sandbox,
    USERPROFILE: sandbox,
    GEMINI_CHAN_DATA_DIR: runtimeDir
  }, { sidecarDataDir: execDataDir, home: sandbox, electronNode: true });

  // Simulate Electron fallback flag while booting with Node test binary
  delete env.ELECTRON_RUN_AS_NODE;
  assert.equal(env.GEMINI_CHAN_IDE_ELECTRON_FALLBACK, '1');

  const child = spawn(
    process.execPath,
    ['--disable-warning=ExperimentalWarning', '--import', loaderUrl, join(sidecarDir, 'main.mjs')],
    {
      cwd: sidecarDir,
      env,
      shell: false,
      stdio: ['ignore', 'pipe', 'pipe', 'ipc']
    }
  );
  t.after(() => {
    if (child.exitCode === null) {
      try { child.kill(); } catch {}
    }
  });

  await new Promise((resolve, reject) => {
    const timer = setTimeout(() => reject(new Error('Sidecar ready timeout')), 10000);
    child.on('message', (msg) => {
      if (msg?.type === 'sidecar-ready') {
        clearTimeout(timer);
        resolve();
      }
    });
    child.once('exit', code => reject(new Error(`Unexpected exit: ${code}`)));
  });

  // Native node-path must remain untouched instead of being overwritten by process.execPath
  assert.equal(readFileSync(nodePathFile, 'utf8'), preservedNodePath);

  const exitPromise = new Promise(resolve => child.once('exit', code => resolve(code)));
  child.disconnect();
  assert.equal(await exitPromise, 0);
});

test('Review #3: Multi-window shared daemon coordinates leases, deduplicates shared quota snapshots, and packages VSIX', async (t) => {
  const sandbox = mkdtempSync(join(tmpdir(), 'gemini-chan-ide-daemon-'));
  t.after(() => {
    try { rmSync(sandbox, { recursive: true, force: true }); } catch {}
  });

  const pluginRoot = createPluginFixture(sandbox);
  const sidecarDir = join(pluginRoot, 'sidecars', 'gemini_chan');
  const runtimeDir = join(sandbox, 'runtime');
  const execDataDir = join(sandbox, 'appData', 'sidecar_data', 'gemini-chan', 'gemini_chan', 'data');
  mkdirSync(runtimeDir, { recursive: true });
  mkdirSync(join(sandbox, 'appData', 'brain'), { recursive: true });
  mkdirSync(execDataDir, { recursive: true });

  // Pre-seed a fresh quota-snapshot.json written 500ms ago by another surface (e.g., native Antigravity App)
  writeFileSync(join(runtimeDir, 'quota-snapshot.json'), JSON.stringify({
    quota: {
      available: true,
      windows: {
        gemini5h: { fraction: 0.84, resetTime: null },
        geminiWeekly: { fraction: 0.91, resetTime: null }
      }
    },
    quotaUpdatedAt: Date.now() - 500,
    activeCount: 0,
    lastBusy: 0,
    resetUntil: 0,
    updatedAt: Date.now() - 500
  }), 'utf8');

  const clientOpts = {
    runtimeDir,
    sidecarDir,
    sidecarDataDir: execDataDir,
    graceMs: 350,
    nodeOverride: { executable: process.execPath, electronNode: false }
  };

  const windowA = new IdeDaemonClient(ideRoot, null, clientOpts);
  const windowB = new IdeDaemonClient(ideRoot, null, clientOpts);
  t.after(() => {
    windowA.dispose();
    windowB.dispose();
  });

  // Cold-start renderView() fires 3 concurrent requests on the same fresh client; all 3 must share one connection
  const [indexRes, stylesWarmRes, appWarmRes] = await Promise.all([
    windowA.request('GET', '/'),
    windowA.request('GET', '/styles.css'),
    windowA.request('GET', '/app.js')
  ]);
  assert.equal(indexRes.status, 200);
  assert.equal(stylesWarmRes.status, 200);
  assert.equal(appWarmRes.status, 200);

  // Second IDE window attaches to the exact same single shared daemon process
  const actionsRes = await windowB.request('GET', '/api/actions');
  assert.equal(actionsRes.status, 200);
  assert.ok(Number.isSafeInteger(windowA.daemonPid) && windowA.daemonPid > 1);
  assert.equal(windowA.daemonPid, windowB.daemonPid);
  const sharedDaemonPid = windowA.daemonPid;

  // v1.2.7 desktop-host.json binds both hostPid and sidecarPid to the long-lived IDE daemon supervisor PID,
  // and preserves a live foreign host (e.g. concurrent Native Antigravity) across sidecar reloads.
  const desktopHostFile = join(runtimeDir, 'desktop-host.json');
  const initialHostRecord = JSON.parse(readFileSync(desktopHostFile, 'utf8'));
  assert.deepEqual(initialHostRecord, { hostPid: sharedDaemonPid, sidecarPid: sharedDaemonPid });

  writeFileSync(desktopHostFile, JSON.stringify({ hostPid: process.pid, sidecarPid: process.pid }), 'utf8');
  await windowB.reloadSidecar();
  const preservedForeignHost = JSON.parse(readFileSync(desktopHostFile, 'utf8'));
  assert.deepEqual(preservedForeignHost, { hostPid: process.pid, sidecarPid: process.pid });

  // Closing Window A leaves the shared daemon (and any Desktop Pet bound to its host PID) alive for Window B
  windowA.dispose();
  await new Promise(r => setTimeout(r, 550));

  let daemonAliveAfterWindowAClose = false;
  try {
    process.kill(sharedDaemonPid, 0);
    daemonAliveAfterWindowAClose = true;
  } catch {}
  assert.equal(daemonAliveAfterWindowAClose, true);

  // Verify HTML assembly, v2.0.0 Claude-chan + 6.3 MB duet media delivery, and cross-surface quota deduplication via Window B
  const [stylesRes, appRes, stateRes, webmRes, claudeWebmRes, duetWebmRes] = await Promise.all([
    windowB.request('GET', '/styles.css'),
    windowB.request('GET', '/app.js'),
    windowB.request('GET', '/api/state'),
    windowB.request('GET', '/assets/videos/idle.webm'),
    windowB.request('GET', '/assets/characters/claude/videos/idle.webm'),
    windowB.request('GET', '/assets/duets/highfive.webm')
  ]);
  assert.equal(stylesRes.status, 200);
  assert.equal(appRes.status, 200);
  assert.equal(stateRes.status, 200);
  assert.equal(webmRes.status, 200);
  assert.equal(claudeWebmRes.status, 200);
  assert.equal(duetWebmRes.status, 200);

  const duetBytes = Buffer.from(duetWebmRes.bodyBase64, 'base64');
  const expectedDuetBytes = readFileSync(join(repoRoot, 'assets', 'duets', 'highfive.webm'));
  assert.equal(duetBytes.subarray(0, 4).toString('hex'), '1a45dfa3');
  assert.equal(duetBytes.length, expectedDuetBytes.length);

  const statePayload = JSON.parse(Buffer.from(stateRes.bodyBase64, 'base64').toString('utf8'));
  assert.equal(statePayload.quota.available, true);
  assert.equal(statePayload.characterId, 'gemini');
  assert.equal(statePayload.display.sidebarPalette, 'google');
  assert.ok(statePayload.combinedDuets?.highfive);
  const geminiGroup = statePayload.quota.groups.find(g => g.name === 'Gemini Models');
  const row5h = geminiGroup.rows.find(r => r.id === 'gemini:5h');
  assert.equal(row5h.fraction, 0.84);

  const html = Buffer.from(indexRes.bodyBase64, 'base64').toString('utf8');
  assert.ok(html.includes('id="api-value-card"'));
  assert.ok(html.includes('id="role-duet"'));
  assert.ok(html.includes('id="pref-sidebarPalette"'));
  const styles = Buffer.from(stylesRes.bodyBase64, 'base64').toString('utf8');
  const appSource = Buffer.from(appRes.bodyBase64, 'base64').toString('utf8');
  const preloadSource = readFileSync(join(ideRoot, 'webview', 'preload.js'), 'utf8');
  const assembled = assembleWebviewHtml({
    rawHtml: html,
    stylesSource: styles,
    preloadSource,
    appBundleSource: appSource,
    cspSource: 'vscode-webview://test',
    nonce: 'testNonce123'
  });
  const scriptBlocks = [...assembled.matchAll(/<script nonce="testNonce123">\n([\s\S]*?)\n<\/script>/g)];
  assert.equal(scriptBlocks.length, 2);
  assert.doesNotThrow(() => new vm.Script(scriptBlocks[0][1], { filename: 'inline-preload.js' }));
  assert.doesNotThrow(() => new vm.Script(scriptBlocks[1][1], { filename: 'inline-app.js' }));

  const vsixOut = join(sandbox, 'gemini-chan-ide-test.vsix');
  packVsix(vsixOut);
  assert.ok(existsSync(vsixOut));

  // Closing Window B (the last remaining IDE window) triggers clean daemon shutdown after grace period
  windowB.dispose();
  const shutdownDeadline = Date.now() + 4000;
  let daemonExited = false;
  while (Date.now() < shutdownDeadline) {
    try {
      process.kill(sharedDaemonPid, 0);
      await new Promise(r => setTimeout(r, 100));
    } catch {
      daemonExited = true;
      break;
    }
  }
  assert.equal(daemonExited, true);
  assert.equal(existsSync(join(runtimeDir, 'ide-daemon.json')), false);
});
