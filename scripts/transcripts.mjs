import { statSync } from 'node:fs';
import { join } from 'node:path';

function stat(path) {
  try { return statSync(path, { throwIfNoEntry: false }); } catch { return undefined; }
}

export function transcriptFiles(brain, id) {
  const logs = join(brain, id, '.system_generated', 'logs');
  return ['transcript_full.jsonl', 'transcript.jsonl'].map(name => {
    const path = join(logs, name);
    const info = stat(path);
    return info?.isFile() ? { path, info } : null;
  });
}

function stepKey(step) {
  if (Number.isSafeInteger(step.step_index)) return `index:${step.step_index}`;
  return `row:${step.type}:${step.created_at ?? ''}:${JSON.stringify(step)}`;
}

export function mergeSteps(full, compact, compactIsOlder) {
  if (!full.length) return compact;
  if (!compact.length) return full;

  const positions = new Map(full.map((step, index) => [stepKey(step), index]));
  let anchor = compact.length - 1;
  while (anchor >= 0 && !positions.has(stepKey(compact[anchor]))) anchor--;
  const last = full.at(-1);
  const tail = compact.slice(anchor + 1).filter(step => {
    if (Number.isSafeInteger(last.step_index) && Number.isSafeInteger(step.step_index)) {
      return step.step_index > last.step_index;
    }
    if (last.created_at && step.created_at) return step.created_at > last.created_at;
    return !compactIsOlder;
  });
  if (anchor >= 0 && positions.get(stepKey(compact[anchor])) === full.length - 1 && !compactIsOlder) {
    return [...full.slice(0, -1), { ...last, ...compact[anchor] }, ...tail];
  }
  return tail.length ? [...full, ...tail] : full;
}
