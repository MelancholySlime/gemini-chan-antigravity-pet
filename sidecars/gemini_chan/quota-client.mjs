import { execFile } from 'node:child_process';
import { accessSync, constants, statSync } from 'node:fs';
import { homedir } from 'node:os';
import { posix, win32 } from 'node:path';
import { emptyQuota, parseQuota } from './quota.mjs';

// execFile's own timeout sends one signal. A child can catch it or leave its
// output pipes open, so enforce a second deadline independently of its callback.
function execFileWithDeadline(command, args, { timeout, signal, ...options }) {
  return new Promise((resolve, reject) => {
    if (signal?.aborted) {
      reject(Object.assign(new Error('Quota command aborted'), { killed: true, code: 'ABORT_ERR' }));
      return;
    }
    let terminatedError, forceTimer;
    const timeoutError = Object.assign(new Error('Quota command timed out'), { killed: true, code: 'ETIMEDOUT' });
    const abortError = Object.assign(new Error('Quota command aborted'), { killed: true, code: 'ABORT_ERR' });
    const terminate = reason => {
      if (terminatedError) return;
      terminatedError = reason;
      clearTimeout(timer);
      signal?.removeEventListener('abort', onAbort);
      try { child.kill('SIGTERM'); } catch {}
      forceTimer = setTimeout(() => {
        try { child.kill('SIGKILL'); } catch {}
        child.stdout?.destroy();
        child.stderr?.destroy();
        reject(terminatedError);
      }, 250);
    };
    const onAbort = () => terminate(abortError);
    const child = execFile(command, args, options, (error, stdout, stderr) => {
      clearTimeout(timer);
      clearTimeout(forceTimer);
      signal?.removeEventListener('abort', onAbort);
      if (terminatedError) reject(terminatedError);
      else if (error) {
        if (stderr && !error.stderr) error.stderr = stderr;
        reject(error);
      }
      else resolve({ stdout });
    });
    const timer = setTimeout(() => terminate(timeoutError), timeout);
    signal?.addEventListener('abort', onAbort, { once: true });
  });
}

const childEnvKeys = new Set([
  'HOME', 'USER', 'LOGNAME', 'USERPROFILE', 'USERNAME', 'HOMEDRIVE', 'HOMEPATH',
  'APPDATA', 'LOCALAPPDATA', 'SYSTEMROOT', 'WINDIR', 'PROGRAMDATA',
  'TMPDIR', 'TMP', 'TEMP',
  'XDG_CONFIG_HOME', 'XDG_DATA_HOME', 'XDG_CACHE_HOME', 'XDG_STATE_HOME', 'XDG_RUNTIME_DIR',
  'DBUS_SESSION_BUS_ADDRESS',
  'LANG', 'LANGUAGE', 'LC_ALL', 'LC_CTYPE', 'LC_COLLATE', 'LC_MESSAGES', 'LC_MONETARY',
  'LC_NUMERIC', 'LC_TIME', 'LC_ADDRESS', 'LC_IDENTIFICATION', 'LC_MEASUREMENT',
  'LC_NAME', 'LC_PAPER', 'LC_TELEPHONE', 'TZ',
  'HTTP_PROXY', 'HTTPS_PROXY', 'ALL_PROXY', 'NO_PROXY',
  'http_proxy', 'https_proxy', 'all_proxy', 'no_proxy', 'SSL_CERT_FILE', 'SSL_CERT_DIR'
]);

function isAbsolutePath(path, platform) {
  if (typeof path !== 'string') return false;
  if (platform !== 'win32') return posix.isAbsolute(path);
  // Drive-relative and root-only paths depend on the working drive.
  return win32.isAbsolute(path) && win32.parse(path).root.length > 1;
}

function absolutePathEntries(path, separator, platform) {
  return (path ?? '').split(separator).map(dir => dir.trim().replace(/^"+|"+$/g, ''))
    .filter(path => isAbsolutePath(path, platform));
}

export function resolveAgyExecutable({
  env = process.env, home = homedir(), platform = process.platform
} = {}) {
  const windows = platform === 'win32';
  const configured = typeof env.GEMINI_CHAN_AGY_BIN === 'string' ? env.GEMINI_CHAN_AGY_BIN.trim() : '';
  if (isAbsolutePath(configured, platform)) {
    try {
      if (statSync(configured).isFile()) {
        accessSync(configured, windows ? constants.F_OK : constants.X_OK);
        return configured;
      }
    } catch {}
  }
  const { join } = windows ? win32 : posix;
  const name = windows ? 'agy.exe' : 'agy';
  const pathDirs = absolutePathEntries(env.PATH ?? (windows ? env.Path : undefined), windows ? ';' : ':', platform);
  const defaults = windows
    ? [
      isAbsolutePath(env.LOCALAPPDATA, platform) && join(env.LOCALAPPDATA, 'agy', 'bin'),
      isAbsolutePath(home, platform) && join(home, 'AppData', 'Local', 'agy', 'bin')
    ].filter(Boolean)
    : isAbsolutePath(home, platform) ? [join(home, '.local', 'bin')] : [];
  const fallbacks = platform === 'darwin' ? ['/opt/homebrew/bin', '/usr/local/bin']
    : platform === 'linux' ? ['/usr/local/bin']
      : windows && isAbsolutePath(home, platform) ? [join(home, '.gemini', 'bin')] : [];
  for (const directory of new Set([...defaults, ...pathDirs, ...fallbacks])) {
    const candidate = join(directory, name);
    try {
      if (statSync(candidate).isFile()) {
        accessSync(candidate, platform === 'win32' ? constants.F_OK : constants.X_OK);
        return candidate;
      }
    } catch {}
  }
}

export async function fetchAgyQuota({
  executable, runFile = execFileWithDeadline, timeoutMs, signal, usageHome, env = process.env, home = homedir(), platform = process.platform
} = {}) {
  const command = executable ?? resolveAgyExecutable({ env, home, platform });
  if (!isAbsolutePath(command, platform)) return emptyQuota;
  const windows = platform === 'win32';
  const { dirname, join } = windows ? win32 : posix;
  const separator = windows ? ';' : ':';
  const childEnv = Object.fromEntries(Object.entries(env).filter(([key]) =>
    childEnvKeys.has(windows ? key.toUpperCase() : key)));
  if (isAbsolutePath(usageHome, platform)) {
    childEnv.HOME = usageHome;
    if (windows) childEnv.USERPROFILE = usageHome;
    childEnv.XDG_CONFIG_HOME = join(usageHome, '.config');
    childEnv.XDG_CACHE_HOME = join(usageHome, '.cache');
    childEnv.XDG_DATA_HOME = join(usageHome, '.local', 'share');
    childEnv.XDG_STATE_HOME = join(usageHome, '.local', 'state');
    // Force agy's token store to read <usageHome>/.gemini/antigravity-cli/antigravity-oauth-token
    // directly instead of querying or blocking on the host desktop session's global OS keyring.
    childEnv.SSH_TTY = '/dev/pts/0';
    childEnv.SSH_CONNECTION = '127.0.0.1 0 127.0.0.1 22';
    delete childEnv.DBUS_SESSION_BUS_ADDRESS;
  }
  const pathDirs = absolutePathEntries(env.PATH ?? (windows ? env.Path : undefined), separator, platform);
  const commandDir = dirname(command);
  if (isAbsolutePath(commandDir, platform) && !pathDirs.includes(commandDir)) pathDirs.push(commandDir);
  childEnv.PATH = pathDirs.join(separator);
  childEnv.AGY_CLI_DISABLE_AUTO_UPDATE = 'true';
  try {
    const { stdout } = await runFile(command, ['usage', '--json'], {
      env: childEnv, timeout: timeoutMs ?? 15_000, signal, maxBuffer: 256 * 1024, windowsHide: true
    });
    return parseQuota(JSON.parse(stdout));
  } catch (error) {
    const detail = `${error?.stderr || ''} ${error?.message || ''}`;
    const unsupportedUsage = !error?.killed &&
      typeof error?.code === 'number' &&
      /(?:unexpected argument|unknown (?:command|subcommand)|unrecognized (?:command|subcommand)).*usage/i.test(detail);
    if (!unsupportedUsage) return emptyQuota;
    try {
      const { stdout } = await runFile(command, ['-p', '/usage', '--output-format', 'json'], {
        env: childEnv, timeout: timeoutMs ?? 45_000, signal, maxBuffer: 512 * 1024, windowsHide: true
      });
      return parseQuota(JSON.parse(stdout));
    } catch {
      return emptyQuota;
    }
  }
}
