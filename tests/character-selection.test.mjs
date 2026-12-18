import assert from 'node:assert/strict';
import { mkdirSync, mkdtempSync, readFileSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { test } from 'node:test';
import { createRoleDuetTracker, resolveDuetFilm } from '../scripts/role-duet.mjs';
import { characterForConversation, resolveCharacter } from '../scripts/character-selection.mjs';
import { readUnifiedConfig, setUnifiedConfig } from '../scripts/runtime-paths.mjs';

test('character strategy follows the scoped model family or the configured fallback in Auto', () => {
  for (const characterMode of ['auto', 'gemini', 'claude']) {
    for (const defaultCharacter of ['gemini', 'claude']) {
      for (const [slug, family] of [
        ['claude-haiku-4-5', 'claude'], ['gemini-4-neon-high', 'gemini'],
        ['gpt-oss-120b-medium'], ['my-claude-x'], ['']
      ]) {
        const observation = { status: slug ? 'value' : 'empty', slug, source: 'invocation' };
        const config = { characterMode, defaultCharacter };
        assert.deepEqual(resolveCharacter(config, observation), characterMode === 'auto'
          ? { id: family ?? defaultCharacter, reason: family ? 'invocation' : 'fallback' }
          : { id: characterMode, reason: 'fixed' });
      }
    }
  }
  assert.deepEqual(resolveCharacter({ defaultCharacter: 'claude' }, {
    status: 'unavailable', slug: 'gemini-old', source: 'selection'
  }), { id: 'claude', reason: 'fallback' });
});

function configFixture(t) {
  const root = mkdtempSync(join(tmpdir(), 'character-config-'));
  t.after(() => rmSync(root, { recursive: true, force: true }));
  return { root, path: join(root, 'unified-config.json') };
}

test('v1 config is read in place and actual writes preserve its preferences and separate skin keys', t => {
  const { path } = configFixture(t);
  const old = { autoMode: false, pinned: 'holo_desk', characterPosition: { x: 22, y: 31 },
    language: 'ja', quotaSelection: 'gemini:weekly', skin: 'pajamas', sfxEnabled: true, revision: 8 };
  const original = JSON.stringify(old);
  writeFileSync(path, original);
  const v1 = readUnifiedConfig(path);
  assert.equal(v1.characterMode, 'auto');
  assert.equal(v1.defaultCharacter, 'gemini');
  assert.equal(v1.claudeSkin, 'auto');
  for (const [key, value] of Object.entries(old)) assert.deepEqual(v1[key], value);
  assert.equal(setUnifiedConfig({ characterMode: 'auto' }, path), true);
  assert.equal(readFileSync(path, 'utf8'), original);

  assert.equal(setUnifiedConfig({ characterMode: 'claude', claudeSkin: 'future-pack' }, path), true);
  assert.equal(setUnifiedConfig({ defaultCharacter: 'claude' }, path), true);
  const v2 = readUnifiedConfig(path);
  assert.deepEqual(v2, { ...v1, characterMode: 'claude', defaultCharacter: 'claude',
    claudeSkin: 'future-pack', revision: 10 });
  const saved = readFileSync(path, 'utf8');
  for (const patch of [{ characterMode: 'Claude-chan' }, { defaultCharacter: ['claude'] },
    { characterMode: 'auto', claudeSkin: '../pajamas' }, { skin: 'default', unknown: true }]) {
    assert.equal(setUnifiedConfig(patch, path), false);
    assert.equal(readFileSync(path, 'utf8'), saved);
  }
  writeFileSync(path, JSON.stringify({ ...v2, characterMode: null, defaultCharacter: '', claudeSkin: {} }));
  assert.deepEqual(readUnifiedConfig(path), { ...v1, revision: 10 });
});

test('fresh and split legacy configs get independent defaults without changing the old task lock', t => {
  const { root, path } = configFixture(t);
  const fresh = readUnifiedConfig(path);
  assert.equal(fresh.characterMode, 'auto');
  assert.equal(fresh.defaultCharacter, 'gemini');
  assert.equal(fresh.skin, 'auto');
  assert.equal(fresh.claudeSkin, 'auto');

  const legacyPath = join(root, 'legacy', 'unified-config.json');
  const legacy = join(root, 'legacy');
  // Give this case its own directory, with only v1 split settings.
  mkdirSync(legacy);
  writeFileSync(join(legacy, 'desktop-settings.json'), JSON.stringify({
    lockAction: true, pinned: 'holo_desk', skin: 'pajamas', language: 'zh-TW'
  }));
  const migrated = readUnifiedConfig(legacyPath);
  assert.equal(migrated.autoMode, false);
  assert.equal(migrated.pinned, 'holo_desk');
  assert.equal(migrated.characterMode, 'auto');
  assert.equal(migrated.defaultCharacter, 'gemini');
  assert.equal(migrated.skin, 'pajamas');
  assert.equal(migrated.claudeSkin, 'auto');
  assert.equal(migrated.language, 'zh-TW');
  const stored = readFileSync(legacyPath, 'utf8');
  assert.deepEqual(readUnifiedConfig(legacyPath), migrated);
  assert.equal(readFileSync(legacyPath, 'utf8'), stored);
});

test('role duet observes a confirmed same-conversation switch and debounces quick switches', () => {
  const observe = createRoleDuetTracker();
  const gemini = { conversationId: 'a', characterMode: 'auto', characterId: 'gemini', characterEvidence: 'hook' };
  const claude = { ...gemini, characterId: 'claude', characterEvidence: 'conversation' };
  assert.equal(observe(gemini, true, 0), undefined);
  assert.deepEqual(observe(claude, true, 100), { scene: 'highfive' });
  assert.equal(observe(claude, true, 200), undefined);
  assert.equal(observe(gemini, true, 250), undefined);
  assert.equal(observe(claude, true, 300), undefined);
  assert.equal(observe({ ...gemini, characterEvidence: 'fallback' }, true, 15_200), undefined);
  assert.deepEqual(observe(gemini, true, 15_400), { scene: 'highfive' });
  assert.equal(observe({ ...claude, conversationId: 'b' }, true, 32_000), undefined);
  assert.equal(observe({ ...gemini, conversationId: 'b', characterEvidence: 'fallback' }, true, 32_100), undefined);
  assert.equal(observe({ ...claude, conversationId: 'b' }, true, 32_200), undefined);
});

test('a confirmed third-party model clears stale duet evidence', () => {
  const observe = createRoleDuetTracker();
  const config = { characterMode: 'auto', defaultCharacter: 'gemini' };
  const show = (model, now) => {
    const { id, reason } = characterForConversation(config, { model, conversationId: 'a' }, null, 'a');
    return observe({ ...config, conversationId: 'a', characterId: id, characterEvidence: reason }, true, now);
  };
  assert.equal(show('claude-sonnet', 0), undefined);
  assert.equal(show('gpt-oss', 1000), undefined);
  assert.equal(show('gemini-4-neon', 2000), undefined);
  assert.deepEqual(show('claude-sonnet', 3000), { scene: 'highfive' });
});

test('role duet only uses explicit fixed-role changes and never queues hidden playback', () => {
  const observe = createRoleDuetTracker();
  const gemini = { characterMode: 'gemini', characterId: 'gemini' };
  const claude = { characterMode: 'claude', characterId: 'claude' };
  assert.equal(observe(gemini, true, 0), undefined);
  assert.equal(observe(claude, false, 100), undefined);
  assert.equal(observe(claude, true, 200), undefined);
  assert.deepEqual(observe({ ...gemini, exhaustedDuetFamilies: 'claude' }, true, 300), { scene: 'highfive' });
  assert.equal(observe({ ...claude, characterMode: 'auto' }, true, 16_000), undefined);
});

test('relief takes priority over highfive and parallel and identifies the outgoing role', () => {
  for (const [first, second] of [['gemini', 'claude'], ['claude', 'gemini']]) {
    const observe = createRoleDuetTracker();
    const opening = { conversationId: 'root', characterMode: 'auto', characterId: first,
      characterEvidence: 'hook', combinedDuets: { parallel: 'parallel.webm' } };
    assert.equal(observe(opening, true, 0), undefined);
    const busy = { ...opening, parallelDuet: '[[ "pair",true ]]' };
    assert.deepEqual(observe(busy, true, 500), { scene: 'parallel', pairKey: 'pair' });
    const exhausted = { ...busy, characterId: second, exhaustedDuetFamilies: first };
    assert.deepEqual(observe(exhausted, true, 1500), { scene: 'relief', departing: first });
    assert.equal(observe(exhausted, true, 1600), undefined);
    assert.equal(observe({ ...busy, exhaustedDuetFamilies: first }, true, 1700), undefined);
    assert.deepEqual(observe(exhausted, true, 20_000), { scene: 'highfive' });
  }
});

test('parallel only uses new relevant root turn pairs and never starts from a window switch', () => {
  const observe = createRoleDuetTracker();
  const opening = { conversationId: 'root', characterMode: 'auto', characterId: 'gemini',
    characterEvidence: 'hook', combinedDuets: { parallel: 'parallel.webm' } };
  assert.equal(observe(opening, true, 0), undefined);
  assert.equal(observe({ ...opening, parallelDuet: '[["pair1",false]]' }, true, 100), undefined);
  const switched = { ...opening, conversationId: 'other', parallelDuet: '[["pair1",true]]' };
  assert.equal(observe(switched, true, 200), undefined);
  assert.equal(observe(switched, true, 300), undefined);
  assert.deepEqual(observe({ ...switched, parallelDuet: '[["pair2",true]]' }, true, 400),
    { scene: 'parallel', pairKey: 'pair2' });
  assert.equal(observe({ ...switched, parallelDuet: '[["pair2",true]]' }, true, 20_000), undefined);
  assert.equal(observe({ ...switched, characterId: 'claude', duetChildConversation: true }, true, 21_000), undefined);
});

test('without a foreground lease, a new overlapping peer can start parallel once', () => {
  const observe = createRoleDuetTracker();
  const first = { conversationId: 'a', characterMode: 'auto', characterId: 'gemini', characterEvidence: 'hook',
    duetInferredConversation: true, duetInferredWork: true, combinedDuets: { parallel: 'parallel.webm' } };
  const key = JSON.stringify(['a', 'turn-a', 'b', 'turn-b']);
  const second = { ...first, conversationId: 'b', characterId: 'claude', parallelDuet: JSON.stringify([[key, true]]) };
  assert.equal(observe(first, true, 0), undefined);
  assert.deepEqual(observe(second, true, 300), { scene: 'parallel', pairKey: key });
  assert.equal(observe({ ...first, parallelDuet: second.parallelDuet }, true, 31_000), undefined);

  const unrelated = createRoleDuetTracker();
  assert.equal(unrelated({ ...first, conversationId: 'unrelated' }, true, 0), undefined);
  assert.equal(unrelated(second, true, 300), undefined);
});

test('reverse relief uses its own clip and falls back to highfive when it is absent', () => {
  const clips = { highfive: 'highfive.webm', relief: 'relief.webm', relief_claude: 'relief_claude.webm' };
  const gemini = { scene: 'relief', departing: 'gemini' };
  const claude = { scene: 'relief', departing: 'claude' };
  assert.deepEqual(resolveDuetFilm(gemini, clips), { scene: 'relief', url: clips.relief });
  assert.deepEqual(resolveDuetFilm(claude, clips), { scene: 'relief', url: clips.relief_claude });
  assert.deepEqual(resolveDuetFilm(claude, { ...clips, relief_claude: undefined }),
    { scene: 'highfive', url: clips.highfive });
  assert.deepEqual(resolveDuetFilm(gemini, { ...clips, relief: undefined }),
    { scene: 'highfive', url: clips.highfive });
});
