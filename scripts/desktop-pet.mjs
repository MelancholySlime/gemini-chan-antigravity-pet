import { spawn } from 'node:child_process';
import { accessSync, constants, readFileSync, realpathSync, statSync, unlinkSync } from 'node:fs';
import { isAbsolute, join, normalize, relative } from 'node:path';
import { setTimeout as delay } from 'node:timers/promises';
import { desktopHostPath, desktopLauncherPath, desktopPidPath, desktopQuitPath, desktopRuntimeDir, readJson, runtimeDataDirectory, writeJson } from './runtime-paths.mjs';

export function validHostPid(pid) {
  return Number.isSafeInteger(pid) && pid > 1 && pid <= 0x7fffffff;
}

function processAlive(pid, signal) {
  if (!validHostPid(pid)) return false;
  try { signal(pid, 0); }
  catch (error) { return error.code === 'EPERM'; }
  return true;
}

// Only return the recorded host when both sidecar and parent are still alive to avoid PID reuse.
export function recordedDesktopHost(path = desktopHostPath, signal = process.kill) {
  const record = readJson(path);
  return processAlive(record?.hostPid, signal) && processAlive(record?.sidecarPid, signal)
    ? record.hostPid : undefined;
}

export function currentDesktopHost(fallbackPid, hostPath = desktopHostPath, signal = process.kill) {
  const recorded = recordedDesktopHost(hostPath, signal);
  if (recorded) return recorded;
  const pid = Number(fallbackPid);
  return processAlive(pid, signal) ? pid : null;
}

export function watchDesktopParent(value, quit, { signal = process.kill, schedule = setInterval, hostPath = null } = {}) {
  let pid = Number(value);
  if (!validHostPid(pid) || pid === process.pid) return;
  let trackedSidecarPid = null;
  const timer = schedule(() => {
    if (hostPath) {
      const record = readJson(hostPath);
      if (validHostPid(record?.hostPid) && validHostPid(record?.sidecarPid) &&
          record.hostPid !== process.pid && record.sidecarPid !== process.pid) {
        if (processAlive(record.hostPid, signal) && processAlive(record.sidecarPid, signal)) {
          pid = record.hostPid;
          trackedSidecarPid = record.sidecarPid;
          return;
        }
        if (record.hostPid === pid || record.sidecarPid === trackedSidecarPid) {
          quit();
          return;
        }
      }
    }
    try { signal(pid, 0); }
    catch (error) { if (error.code === 'ESRCH') quit(); }
  }, 3000);
  timer.unref();
  return () => clearInterval(timer);
}

export function sameDesktopInstance(a, b) {
  return Boolean(a && b && a.pid === b.pid && a.startedAt === b.startedAt);
}

export function clearDesktopRecord(path, instance) {
  if (sameDesktopInstance(readJson(path), instance)) {
    try { unlinkSync(path); } catch {}
  }
}

export const desktopHeartbeatIntervalMs = 2000;
const desktopHeartbeatMaxAgeMs = 12_000;

export function liveDesktopInstance(path, signal = process.kill, now = Date.now()) {
  const instance = readJson(path);
  if (!Number.isSafeInteger(instance?.pid) || instance.pid <= 0 ||
      !Number.isSafeInteger(instance.startedAt) || instance.startedAt <= 0) return null;
  try {
    signal(instance.pid, 0);
  } catch (error) {
    if (error.code === 'ESRCH') clearDesktopRecord(path, instance);
    if (error.code !== 'EPERM') return null;
  }
  const { heartbeatAt, startedAt } = instance;
  return Number.isSafeInteger(heartbeatAt) && heartbeatAt >= startedAt &&
    heartbeatAt <= now && now - heartbeatAt <= desktopHeartbeatMaxAgeMs ? instance : null;
}

function withinDirectory(root, target) {
  const rel = relative(root, target);
  return rel === '' || (!isAbsolute(rel) && !rel.startsWith('..'));
}

export function electronExecutable(directory, platform = process.platform, { approvedRoots } = {}) {
  if (typeof directory !== 'string' || !isAbsolute(directory)) return;
  try {
    const modules = join(directory, 'node_modules');
    const shim = join(modules, '.bin', platform === 'win32' ? 'electron.cmd' : 'electron');
    const electron = join(modules, 'electron');
    const name = normalize(readFileSync(join(electron, 'path.txt'), 'utf8').trim());
    // Launch the npm package's executable directly, including on Windows where
    // the .cmd wrapper would require a shell and would expose the wrong PID.
    const expected = platform === 'darwin' ? join('Electron.app', 'Contents', 'MacOS', 'Electron')
      : platform === 'win32' ? 'electron.exe' : 'electron';
    if (name !== expected || !statSync(shim).isFile() ||
        !statSync(join(directory, 'package.json')).isFile()) return;
    const executable = join(electron, 'dist', name);
    if (!statSync(executable).isFile()) return;
    // Only launch the binary shipped inside this installation. Resolving the
    // real path rejects a symlink that escapes into an arbitrary executable.
    const realDir = realpathSync(directory);
    const packageDir = realpathSync(electron);
    const binary = realpathSync(executable);
    if (!withinDirectory(packageDir, binary)) return;
    if (Array.isArray(approvedRoots)) {
      const allowed = approvedRoots.some(root => {
        try {
          const realRoot = realpathSync(root);
          return withinDirectory(realRoot, realDir) && withinDirectory(realRoot, binary);
        } catch {
          return false;
        }
      });
      if (!allowed) return;
    }
    accessSync(binary, platform === 'win32' ? constants.F_OK : constants.X_OK);
    return executable;
  } catch {
    // Native-only installs and incomplete npm installs are normal.
  }
}

export function electronArgs(platform = process.platform) {
  // Pass --ozone-platform=x11 before Electron initializes Ozone so the browser
  // and GPU processes agree on X11/XWayland on Linux Wayland sessions.
  return platform === 'linux' ? ['--ozone-platform=x11', '.'] : ['.'];
}

const desktopEnvKeys = new Set([
  'PATH', 'PATHEXT', 'SYSTEMROOT', 'WINDIR', 'COMSPEC', 'PROGRAMFILES', 'PROGRAMFILES(X86)', 'PROGRAMDATA',
  'HOME', 'USER', 'LOGNAME', 'USERPROFILE', 'USERNAME', 'HOMEDRIVE', 'HOMEPATH', 'APPDATA', 'LOCALAPPDATA',
  'TMPDIR', 'TMP', 'TEMP', 'LANG', 'LANGUAGE', 'TZ',
  'DISPLAY', 'WAYLAND_DISPLAY', 'XAUTHORITY', 'XDG_SESSION_TYPE', 'XDG_CURRENT_DESKTOP',
  'XDG_RUNTIME_DIR', 'XDG_CONFIG_HOME', 'XDG_DATA_HOME', 'XDG_CACHE_HOME', 'XDG_STATE_HOME',
  'DBUS_SESSION_BUS_ADDRESS', 'ANTIGRAVITY_EXECUTABLE_DATA_DIR', 'GEMINI_CHAN_AGY_BIN', 'T3_USERDATA_DIR',
  'HTTP_PROXY', 'HTTPS_PROXY', 'ALL_PROXY', 'NO_PROXY',
  'http_proxy', 'https_proxy', 'all_proxy', 'no_proxy', 'SSL_CERT_FILE', 'SSL_CERT_DIR'
]);

function desktopEnvironment(hostPid, platform) {
  const env = Object.fromEntries(Object.entries(process.env).filter(([key]) => {
    const name = platform === 'win32' ? key.toUpperCase() : key;
    return desktopEnvKeys.has(name) || /^LC_[A-Z_]+$/.test(name);
  }));
  env.GEMINI_CHAN_DATA_DIR = runtimeDataDirectory;
  if (validHostPid(hostPid)) env.GEMINI_CHAN_HOST_PID = String(hostPid);
  return env;
}

function resolveDesktopInstallation(sibling, { launcherPath, runtimeDir, platform, approvedRoots }) {
  const checkout = Array.isArray(approvedRoots) ? undefined : readJson(launcherPath)?.desktopDir;
  const appDirectory = statSync(join(sibling, 'package.json'), { throwIfNoEntry: false })?.isFile() ? sibling : checkout;
  const candidates = Array.isArray(approvedRoots) ? approvedRoots : [runtimeDir, checkout, sibling];
  for (const directory of candidates) {
    const executable = electronExecutable(directory, platform, { approvedRoots });
    if (executable && appDirectory) return { directory: appDirectory, executable };
  }
}

export function launchDesktopDetached(sibling, {
  launcherPath = desktopLauncherPath, pidPath = desktopPidPath, runtimeDir = desktopRuntimeDir,
  hostPid, signal = process.kill, launch = spawn, platform = process.platform, onError,
  approvedRoots = [runtimeDir, sibling]
} = {}) {
  if (liveDesktopInstance(pidPath, signal)) return false;
  const installed = resolveDesktopInstallation(sibling, { launcherPath, runtimeDir, platform, approvedRoots });
  if (!installed) return false;
  try {
    const child = launch(installed.executable, electronArgs(platform), {
      cwd: installed.directory, env: desktopEnvironment(hostPid, platform),
      detached: true, stdio: 'ignore', windowsHide: true
    });
    child.once('error', error => onError?.('Could not auto-start desktop pet', error));
    child.unref();
    return true;
  } catch (error) {
    onError?.('Could not auto-start desktop pet', error);
    return false;
  }
}

export function createDesktopController(sibling, {
  launcherPath = desktopLauncherPath, pidPath = desktopPidPath, quitPath = desktopQuitPath,
  runtimeDir = desktopRuntimeDir, hostPid, signal = process.kill, launch = spawn, wait = delay, platform = process.platform,
  onError
} = {}) {
  const live = () => liveDesktopInstance(pidPath, signal);
  let queue = Promise.resolve();
  let transition;

  function installation() {
    return resolveDesktopInstallation(sibling, { launcherPath, runtimeDir, platform });
  }

  function status() {
    const running = Boolean(live());
    const available = running || Boolean(installation());
    const script = join(sibling, '..', 'scripts', 'setup-desktop.mjs');
    const argument = platform === 'win32' ? "'" + script.replaceAll("'", "''") + "'" : "'" + script.replaceAll("'", "'\"'\"'") + "'";
    return { available, running, ...(!available && { setupCommand: 'node ' + argument }) };
  }

  function serialize(operation) {
    const next = queue.then(operation);
    queue = next.catch(() => {});
    return next;
  }

  async function stop() {
    const instance = live();
    if (!instance) return status();
    // A PID can be reused, and Windows signals force termination. Only the
    // matching Electron instance consumes this request and quits itself.
    try {
      writeJson(quitPath, instance);
      for (let attempt = 0; attempt < 30; attempt++) {
        const replacement = live();
        if (!sameDesktopInstance(replacement, instance)) return status();
        await wait(100);
      }
    } catch {
      // Keep the UI usable if the runtime directory cannot be written.
    } finally {
      clearDesktopRecord(quitPath, instance);
    }
    return { ...status(), hint: 'Could not close the desktop pet. Try its tray menu.' };
  }

  async function start() {
    const instance = live();
    if (instance) {
      if (!sameDesktopInstance(readJson(quitPath), instance)) return { available: true, running: true };
      const stopped = await stop();
      if (stopped.running) return stopped;
    }
    const installed = installation();
    if (!installed) return status();
    let launchError;
    try {
      const env = desktopEnvironment(hostPid, platform);
      const child = launch(installed.executable, electronArgs(platform), {
        cwd: installed.directory, env, detached: true, stdio: 'ignore', windowsHide: true
      });
      child.once('error', error => { launchError = error; });
      child.once('exit', (code, signal) => {
        launchError ??= new Error('Desktop process exited before reporting ready: ' + (signal ?? code));
      });
      child.unref();
      for (let attempt = 0; !launchError && attempt < 50; attempt++) {
        const started = live();
        if (started && !sameDesktopInstance(readJson(quitPath), started)) return { available: true, running: true };
        await wait(100);
      }
    } catch (error) {
      launchError = error;
    }
    const current = status();
    if (!current.running) {
      onError?.('Could not start desktop pet', launchError ?? new Error('Timed out waiting for the desktop pet'));
    }
    return current.running ? current : { ...current, hint: 'Could not start the desktop pet. Try again.' };
  }

  return {
    status,
    ensureRunning: () => serialize(start),
    ensureStopped: () => serialize(stop),
    toggle() {
      transition ??= serialize(() => live() ? stop() : start()).finally(() => { transition = undefined; });
      return transition;
    }
  };
}
