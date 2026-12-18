import { spawn } from 'node:child_process';
import { createInterface } from 'node:readline';

// Keep one AppKit reader alive. Only a boolean leaves the helper, never window titles.
const observer = `
ObjC.import('AppKit');
ObjC.import('unistd');
const workspace = $.NSWorkspace.sharedWorkspace;
const output = $.NSFileHandle.fileHandleWithStandardOutput;
let previous;
while ($.getppid() === PARENT_PID) {
  const active = ObjC.unwrap(workspace.frontmostApplication.bundleIdentifier) === 'com.google.antigravity';
  if (active !== previous) {
    output.writeData($(active ? '1\\n' : '0\\n').dataUsingEncoding($.NSUTF8StringEncoding));
    previous = active;
  }
  $.NSRunLoop.currentRunLoop.runUntilDate($.NSDate.dateWithTimeIntervalSinceNow(0.15));
}
`;

export function watchMacFocus(onChange, onError, launch = spawn) {
  let stopped = false, child, retry;
  function start() {
    child = launch('/usr/bin/osascript', ['-l', 'JavaScript', '-e', observer.replace('PARENT_PID', String(process.pid))],
      { stdio: ['ignore', 'pipe', 'pipe'] });
    child.stderr.on('data', data => onError(String(data)));
    child.on('error', onError);
    createInterface({ input: child.stdout }).on('line', line => {
      if (!stopped) onChange(line === '1');
    });
    child.once('close', () => {
      if (stopped) return;
      onChange(false);
      retry = setTimeout(start, 5000);
    });
  }
  start();
  return () => {
    stopped = true;
    clearTimeout(retry);
    child.kill();
  };
}
