import assert from 'node:assert/strict';
import { linkSync, mkdirSync, mkdtempSync, readFileSync, realpathSync, rmSync, symlinkSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { dirname, join } from 'node:path';
import { test } from 'node:test';
import { pathToFileURL } from 'node:url';
import { createPoseScheduler, workRotation } from '../scripts/pose-scheduler.mjs';
import { compileActions, getCharacter, validateCharacterCatalog } from '../scripts/character-registry.mjs';
import { discoverSkinPacks, discoverSkinPacksByCharacter, resolveActiveSkinId, resolveCharacterAssets } from '../scripts/asset-resolver.mjs';

const catalog = JSON.parse(readFileSync(new URL('../sidecars/gemini_chan/actions.json', import.meta.url), 'utf8'));
const claude = getCharacter('claude');
const expectedFallback = {
  reset_hype: 'done', sweat: 'running', music: 'idle', waiting: 'idle', magic: 'done',
  spin: 'wave', wrench: 'running', notes: 'thinking', brainstorm: 'thinking', dangling: 'idle',
  eat_tokens: 'coffee', edge_peek: 'wave', holo_desk: 'coding', holo_panels: 'searching',
  pout_turn: 'proud', morning_stretch: 'wave', noon_wrist_stretch: 'wave', evening_lamp: 'done',
  bedtime_blanket: 'sleeping', planet_flick: 'running', pet_nuzzle: 'petting', head_tilt_wait: 'idle',
  quota_half: 'idle'
};

test('the 14 Claude media and 23 fallbacks cover all 37 logical actions without borrowing timing or sprites', () => {
  validateCharacterCatalog(catalog);
  assert.throws(() => validateCharacterCatalog(catalog.slice(1)), /shipped catalog/);
  assert.throws(() => validateCharacterCatalog([...catalog, catalog[0]]), /shipped catalog/);
  assert.throws(() => getCharacter('constructor'), /Unknown character/);
  assert.deepEqual(claude.actionFallback, expectedFallback);
  const plan = compileActions(catalog, claude);
  assert.equal(plan.length, 37);
  assert.equal(new Set(plan.map(action => action.mediaId)).size, 14);
  for (const [index, { frames, video, spriteSheet, frameMs, playbackRate, ...logical }] of catalog.entries()) {
    const mediaId = expectedFallback[logical.id] ?? logical.id;
    assert.deepEqual(plan[index], { ...logical, mediaId, frames: [mediaId + '_01.png', mediaId + '_02.png'],
      video: mediaId + '.webm', frameMs: 450, playbackRate: 1 });
  }
  assert.deepEqual(compileActions(catalog, getCharacter('gemini')), catalog.map(a => ({ ...a, mediaId: a.id })));
  const warnings = [];
  const [extension] = compileActions([{ id: 'constructor', spriteSheet: {}, frames: ['wrong.png'] }],
    claude, message => warnings.push(message));
  assert.equal(extension.mediaId, 'idle');
  assert.equal(extension.spriteSheet, undefined);
  assert.equal(warnings.length, 1);
});

function fixture(t) {
  const root = mkdtempSync(join(tmpdir(), 'character-assets-'));
  t.after(() => rmSync(root, { recursive: true, force: true }));
  const assetRoot = join(root, 'assets');
  function write(path, data = 'neutral test media: ' + path) {
    mkdirSync(dirname(path), { recursive: true });
    writeFileSync(path, data);
    return path;
  }
  function asset(relative) {
    return write(join(assetRoot, relative));
  }
  function skin(directory, id, manifest, files) {
    const path = join(root, directory, 'skins', id);
    write(join(path, 'pack.json'), JSON.stringify(manifest));
    for (const name of files) write(join(path, name));
  }
  return { root, assetRoot, asset, skin };
}

test('skin buckets isolate legacy, same-ID packs and a Claude core override on each surface', t => {
  const { root, assetRoot, asset, skin } = fixture(t);
  asset('states/idle_01.png');
  const coding = asset('characters/claude/states/coding_02.png');
  const wave = asset('characters/claude/states/wave_01.png');
  asset('characters/claude/states/idle_01.png');
  asset('characters/claude/videos/coding.webm');
  for (const id of ['coding_laptop', 'running_console', 'running_progress']) asset('characters/claude/videos/' + id + '.webm');
  const manifest = { period: 'late_night', actions: { idle: { frames: ['night.png'] } } };
  skin('bundled', 'pajamas', manifest, ['night.png']);
  skin('bundled', 'shared', { ...manifest, name: 'Legacy' }, ['night.png']);
  skin('user', 'shared', { ...manifest, name: 'Claude pack', characterId: 'claude', actions: {
    coding: { frames: ['note.png'] }, running: { frames: ['note.png'] }, holo_desk: { frames: ['unused.png'] }
  } }, ['note.png', 'unused.png']);
  skin('user', 'invalid', { ...manifest, characterId: null }, ['night.png']);
  const dirs = ['bundled', 'user'].map(dir => join(root, dir, 'skins'));
  const warnings = [];
  const packs = discoverSkinPacksByCharacter(dirs, message => warnings.push(message));
  assert.equal(discoverSkinPacks(dirs, () => {}).get('shared').name, 'Legacy');
  assert.equal(packs.get('claude').get('shared').name, 'Claude pack');
  assert.equal(packs.get('claude').has('invalid'), false);
  assert.equal(packs.get('gemini').has('invalid'), false);
  assert.equal(warnings.length, 2);
  const night = { localDateKey: '2026-12-16', slot: 'late_night' };
  assert.equal(resolveActiveSkinId('auto', night, packs.get('claude')), 'shared');
  assert.equal(resolveActiveSkinId('pajamas', night, packs.get('claude')), 'default');

  for (const target of ['sidecar', 'desktop']) {
    const options = { characterId: 'claude', target, assetRoot };
    const result = resolveCharacterAssets(catalog, {
      ...options, packs: packs.get('claude'), activeSkinId: 'shared'
    });
    const skinUrl = target === 'desktop' ? 'gemini-skin://claude/shared/note.png'
      : '/packs/skins/claude/shared/note.png';
    const builtIn = (path, filename) => target === 'desktop' ? pathToFileURL(realpathSync(path)).href
      : '/assets/characters/claude/states/' + filename;
    const holo = result.actions.find(action => action.id === 'holo_desk');
    assert.equal(result.characterId, 'claude');
    assert.deepEqual(holo.frames, [skinUrl]);
    assert.equal(result.variants.length, 0);
    const rotation = workRotation('claude', [...result.actions, ...result.variants]);
    assert.deepEqual(rotation.pool('wrench'), ['wrench']);
    assert.equal(rotation.media('wrench'), skinUrl);
    assert.deepEqual(rotation.pool('coding'), ['coding']);
    assert.deepEqual(holo.baseFrames, [builtIn(coding, 'coding_02.png')]);
    assert.equal(holo.video, undefined);
    assert.deepEqual(result.actions.find(action => action.id === 'spin').frames, [builtIn(wave, 'wave_01.png')]);
    assert.equal([...result.staticRoutes.keys()].some(route => route.endsWith('/unused.png')), false);
    const isolated = resolveCharacterAssets(catalog, { ...options, packs: packs.get('gemini'), activeSkinId: 'shared' });
    assert.equal(isolated.activeSkinId, 'default');
    assert.deepEqual(isolated.availableSkins.map(skin => skin.id), ['default']);
    assert.match(isolated.actions.find(action => action.id === 'holo_desk').video, /claude\/videos\/coding\.webm$/);
  }
});

test('bundled Claude media accepts hard links and numeric skin names stay in the URL path', t => {
  const { root, assetRoot, asset, skin } = fixture(t);
  const idle = asset('characters/claude/states/idle_01.png');
  linkSync(idle, join(root, 'copy.png'));
  assert.ok(resolveCharacterAssets(catalog, { assetRoot, target: 'desktop', characterId: 'claude' }).fallbackFrame);
  skin('user', '123', { name: 'Night', period: 'late_night', actions: { idle: { frames: ['night.png'] } } }, ['night.png']);
  const packs = discoverSkinPacks([join(root, 'user', 'skins')]);
  const result = resolveCharacterAssets(catalog, { assetRoot, target: 'desktop', characterId: 'gemini',
    packs, activeSkinId: '123' });
  const url = result.actions.find(action => action.id === 'idle').frames[0];
  assert.equal(url, 'gemini-skin://gemini/123/night.png');
  assert.ok(result.staticRoutes.has(url));
});

test('absent Claude media never routes to Gemini, and Claude idle B is a valid fallback', t => {
  const { assetRoot, asset } = fixture(t);
  const gemini = asset('states/idle_01.png');
  const options = { characterId: 'claude', assetRoot, target: 'sidecar' };
  const empty = resolveCharacterAssets(catalog, options);
  assert.equal(empty.fallbackFrame, null);
  assert.equal(empty.staticRoutes.size, 0);
  assert.equal(empty.actions.length, 37);
  assert.ok(empty.actions.every(action => !action.video && action.frames.length === 0));
  const idleB = asset('characters/claude/states/idle_02.png');
  if (process.platform !== 'win32') {
    symlinkSync(gemini, join(dirname(idleB), 'idle_01.png'));
  }
  const fallback = resolveCharacterAssets(catalog, options);
  assert.equal(fallback.fallbackFrame, '/assets/characters/claude/states/idle_02.png');
  assert.ok(fallback.actions.every(action => action.frames.every(frame => frame === fallback.fallbackFrame)));
  assert.deepEqual([...fallback.staticRoutes.keys()], [fallback.fallbackFrame]);
});

test('role variants are optional, deduplicate resolved videos, and persist across short work turns', t => {
  const { assetRoot, asset } = fixture(t);
  asset('states/idle_01.png');
  asset('videos/coding.webm');
  asset('videos/holo_desk.webm');
  asset('videos/coding_laptop.webm');
  asset('characters/claude/states/idle_01.png');
  for (const id of ['coding', 'coding_laptop', 'coding_glasses', 'running_progress', 'running_console']) {
    asset('characters/claude/videos/' + id + '.webm');
  }
  for (const id of ['gemini', 'claude']) {
    const { actions, variants } = resolveCharacterAssets(catalog, { assetRoot, characterId: id, target: 'sidecar' });
    assert.equal(actions.length, 37);
    assert.ok(variants.find(action => action.id === 'coding_laptop'));
    assert.equal(variants.some(action => action.id === 'reading_scroll'), false);
    const rotation = workRotation(id, [...actions, ...variants]);
    const sequence = createPoseScheduler();
    const at = (state, ms) => sequence(state, ms, { rotation });
    const second = id === 'claude' ? 'coding_laptop' : 'holo_desk';
    const third = id === 'claude' ? 'coding_glasses' : 'coding_laptop';
    assert.equal(at('coding', 0), 'coding');
    assert.equal(at('done', 1800), 'done');
    assert.equal(at('coding', 2400), second);
    assert.equal(at('coding', 7399), second);
    assert.equal(at('coding', 7400), third);
    assert.equal(at('error', 8400), 'error');
    if (id === 'claude') {
      assert.equal(at('wrench', 9000), 'running_progress');
      assert.equal(at('wrench', 14000), 'running_console');
      assert.equal(actions.find(action => action.id === 'quota_half').mediaId, 'idle');
    }
  }
  const rotation = workRotation('gemini', [
    { id: 'coding', video: '/same.webm' },
    { id: 'holo_desk', video: '/same.webm' },
    { id: 'coding_laptop', video: '/new.webm' }
  ]);
  assert.deepEqual(rotation.pool('holo_desk'), ['coding', 'coding_laptop']);
});

test('Gemini keeps a distinct pose between an original clip and one derived from it', () => {
  const ids = ['reading', 'reading_scroll', 'holo_panels', 'notes', 'coding', 'holo_desk', 'coding_laptop'];
  const rotation = workRotation('gemini', ids.map(id => ({ id, video: id + '.webm' })));
  for (const phase of ['reading', 'coding']) {
    const schedule = createPoseScheduler();
    const played = Array.from({ length: 9 }, (_, i) => schedule(phase, i * 5000, { rotation }));
    assert.equal(new Set(played).size, 4);
    assert.ok(played.slice(1).every((id, i) => rotation.source(id) !== rotation.source(played[i])));
  }
});
