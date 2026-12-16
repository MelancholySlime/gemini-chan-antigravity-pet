import { cpSync, existsSync, mkdirSync, readdirSync, realpathSync, statSync } from 'node:fs';
import { homedir } from 'node:os';
import { basename, dirname, isAbsolute, join, resolve } from 'node:path';
import { fileURLToPath } from 'node:url';
import { desktopLauncherPath, desktopRuntimeDir, readJson, readRegularText, withFileLock, writeAtomic, writeJson } from './runtime-paths.mjs';

const defaultSource = fileURLToPath(new URL('..', import.meta.url));
const packageFiles = [
  'plugin.json', 'hooks.json', 'package.json', 'LICENSE', 'README.md', 'README.vi.md',
  'scripts', 'sidecars', 'desktop', 'assets', 'tests',
  'docs/images/gemini-chan-preview.gif', 'docs/images/states-showcase.png'
];
const excluded = new Set(['.git', '.DS_Store', '.runtime', 'node_modules']);
const usage = 'Usage: node scripts/install.mjs [--t3-code | --no-t3-code] [--register-config <config-dir> ...]';
const expandHome = (p, home = homedir()) => p === '~' ? home
  : typeof p === 'string' && (p.startsWith('~/') || p.startsWith('~\\')) ? join(home, p.slice(2)) : String(p ?? '');

export function parseInstallArgs(argv = process.argv.slice(2)) {
  const registerConfigs = [];
  let t3Code = 'auto', help = false;
  for (let i = 0; i < argv.length; i++) {
    const arg = argv[i];
    if (arg === '-h' || arg === '--help') help = true;
    else if (arg === '--t3-code') t3Code = true;
    else if (arg === '--no-t3-code') t3Code = false;
    else if (arg === '--register-config' || arg.startsWith('--register-config=')) {
      const value = arg === '--register-config' ? argv[++i] : arg.slice('--register-config='.length);
      if (!value || (arg === '--register-config' && value.startsWith('-'))) {
        throw new Error(`Missing directory for --register-config\n${usage}`);
      }
      registerConfigs.push(value);
    } else throw new Error(`Unknown argument: ${arg}\n${usage}`);
  }
  return { registerConfigs, t3Code, help };
}

export function discoverT3CodeConfigDirs({ home = homedir(), env = process.env } = {}) {
  const userdata = typeof env?.T3_USERDATA_DIR === 'string' && isAbsolute(env.T3_USERDATA_DIR)
    ? env.T3_USERDATA_DIR : join(home, '.t3', 'userdata');
  const root = join(userdata, 'providers', 'antigravity');
  try {
    return readdirSync(root, { withFileTypes: true }).filter(e => e.isDirectory()).flatMap(e => {
      const providerDir = join(root, e.name), configDir = join(providerDir, 'config');
      return existsSync(configDir) || existsSync(join(providerDir, 'antigravity-acp')) ? [configDir] : [];
    }).sort();
  } catch { return []; }
}

export function registerPluginInConfig(configDir, pluginsRoot, { pluginName = 'gemini-chan', home = homedir() } = {}) {
  const resolvedConfig = resolve(expandHome(configDir, home));
  const resolvedRoot = resolve(expandHome(pluginsRoot, home));
  const manifestPath = join(resolvedConfig, 'plugins.json');
  const updated = withFileLock(manifestPath, () => {
    const stored = readJson(manifestPath);
    const config = stored && typeof stored === 'object' && !Array.isArray(stored) ? { ...stored } : {};
    const entries = Array.isArray(config.entries) ? config.entries.map(item =>
      item && typeof item === 'object' && !Array.isArray(item) ? { ...item } : item) : [];
    const existing = entries.find(e => e && typeof e.path === 'string' && resolve(expandHome(e.path, home)) === resolvedRoot);
    if (existing) {
      if (Array.isArray(existing.exclude)) {
        existing.exclude = existing.exclude.filter(item => item !== pluginName);
        if (!existing.exclude.length) delete existing.exclude;
      }
      if (Array.isArray(existing.include_only) && !existing.include_only.includes(pluginName)) {
        existing.include_only = [...existing.include_only, pluginName];
      }
    } else entries.push({ path: resolvedRoot, include_only: [pluginName] });
    config.entries = entries;
    writeJson(manifestPath, config);
    return true;
  });
  if (!updated) throw new Error(`Could not lock ${manifestPath}`);
  return manifestPath;
}

export function installPlugin({
  argv = process.argv.slice(2), source = defaultSource, home = homedir(), env = process.env,
  platform = process.platform, runtimeDir = desktopRuntimeDir, launcherPath = desktopLauncherPath,
  stdout = process.stdout, stderr = process.stderr
} = {}) {
  let parsed;
  try { parsed = parseInstallArgs(argv); }
  catch (error) { stderr.write(error.message + '\n'); return 2; }
  if (parsed.help) { stdout.write(usage + '\n'); return 0; }

  const pluginsRoot = join(home, '.gemini', 'config', 'plugins');
  const destination = join(pluginsRoot, 'gemini-chan');
  try {
    for (const entry of packageFiles) statSync(join(source, entry));
    const copy = !existsSync(destination) || realpathSync(source) !== realpathSync(destination);
    if (copy) {
      mkdirSync(destination, { recursive: true });
      for (const entry of packageFiles) {
        if (entry === 'hooks.json') continue;
        cpSync(join(source, entry), join(destination, entry), {
          recursive: true, filter: path => !excluded.has(basename(path))
        });
      }
    }
    writeAtomic(join(dirname(runtimeDir), 'node-path'), process.execPath + '\n');
    if (copy || platform === 'win32') {
      const path = join(destination, 'hooks.json');
      const original = readRegularText(copy ? join(source, 'hooks.json') : path);
      const hooks = platform === 'win32'
        ? original.replaceAll('./scripts/run-hook.sh', 'node ./scripts/hook-bridge.mjs') : original;
      if (copy || hooks !== original) writeAtomic(path, hooks);
    }
    const desktopDir = join(source, 'desktop');
    if (copy && existsSync(join(desktopDir, 'package.json'))) {
      writeJson(launcherPath, { desktopDir, updatedAt: Date.now() });
    }
    stdout.write(`Gemini-chan installed at ${destination}\n`);

    const targets = [...parsed.registerConfigs];
    if (parsed.t3Code !== false) {
      const discovered = discoverT3CodeConfigDirs({ home, env });
      if (!discovered.length && parsed.t3Code === true) {
        stderr.write('No T3 Code Antigravity provider config directories found. Start T3 Code once or pass --register-config <config-dir>.\n');
      }
      targets.push(...discovered);
    }
    const registered = [...new Set(targets.map(dir => resolve(expandHome(dir, home))))]
      .map(target => registerPluginInConfig(target, pluginsRoot, { home }));
    for (const manifestPath of registered) stdout.write(`Registered Gemini-chan in ${manifestPath}\n`);
    stdout.write(registered.length
      ? 'Restart Antigravity, or start a new session in your headless/ACP host (run `node scripts/start-desktop.mjs` or enable Auto-Start).\n'
      : 'Restart Antigravity and open Gemini-chan in the side panel.\n');
    return 0;
  } catch (error) {
    stderr.write(`Gemini-chan installation failed: ${error.message}\n`);
    return 1;
  }
}

try {
  if (process.argv[1] && realpathSync(process.argv[1]) === realpathSync(fileURLToPath(import.meta.url))) {
    process.exitCode = installPlugin();
  }
} catch {}
