import { realpathSync } from 'node:fs';
import { fileURLToPath } from 'node:url';
import { createDesktopController } from './desktop-pet.mjs';
import { desktopMask, readUnifiedConfig, setUnifiedConfig, toggleDesktopMask, unifiedConfigPath } from './runtime-paths.mjs';

const validActions = new Set(['start', 'stop', 'toggle', 'status']);
const usage = 'Usage: node scripts/start-desktop.mjs [start|stop|toggle|status] [--json]';

export function parseDesktopCliArgs(argv = process.argv.slice(2)) {
  let action, json = false, help = false;
  for (const arg of argv) {
    if (arg === '-h' || arg === '--help') help = true;
    else if (arg === '--json') json = true;
    else if (!action && validActions.has(arg)) action = arg;
    else throw new Error(`Unknown argument: ${arg}\n${usage}`);
  }
  return { action: action ?? 'start', json, help };
}

export async function runDesktopCli(argv = process.argv.slice(2), {
  desktopDir = fileURLToPath(new URL('../desktop/', import.meta.url)),
  configPath = unifiedConfigPath, controller = createDesktopController(desktopDir),
  stdout = process.stdout, stderr = process.stderr
} = {}) {
  let parsed;
  try { parsed = parseDesktopCliArgs(argv); }
  catch (error) { stderr.write(error.message + '\n'); return 2; }
  if (parsed.help) { stdout.write(usage + '\n'); return 0; }

  if (parsed.action === 'start' || (parsed.action === 'toggle' && !controller.status().running)) {
    if (!desktopMask(readUnifiedConfig(configPath))) {
      toggleDesktopMask(configPath);
      if (!desktopMask(readUnifiedConfig(configPath))) setUnifiedConfig({ showPet: true }, configPath);
    }
  }
  const result = parsed.action === 'status' ? controller.status()
    : parsed.action === 'start' ? await controller.ensureRunning()
      : parsed.action === 'stop' ? await controller.ensureStopped() : await controller.toggle();

  if (parsed.json) stdout.write(JSON.stringify(result) + '\n');
  else if (!result.available && result.setupCommand) stderr.write(`Electron is not installed yet. Run:\n  ${result.setupCommand}\n`);
  else if (result.hint) stderr.write(result.hint + '\n');
  else stdout.write(result.running ? 'Gemini-chan desktop pet is running.\n' : 'Gemini-chan desktop pet is stopped.\n');

  return parsed.action === 'start' ? (result.running ? 0 : 1)
    : parsed.action === 'stop' ? (result.running ? 1 : 0)
      : parsed.action === 'toggle' ? (result.available && !result.hint ? 0 : 1) : 0;
}

try {
  if (process.argv[1] && realpathSync(process.argv[1]) === realpathSync(fileURLToPath(import.meta.url))) {
    process.exitCode = await runDesktopCli();
  }
} catch {}
