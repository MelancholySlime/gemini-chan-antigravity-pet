import assert from 'node:assert/strict';
import { mkdirSync, mkdtempSync, readFileSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { test } from 'node:test';
import { createActionPlayback } from '../desktop/action-playback.mjs';
import { loadCharacter } from '../desktop/character-loader.mjs';
import { characterPack } from '../desktop/adapters/antigravity.mjs';
import { discoverSkinPacks, resolveActiveSkinId, resolveCharacterAssets } from '../scripts/asset-resolver.mjs';
import { leasedWork } from '../scripts/pose-scheduler.mjs';
import { claimRoutineGreeting } from '../scripts/runtime-paths.mjs';
import { evaluateRoutine, pickRoutineAmbient, resolveSleepEdgeClip } from '../scripts/routine.mjs';
import { createIdleCycle, createSleepEdges } from '../sidecars/gemini_chan/idle.mjs';
import { createConversationBubbles, createDailyGreeting, createEventBubbles, createPetPokes } from '../sidecars/gemini_chan/interactions.mjs';
import { boundQuotaTier } from '../sidecars/gemini_chan/quota.mjs';
import { createQuotePicker, mergeQuotes } from '../sidecars/gemini_chan/quotes.mjs';

const local = (h, m = 0, day = 8) => new Date(2026, 11, day, h, m);
const routineAt = (...args) => evaluateRoutine(local(...args));
const makeActions = (...ids) => ids.map(id => ({ id, video: id + '.webm', idleAmbient: true }));
const newIds = ['morning_stretch', 'noon_wrist_stretch', 'evening_lamp', 'bedtime_blanket',
  'planet_flick', 'pet_nuzzle', 'head_tilt_wait', 'quota_half'];

test('routine tracks local slots, midday, greeting cutoffs and midnight independently', () => {
  for (const [hour, minute, slot, greetingScene, isNoonWindow = false] of [
    [5, 59, 'late_night', null], [6, 0, 'morning', 'morning'], [10, 59, 'morning', 'morning'],
    [11, 0, 'daytime', null], [11, 29, 'daytime', null], [11, 30, 'daytime', null, true],
    [14, 0, 'daytime', null, true], [14, 1, 'daytime', null], [16, 59, 'daytime', null],
    [17, 0, 'evening', null], [21, 59, 'evening', null], [22, 0, 'late_night', 'late_night'],
    [3, 59, 'late_night', 'late_night'], [4, 0, 'late_night', null]
  ]) assert.deepEqual(routineAt(hour, minute), {
    slot, greetingScene, isNoonWindow, localDateKey: '2026-12-08', festival: null,
    greetingDateKey: !greetingScene ? null : hour < 4 ? '2026-12-07' : '2026-12-08'
  });
  assert.equal(routineAt(23, 59).localDateKey, '2026-12-08');
  assert.equal(routineAt(0, 0, 9).localDateKey, '2026-12-09');
  assert.equal(evaluateRoutine(new Date(2027, 0, 1, 0, 5)).greetingDateKey, '2026-12-31');
});

test('routine ambient weights use only the current pool and respect context', () => {
  const assertWeight = (routine, id, weight, flags = {}) => {
    const actions = makeActions(id, 'notes');
    const boundary = weight / (weight + 1);
    const pick = p => pickRoutineAmbient(actions, { routine, ...flags }, () => p)?.id;
    assert.equal(pick(boundary - 0.0001), id);
    assert.equal(pick(boundary + 0.0001), 'notes');
  };
  for (const [hour, minute, weights] of [
    [5, 59, { bedtime_blanket: 2.2 }],
    [6, 0, { morning_stretch: 3.5, coffee: 2 }],
    [11, 30, { noon_wrist_stretch: 3.2 }],
    [14, 0, { noon_wrist_stretch: 3.2 }],
    [14, 1, { noon_wrist_stretch: 1 }],
    [17, 0, { evening_lamp: 3, music: 1.8, reading: 1.5 }],
    [22, 0, { bedtime_blanket: 2.2, evening_lamp: 1.8, spin: 0.2, wave: 0.2 }]
  ]) {
    for (const [id, weight] of Object.entries(weights)) assertWeight(routineAt(hour, minute), id, weight);
  }
  assertWeight(routineAt(15), 'edge_peek', 4, { nearEdge: true });
  assertWeight(routineAt(15), 'quota_half', 3, { quotaTier: 'half' });
  for (const quotaTier of ['low', 'critical', 'empty']) {
    assertWeight(routineAt(15), 'low_quota', 1.5, { quotaTier });
  }
  const pick = (ids, flags = {}) => pickRoutineAmbient(makeActions(...ids), { routine: routineAt(6), ...flags }, () => 0)?.id;
  assert.equal(pick(['edge_peek', 'quota_half', 'pet_nuzzle', 'coffee'], { quotaTier: 'low' }), 'coffee');
  assert.equal(pick(['coffee', 'planet_flick', 'head_tilt_wait'], { lastActionId: 'coffee' }), 'planet_flick');
  assert.equal(pick(['head_tilt_wait']), 'head_tilt_wait');
  assert.equal(pick(['coffee'], { lastActionId: 'coffee', quotaTier: 'half' }), 'coffee');
  assert.equal(pick(['low_quota'], { quotaTier: 'empty', lastActionId: 'low_quota' }), undefined);
  for (const quotaTier of ['half', 'normal', undefined]) {
    assert.equal(pick(['low_quota'], { quotaTier }), undefined);
  }
  assert.equal(pick([]), undefined);
});

test('sleep only transitions on available edges and work wake-ups skip the clip', () => {
  const actions = makeActions('bedtime_blanket', 'morning_stretch', 'wake_peek');
  const availableActionIds = new Set(actions.map(({ id }) => id));
  const get = (prev, next, context = {}) =>
    resolveSleepEdgeClip(prev, next, { routine: routineAt(6), availableActionIds, ...context });
  assert.equal(get('idle', 'sleeping'), 'bedtime_blanket');
  assert.equal(get('sleeping', 'idle'), 'morning_stretch');
  assert.equal(get('sleeping', 'idle', { routine: routineAt(11) }), 'wake_peek');
  assert.equal(get('sleeping', 'idle', { availableActionIds: new Set(['wake_peek']) }), 'wake_peek');
  assert.equal(get('sleeping', 'coding', { hasActiveWork: true }), null);
  assert.equal(get('idle', 'sleeping', { availableActionIds: new Set() }), null);
  assert.equal(get('sleeping', 'sleeping'), null);

  let now = +local(6);
  const work = leasedWork({ state: 'coding', event: 'PreToolUse', updatedAt: now }, now);
  assert.equal(work, 'coding');
  const desktop = createActionPlayback({}, () => now, { actions });
  const sidebar = createSleepEdges();
  const sideOptions = { availableActionIds, routine: routineAt(6) };
  assert.equal(desktop.resolve({ state: 'idle' }), 'idle');
  assert.equal(sidebar('idle', sideOptions), null);
  assert.equal(desktop.resolve({ state: 'sleeping' }), 'bedtime_blanket');
  assert.equal(sidebar('sleeping', sideOptions), 'bedtime_blanket');
  assert.equal(desktop.resolve({ state: 'coding', work }), 'coding');
  assert.equal(sidebar('coding', { ...sideOptions, hasActiveWork: true, eligible: false }), null);
  assert.equal(desktop.oneShotToken, undefined);
  desktop.setLocked(true);
  desktop.select('reading');
  assert.equal(desktop.resolve({ state: 'idle' }), 'reading');
  assert.equal(desktop.resolve({ state: 'sleeping' }), 'reading');
  assert.equal(sidebar('sleeping', { ...sideOptions, eligible: false }), null);
  assert.equal(desktop.oneShotToken, undefined);
});

test('greetings wait for idle, deduplicate across conversations, and renew on the local day', () => {
  const now = +local(6);
  const work = leasedWork({ state: 'coding', updatedAt: now }, now);
  const conversations = createConversationBubbles();
  const offer = (key, routine, flags = {}, delivery) =>
    conversations(key).nextEvent({ state: 'idle', routine, ...flags }, now, true, delivery);
  for (const routine of [routineAt(6), routineAt(23, 59)]) {
    for (const flags of [{ idleEligible: false }, { work }, { state: 'sleeping' }, { autoMode: false }, { recovering: true }]) {
      assert.equal(offer('a', routine, flags), null);
    }
    assert.equal(offer('a', routine, {}, { ready: false }), null);
    assert.deepEqual(offer('a', routine), { id: 'greeting_' + routine.greetingScene });
    assert.equal(offer('b', routine), null);
  }
  assert.equal(offer('b', routineAt(0, 5, 9)), null);
  assert.deepEqual(offer('b', routineAt(6, 0, 9)), { id: 'greeting_morning' });
  assert.deepEqual(offer('b', routineAt(22, 0, 9)), { id: 'greeting_late_night' });
});

test('a temporary greeting claim failure is retried on the same night', () => {
  let attempts = 0;
  const greet = createDailyGreeting(() => ++attempts === 2);
  const offer = (...time) => greet({ state: 'idle', idleEligible: true, routine: routineAt(...time) });
  assert.equal(offer(23, 59), null);
  assert.equal(offer(0, 5, 9)?.id, 'greeting_late_night');
  assert.equal(offer(0, 6, 9), null);
  assert.equal(attempts, 2);
});

test('the daily greeting claim survives recreated dispatchers on each surface', t => {
  const root = mkdtempSync(join(tmpdir(), 'gemini-greeting-'));
  t.after(() => rmSync(root, { recursive: true, force: true }));
  const file = join(root, 'routine-greetings.json');
  const offer = (surface, routine) => {
    const dispatch = createConversationBubbles((day, scene) => claimRoutineGreeting(surface, day, scene, file));
    return dispatch('conversation').nextEvent({ state: 'idle', routine }, +local(6));
  };
  for (const surface of ['desktop', 'sidecar']) {
    assert.equal(offer(surface, routineAt(6))?.id, 'greeting_morning');
    assert.equal(offer(surface, routineAt(6)), null);
    assert.equal(offer(surface, routineAt(23, 59))?.id, 'greeting_late_night');
    assert.equal(offer(surface, routineAt(0, 5, 9)), null);
    assert.equal(offer(surface, routineAt(22, 0, 9))?.id, 'greeting_late_night');
  }
});

test('both surfaces play low-quota reminders once and return to idle between clips', () => {
  const low = boundQuotaTier({ available: true, windows: {
    claude5h: { fraction: 0.19 }, gemini5h: { fraction: 0.9 }
  } }, 'claude:5h');
  assert.equal(low.low, true);
  // Exercise the fallback even when the desktop prefers video ambient actions.
  const actions = [{ id: 'low_quota', idleAmbient: true, oneShot: true }, ...makeActions('morning_stretch')];
  const start = +local(6);
  let now = start;
  const sidebar = createIdleCycle(actions, () => 0);
  const desktop = createActionPlayback({}, () => now, { actions, random: () => 0 });
  const assertBoth = (elapsed, id) => {
    now = start + elapsed;
    assert.equal(sidebar(now, start, true, { quotaTier: low.tier }), id);
    assert.equal(desktop.resolve({ state: 'idle', quotaTier: low.tier }), id);
  };
  assertBoth(0, 'idle');
  assertBoth(5999, 'idle');
  assertBoth(6000, 'low_quota');
  assert.ok(sidebar.clipKey('low_quota'));
  sidebar.finish('low_quota', now);
  assert.ok(desktop.finishOneShot(desktop.oneShotToken));
  assertBoth(6000, 'idle');
  assertBoth(11_999, 'idle');
  assertBoth(12_000, 'morning_stretch');
  sidebar.finish('morning_stretch', now);
  assert.ok(desktop.finishOneShot(desktop.oneShotToken));
  assertBoth(12_000, 'idle');
  assertBoth(18_000, 'low_quota');

  desktop.select('low_quota', { oneShot: true });
  assert.equal(desktop.resolve({ state: 'idle', quotaTier: 'normal' }), 'low_quota');
  assert.ok(desktop.finishOneShot(desktop.oneShotToken));
  assert.equal(desktop.resolve({ state: 'idle', quotaTier: 'normal' }), 'idle');

  const notice = createEventBubbles();
  assert.deepEqual(notice({ state: 'idle', quotaLow: low.low, quotaLabel: low.poolLabel }, now),
    { id: 'low_quota', prefix: low.poolLabel });
});

test('pajamas auto-apply at 22:00 with partial override, manual selection and festival priority', t => {
  const root = mkdtempSync(join(tmpdir(), 'gemini-routine-'));
  t.after(() => rmSync(root, { recursive: true, force: true }));
  const skinDirectory = join(root, 'packs', 'skins');
  const pack = (id, autoTrigger, actions = {}, priority, name) => {
    const directory = join(skinDirectory, id);
    mkdirSync(directory, { recursive: true });
    writeFileSync(join(directory, 'pack.json'), JSON.stringify({ autoTrigger, actions, priority, name }));
    for (const { video } of Object.values(actions)) writeFileSync(join(directory, video), 'fixture');
  };
  const names = { en: 'Starlight Pajamas', zh: '星月睡衣', 'zh-TW': '星月睡衣', ja: '星月パジャマ' };
  pack('pajamas', { routineSlots: ['late_night'], festivals: [] },
    { idle: { video: 'idle.webm' }, sleeping: { video: 'sleeping.webm' } }, 10, names);
  pack('festival', { festivals: ['new_year'] });
  pack('invalid', { routineSlots: ['night'] });
  const packs = discoverSkinPacks(skinDirectory, () => {});
  assert.deepEqual([...packs.keys()], ['festival', 'pajamas']);
  assert.equal(resolveActiveSkinId('auto', { ...routineAt(22), festival: 'new_year' }, packs), 'festival');
  const desktop = loadCharacter({ ...characterPack, customQuotesPath: undefined, skinDirectory }, () => {});
  const catalog = makeActions('idle', 'sleeping', 'petting');
  const resolve = (setting, routine) => resolveCharacterAssets(catalog, {
    framesDir: characterPack.framesDir, target: 'sidecar', packs,
    activeSkinId: resolveActiveSkinId(setting, routine, packs)
  });
  for (const get of [desktop.assetsFor, resolve]) {
    assert.equal(get('auto', routineAt(21, 59)).activeSkinId, 'default');
    const night = get('auto', routineAt(22));
    assert.equal(night.activeSkinId, 'pajamas');
    assert.deepEqual(night.availableSkins.find(skin => skin.id === 'pajamas'),
      { id: 'pajamas', name: names.en, names });
    const video = id => night.actions.find(action => action.id === id).video;
    const skinBase = get === desktop.assetsFor ? 'gemini-skin://gemini/pajamas/' : '/packs/skins/pajamas/';
    assert.equal(video('idle'), skinBase + 'idle.webm');
    assert.equal(video('sleeping'), skinBase + 'sleeping.webm');
    assert.match(video('petting'), /\/assets\/videos\/petting\.webm$/);
    assert.equal(get('default', routineAt(22)).activeSkinId, 'default');
    assert.equal(get('pajamas', routineAt(12)).activeSkinId, 'pajamas');
    assert.equal(get('auto', routineAt(6)).activeSkinId, 'default');
  }
});

test('all eight released actions and greetings have four-language copy', () => {
  const read = name => JSON.parse(readFileSync(new URL('../sidecars/gemini_chan/' + name, import.meta.url), 'utf8'));
  const live = read('actions.json').map(({ id }) => id);
  for (const suffix of ['', '-zh', '-zh-TW', '-ja']) {
    const book = read('quotes' + suffix + '.json');
    const pick = createQuotePicker(mergeQuotes(live, book), () => 0);
    for (const id of newIds) {
      assert.ok(live.includes(id), id);
      assert.ok(book.states[id].length >= 2);
      assert.ok(book.states[id].includes(pick(id)));
    }
    for (const scene of ['morning', 'late_night']) assert.ok(book.greetings[scene].includes(pick('greeting_' + scene)));
  }
  const ids = new Set(['pet_nuzzle']);
  assert.equal(createPetPokes(() => 0).react('idle', 0, 'en', new Set()).id, 'petting');
  assert.equal(createPetPokes(() => 0).react('idle', 0, 'en', ids).id, 'pet_nuzzle');
  assert.equal(createPetPokes(() => 0.9).react('idle', 0, 'en', ids).id, 'petting');
  assert.equal(createPetPokes(() => 0).react('coding', 0, 'en', ids).id, 'sweat');
  const bubbles = createEventBubbles();
  assert.equal(bubbles({ state: 'idle', quotaTier: 'normal' }, 0), null);
  assert.deepEqual(bubbles({ state: 'idle', quotaTier: 'half', quotaLabel: 'Gemini', availableActionIds: new Set(['quota_half']) }, 100),
    { id: 'quota_half', prefix: 'Gemini' });
});
