export const lowQuotaThreshold = 0.2;
export const emptyQuota = { available: false, windows: {} };
export const quotaRefreshIntervalMs = 15 * 60_000;
export const quotaSnapshotMaxAgeMs = 20 * 60_000;

export const quotaGroups = [
  { name: 'Gemini Models', entries: [
    { id: 'gemini:weekly', key: 'geminiWeekly', bucket: 'gemini-weekly', name: 'Gemini · Weekly', period: 'Weekly limit' },
    { id: 'gemini:5h', key: 'gemini5h', bucket: 'gemini-5h', name: 'Gemini · 5h', period: '5h limit' }
  ] },
  { name: 'Claude and GPT models', entries: [
    { id: 'claude:weekly', key: 'claudeWeekly', bucket: '3p-weekly', name: 'Claude / GPT · Weekly', period: 'Weekly limit' },
    { id: 'claude:5h', key: 'claude5h', bucket: '3p-5h', name: 'Claude / GPT · 5h', period: '5h limit' }
  ] }
];

export const quotaEntries = quotaGroups.flatMap(group => group.entries);
const entriesById = new Map(quotaEntries.map(entry => [entry.id, entry]));
const entriesByBucket = new Map(quotaEntries.map(entry => [entry.bucket, entry]));

export function isQuotaSelection(id) {
  return entriesById.has(id);
}

export function freshQuota(quota, quotaUpdatedAt, now = Date.now()) {
  const age = now - quotaUpdatedAt;
  return quota?.available === true && quota.windows && typeof quota.windows === 'object' &&
    !Array.isArray(quota.windows) && age >= 0 && age < quotaSnapshotMaxAgeMs
    ? { available: true, windows: quota.windows } : emptyQuota;
}

function parseWindow(bucket) {
  if (bucket?.disabled === true) return undefined;
  const fraction = bucket?.remaining_fraction;
  if (!Number.isFinite(fraction) || fraction < 0 || fraction > 1) return undefined;
  const parsed = typeof bucket.reset_time === 'string' ? Date.parse(bucket.reset_time) : NaN;
  return { fraction, resetTime: Number.isFinite(parsed) && parsed > 0 ? new Date(parsed).toISOString() : null };
}

function keepLimitingWindow(windows, entry, bucket) {
  if (!entry) return;
  const window = parseWindow(bucket);
  if (!window) return;
  const previous = windows[entry.key];
  if (!previous || window.fraction < previous.fraction ||
      (window.fraction === previous.fraction && window.resetTime &&
        (!previous.resetTime || window.resetTime < previous.resetTime))) {
    windows[entry.key] = window;
  }
}

export function parseQuota(payload) {
  if (payload?.status !== 'SUCCESS' || payload?.command?.name !== 'usage') return emptyQuota;
  const groups = payload.command.data?.groups;
  const windows = {};
  for (const group of Array.isArray(groups) ? groups : []) {
    for (const bucket of Array.isArray(group?.buckets) ? group.buckets : []) {
      keepLimitingWindow(windows, entriesByBucket.get(bucket?.id), bucket);
    }
  }
  return Object.keys(windows).length > 0 ? { available: true, windows } : emptyQuota;
}

export function quotaPool(quota, id) {
  const entry = entriesById.get(id);
  if (!entry || !quota?.available) return undefined;
  const pool = quota.windows?.[entry.key];
  if (Number.isFinite(pool?.fraction) && pool.fraction >= 0 && pool.fraction <= 1) {
    return { name: entry.name, fraction: pool.fraction, resetTime: pool.resetTime ?? null };
  }
}

export function exhaustedQuotaFamilies(quota, now = Date.now()) {
  if (!quota?.available) return undefined;
  return quotaGroups.map(({ entries }) => entries.some(({ id }) => {
    const pool = quotaPool(quota, id);
    return pool?.fraction === 0 && (pool.resetTime == null || Date.parse(pool.resetTime) > now);
  }) ? entries[0].id.split(':')[0] : undefined).filter(Boolean).join(',');
}

export function boundQuotaTier(quota, quotaSelection) {
  const pool = quotaPool(quota, quotaSelection);
  const fraction = pool?.fraction ?? null;
  if (fraction === null) return { tier: 'normal', low: false, fraction };
  const tier = fraction === 0 ? 'empty' : fraction < 0.1 ? 'critical' : fraction < lowQuotaThreshold ? 'low'
    : fraction <= 0.5 ? 'half' : 'normal';
  return { tier, low: fraction < lowQuotaThreshold, fraction, poolLabel: pool.name };
}

export function quotaSignals(previous, current) {
  const readings = quotaEntries.map(({ id }) => [quotaPool(previous, id), quotaPool(current, id)]);
  return {
    low: readings.some(([, pool]) => pool?.fraction < lowQuotaThreshold),
    reset: readings.some(([before, pool]) => before?.fraction < lowQuotaThreshold && pool?.fraction >= 0.9)
  };
}
