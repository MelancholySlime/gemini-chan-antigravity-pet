import { spawnSync } from 'node:child_process';
import { existsSync } from 'node:fs';
import { homedir } from 'node:os';
import { dirname, join } from 'node:path';
import { fileURLToPath } from 'node:url';
import { packVsix } from './pack-vsix.mjs';

const ideRoot = dirname(dirname(fileURLToPath(import.meta.url)));
const repoRoot = dirname(ideRoot);

function resolveAntigravityIdeLauncher() {
  if (process.platform === 'win32') {
    const roots = [
      join(process.env.LOCALAPPDATA || join(homedir(), 'AppData', 'Local'), 'Programs', 'Antigravity IDE'),
      process.env.ProgramFiles && join(process.env.ProgramFiles, 'Antigravity IDE')
    ].filter(Boolean);

    const whereRes = spawnSync('where.exe', ['antigravity-ide.cmd'], {
      encoding: 'utf8',
      windowsHide: true,
      shell: false
    });
    if (whereRes.status === 0 && whereRes.stdout) {
      for (const line of whereRes.stdout.split(/\r?\n/)) {
        const trimmed = line.trim();
        if (trimmed) roots.push(dirname(dirname(trimmed)));
      }
    }

    for (const installRoot of new Set(roots)) {
      const electronExe = join(installRoot, 'Antigravity IDE.exe');
      const cliJs = join(installRoot, 'resources', 'app', 'out', 'cli.js');
      if (existsSync(electronExe) && existsSync(cliJs)) {
        return {
          command: electronExe,
          prefixArgs: [cliJs],
          extraEnv: { ELECTRON_RUN_AS_NODE: '1', VSCODE_DEV: '' }
        };
      }
    }
    return null;
  }

  const candidates = [];
  if (process.platform === 'darwin') {
    candidates.push('/Applications/Antigravity IDE.app/Contents/Resources/app/bin/antigravity-ide');
    candidates.push(join(homedir(), 'Applications', 'Antigravity IDE.app', 'Contents', 'Resources', 'app', 'bin', 'antigravity-ide'));
  }
  const whichRes = spawnSync('which', ['antigravity-ide'], { encoding: 'utf8', shell: false });
  if (whichRes.status === 0 && whichRes.stdout?.trim()) {
    candidates.push(whichRes.stdout.trim());
  }
  candidates.push('/usr/local/bin/antigravity-ide', '/usr/bin/antigravity-ide');

  const found = candidates.find(candidate => existsSync(candidate));
  return found ? { command: found, prefixArgs: [], extraEnv: {} } : null;
}

// 1. Install or update the base Gemini-chan plugin and hooks first
const pluginInstall = spawnSync(process.execPath, [join(repoRoot, 'scripts', 'install.mjs')], {
  stdio: 'inherit',
  shell: false
});
if (pluginInstall.status !== 0) {
  process.exit(pluginInstall.status ?? 1);
}

// 2. Package VSIX
const vsixPath = packVsix();
console.log('Packaged IDE extension: %s', vsixPath);

// 3. Install into Antigravity IDE without invoking a command shell
const launcher = resolveAntigravityIdeLauncher();
if (!launcher) {
  console.log('Antigravity IDE CLI not found automatically. Install the VSIX manually via:');
  console.log('  antigravity-ide --install-extension "%s" --force', vsixPath);
  process.exit(0);
}

const installEnv = { ...process.env, ...launcher.extraEnv };
delete installEnv.VSCODE_DEV;

const result = spawnSync(
  launcher.command,
  [...launcher.prefixArgs, '--install-extension', vsixPath, '--force'],
  {
    stdio: 'inherit',
    shell: false,
    env: installEnv
  }
);

if (result.status !== 0) {
  process.exit(result.status ?? 1);
}
console.log('Gemini-chan Sidebar installed into Antigravity IDE. Run "Developer: Reload Window" in the IDE to open her panel.');
