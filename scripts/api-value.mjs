import { readdirSync, readFileSync } from 'node:fs';
import { join } from 'node:path';
import { transcriptFiles, mergeSteps } from './transcripts.mjs';

// Standard interactive text API rates in USD per million tokens, checked 2026-12-17.
// https://ai.google.dev/gemini-api/docs/pricing
// https://platform.claude.com/docs/en/about-claude/pricing
// Cache writes use the default 5-minute Claude / standard Gemini rate.
const modelRates = new Map(Object.entries({
  'gemini-4-carbon': { input: 4, read: 0.2, write: 4, output: 20 },
  'gemini-4-neon': { input: 3, read: 0.15, write: 3, output: 15 },
  'gemini-4-hydrogen': { input: 1.5, read: 0.075, write: 1.5, output: 7.5 },
  'gemini-3.1-flash-lite': { input: 0.25, read: 0.025, write: 0.25, output: 1.5 },
  'claude-opus-4': { input: 15, read: 1.5, write: 18.75, output: 75 },
  'claude-opus-4-6': { input: 5, read: 0.5, write: 6.25, output: 25 },
  'claude-sonnet-4': { input: 3, read: 0.3, write: 3.75, output: 15 },
  'claude-sonnet-4-5': { input: 3, read: 0.3, write: 3.75, output: 15 },
  'claude-sonnet-4-6': { input: 3, read: 0.3, write: 3.75, output: 15 },
  'claude-haiku-4-5': { input: 1, read: 0.1, write: 1.25, output: 5 },
  'claude-opus-5-5': { input: 4, read: 0.2, write: 5, output: 20 },
  'claude-sonnet-5-5': { input: 2, read: 0.1, write: 2.5, output: 10 }
}));

const count = value => Number.isSafeInteger(value) && value > 0 ? value : 0;

export function summarizeApiValue(steps, normalizeModel, family) {
  let uncachedTokens = 0, readTokens = 0, writeTokens = 0, outputTokens = 0;
  let pricedCalls = 0, unpricedCalls = 0;
  let cost = 0, readCost = 0, savings = 0;
  for (const step of steps) {
    // A checkpoint describes the window change. Planner rows carry recorded model usage.
    if (step.type !== 'PLANNER_RESPONSE') continue;
    const slug = normalizeModel(step.model);
    if (family && !matchesPoolFamily(slug, family)) continue;
    const input = count(step.input_tokens);
    const read = count(step.cache_read_tokens);
    const write = count(step.cache_creation_input_tokens ?? step.cache_write_tokens);
    const output = count(step.output_tokens);
    if (!(input + read + write + output)) continue;
    uncachedTokens += input;
    readTokens += read;
    writeTokens += write;
    outputTokens += output;
    const model = slug.replace(/-(?:tiered-)?(?:tiered|minimal|(?:extra-|x)?(?:low|high)|medium|max|none)$/, '');
    const rate = modelRates.get(model);
    if (!rate) {
      unpricedCalls++;
      continue;
    }
    pricedCalls++;
    cost += input * rate.input + read * rate.read + write * rate.write + output * rate.output;
    readCost += read * rate.read;
    savings += read * (rate.input - rate.read);
  }

  if (!pricedCalls && !unpricedCalls) return family ? emptyCycleSummary : null;
  const inputTokens = uncachedTokens + readTokens + writeTokens;
  return {
    uncachedTokens, readTokens, writeTokens, outputTokens,
    totalTokens: inputTokens + outputTokens,
    hitRate: inputTokens ? readTokens / inputTokens : null,
    costUsd: pricedCalls ? cost / 1_000_000 : null,
    cacheReadUsd: pricedCalls ? readCost / 1_000_000 : null,
    fullInputUsd: pricedCalls ? (cost + savings) / 1_000_000 : null,
    savingsUsd: pricedCalls ? savings / 1_000_000 : null,
    unpricedCalls
  };
}

const fiveHourMs = 5 * 3_600_000;
const weeklyMs = 7 * 86_400_000;
const scanGraceMs = 60_000;
const validConversationId = /^[A-Za-z0-9._-]+$/;

const emptyCycleSummary = {
  uncachedTokens: 0, readTokens: 0, writeTokens: 0, outputTokens: 0,
  totalTokens: 0, hitRate: null,
  costUsd: 0, cacheReadUsd: 0, fullInputUsd: 0, savingsUsd: 0,
  unpricedCalls: 0
};

export function poolCycleWindow(quotaSelection, pool, now = Date.now()) {
  if (typeof quotaSelection !== 'string' || typeof pool?.resetTime !== 'string') return null;
  const endMs = Date.parse(pool.resetTime);
  if (!Number.isFinite(endMs) || endMs <= now) return null;
  const durationMs = quotaSelection.endsWith(':weekly') ? weeklyMs
    : quotaSelection.endsWith(':5h') ? fiveHourMs : 0;
  if (!durationMs) return null;
  const family = quotaSelection.startsWith('claude:') ? 'claude'
    : quotaSelection.startsWith('gemini:') ? 'gemini' : '';
  if (!family) return null;
  return {
    id: quotaSelection,
    name: pool.name ?? quotaSelection,
    family,
    startMs: endMs - durationMs,
    endMs,
    resetTime: pool.resetTime
  };
}

export function matchesPoolFamily(model, family) {
  if (family === 'gemini') return model.startsWith('gemini-');
  if (family === 'claude') return model.startsWith('claude-') || model.startsWith('gpt-');
  return false;
}

function usageFiles(brain, id) {
  const files = transcriptFiles(brain, id);
  const mtimeMs = Math.max(...files.map(file => file?.info.mtimeMs ?? -Infinity));
  if (mtimeMs === -Infinity) return null;
  return { path: join(brain, id), files, mtimeMs };
}

function parseUsageRecords(text, normalizeModel) {
  const records = [];
  for (const line of text.split('\n')) {
    if (!line || !line.includes('PLANNER_RESPONSE')) continue;
    let step;
    try { step = JSON.parse(line); } catch { continue; }
    if (step?.type !== 'PLANNER_RESPONSE' || typeof step.created_at !== 'string') continue;
    const ts = Date.parse(step.created_at);
    if (!Number.isFinite(ts)) continue;
    const input = count(step.input_tokens);
    const read = count(step.cache_read_tokens);
    const write = count(step.cache_creation_input_tokens ?? step.cache_write_tokens);
    const output = count(step.output_tokens);
    if (!(input + read + write + output)) continue;
    records.push({
      ts, step_index: step.step_index, created_at: step.created_at,
      step: {
        type: 'PLANNER_RESPONSE',
        model: normalizeModel(step.model),
        input_tokens: input,
        cache_read_tokens: read,
        cache_write_tokens: write,
        output_tokens: output
      }
    });
  }
  return records;
}

export function createCycleApiValueReader({ findBrains, normalizeModel, scanMs = 15_000 }) {
  const fileCache = new Map();
  let version = 0;
  let lastScanAt = -Infinity;
  let lastBrainsKey = '';
  let lastActiveKey = '';
  let lastResult = null;

  function loadFile(file) {
    const key = file.files.map(part => part ? part.info.mtimeMs + ':' + part.info.size : '').join('|');
    const cached = fileCache.get(file.path);
    if (cached?.key === key) return cached;
    try {
      const [full, compact] = file.files;
      const readUsage = part => part ? parseUsageRecords(readFileSync(part.path, 'utf8'), normalizeModel) : [];
      const records = mergeSteps(readUsage(full), readUsage(compact), compact?.info.mtimeMs < full?.info.mtimeMs);
      const entry = { key, records };
      fileCache.set(file.path, entry);
      version++;
      return entry;
    } catch {
      return cached ?? null;
    }
  }

  function scan(brains, now) {
    const cutoff = now - weeklyMs - scanGraceMs;
    const seen = new Set();
    for (const brain of brains) {
      let dirs;
      try { dirs = readdirSync(brain, { withFileTypes: true }); } catch { continue; }
      for (const dir of dirs) {
        if (!dir.isDirectory() || !validConversationId.test(dir.name)) continue;
        const file = usageFiles(brain, dir.name);
        if (!file || file.mtimeMs < cutoff) continue;
        seen.add(file.path);
        loadFile(file);
      }
    }
    for (const cachedPath of fileCache.keys()) {
      if (!seen.has(cachedPath)) {
        fileCache.delete(cachedPath);
        version++;
      }
    }
    lastScanAt = now;
  }

  function refreshActive(brains, conversationId) {
    if (!conversationId || !validConversationId.test(conversationId)) return;
    for (const brain of brains) {
      const file = usageFiles(brain, conversationId);
      if (file) {
        loadFile(file);
        return;
      }
    }
  }

  function read(quotaSelection, pool, now = Date.now(), activeConversationId, activeEtag) {
    const window = poolCycleWindow(quotaSelection, pool, now);
    if (!window) return null;
    const brains = findBrains();
    const brainsKey = JSON.stringify(brains);
    if (brainsKey !== lastBrainsKey || now < lastScanAt || now - lastScanAt >= scanMs) {
      lastBrainsKey = brainsKey;
      scan(brains, now);
    }
    const activeKey = activeConversationId ? `${activeConversationId}:${activeEtag ?? ''}` : '';
    if (activeKey && activeKey !== lastActiveKey) {
      lastActiveKey = activeKey;
      refreshActive(brains, activeConversationId);
    }
    const resultKey = `${version}:${window.id}:${window.resetTime}`;
    if (lastResult?.key === resultKey) return lastResult.value;

    const matched = [];
    let conversations = 0;
    for (const { records } of fileCache.values()) {
      let hit = false;
      for (const { ts, step } of records) {
        if (ts >= window.startMs && ts < window.endMs && matchesPoolFamily(step.model, window.family)) {
          matched.push(step);
          hit = true;
        }
      }
      if (hit) conversations++;
    }
    const summary = matched.length ? summarizeApiValue(matched, m => m) : emptyCycleSummary;
    const value = { ...summary, id: window.id, name: window.name, resetTime: window.resetTime, conversations };
    lastResult = { key: resultKey, value };
    return value;
  }

  return { read };
}
