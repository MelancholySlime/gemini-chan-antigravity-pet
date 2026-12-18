import { spawn, execFile } from 'node:child_process';
import { createInterface } from 'node:readline';
import { join } from 'node:path';
import { watchMacFocus } from './mac-focus.mjs';

// Keep one reader alive. Avoid polling titles or spawning PowerShell on every tick.
const windowsReader = `
$ErrorActionPreference = "Stop"
Add-Type -Name Foreground -Namespace Pet -MemberDefinition @'
[System.Runtime.InteropServices.DllImport("user32.dll")]
public static extern System.IntPtr GetForegroundWindow();
[System.Runtime.InteropServices.DllImport("user32.dll")]
public static extern uint GetWindowThreadProcessId(System.IntPtr hwnd, out uint processId);
'@
$parent = Get-Process -Id ${process.pid}
$last = $null
while (!$parent.HasExited) {
  $window = [Pet.Foreground]::GetForegroundWindow()
  [uint32]$ownerId = 0
  [void][Pet.Foreground]::GetWindowThreadProcessId($window, [ref]$ownerId)
  $active = $ownerId -ne 0 -and (Get-Process -Id $ownerId -ErrorAction SilentlyContinue).ProcessName -eq "Antigravity"
  if ($last -ne $active) { [Console]::WriteLine([int]$active); $last = $active }
  Start-Sleep -Milliseconds 180
}`;

// null means the host cannot report focus. Restore normal window stacking.
export function watchHostFocus(change, report, platform = process.platform, launch = spawn, query = execFile, env = process.env) {
  if (platform === 'darwin') return watchMacFocus(change, report);
  const win = platform === 'win32';
  if (!win && (platform !== 'linux' || !env.DISPLAY || (env.XDG_SESSION_TYPE === 'wayland' || env.WAYLAND_DISPLAY))) {
    change(null);
    return () => {};
  }
  const command = win ? join(env.SystemRoot || 'C:\\Windows', 'System32', 'WindowsPowerShell', 'v1.0', 'powershell.exe') : 'xprop';
  const args = win ? ['-NoProfile', '-NonInteractive', '-Command', windowsReader] : ['-root', '-spy', '_NET_ACTIVE_WINDOW'];
  const child = launch(command, args, { windowsHide: true, stdio: ['ignore', 'pipe', 'ignore'] });
  let stopped = false, revision = 0;
  const deadline = setTimeout(() => stop(true), 8000);
  function stop(failed = false) {
    if (stopped) return;
    stopped = true;
    clearTimeout(deadline);
    child.kill();
    if (failed) {
      report('Focus unavailable. Using normal window stacking.');
      change(null);
    }
  }
  child.once('error', () => stop(true));
  child.once('close', () => stop(true));
  createInterface({ input: child.stdout }).on('line', line => {
    if (stopped) return;
    clearTimeout(deadline);
    if (win) {
      if (/^[01]$/.test(line)) change(line === '1');
      else stop(true);
      return;
    }
    const id = line.match(/\b0x[\da-f]+\b/i)?.[0];
    if (!id) return stop(true);
    const current = ++revision;
    if (!Number(id)) return change(false);
    query('xprop', ['-id', id, 'WM_CLASS'], { timeout: 1500 }, (error, value) => {
      if (!stopped && current === revision) change(!error && /"antigravity"/i.test(value));
    });
  });
  return () => stop();
}
