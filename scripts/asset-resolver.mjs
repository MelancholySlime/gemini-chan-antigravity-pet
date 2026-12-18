import { closeSync, constants, fstatSync, lstatSync, openSync, readSync, readdirSync, realpathSync, statSync } from 'node:fs';
import { basename, dirname, join } from 'node:path';
import { fileURLToPath, pathToFileURL } from 'node:url';
import { characterIds, isCharacterId } from './character-selection.mjs';
import { characterAssetRoot, compileActions, getCharacter, workVariants } from './character-registry.mjs';
import { evaluateRoutine } from './routine.mjs';
import { isSkinSelection, skinPacksDir } from './runtime-paths.mjs';
import { languages } from '../sidecars/gemini_chan/i18n.mjs';

export const bundledSkinPacksDir = fileURLToPath(new URL('../assets/skins', import.meta.url));

const manifestLimit = 64n * 1024n;
const mediaLimit = 32n * 1024n * 1024n;
const skinFilePattern = /^[a-z0-9_-]+\.(?:webm|png)$/;
const framePattern = /^[\w-]+\.png$/i;
const videoPattern = /^[\w-]+\.webm$/i;
const idleFrame = 'idle_01.png';
const periods = ['morning', 'daytime', 'evening', 'late_night'];
const validName = name => typeof name === 'string' && !!name.trim() && name.length <= 100;

function matches(value, pattern) {
  return typeof value === 'string' && pattern.exec(value)?.[0] === value;
}

function skinFile(path, limit) {
  const stat = lstatSync(path, { bigint: true });
  if (!stat.isFile() || stat.nlink !== 1n || stat.size > limit || realpathSync(path) !== path) {
    throw new Error('Invalid skin file: ' + basename(path));
  }
  return stat;
}

function sameFile(left, right) {
  return left.dev === right.dev && left.ino === right.ino;
}

function readSkinFile(path, limit, expected) {
  const stat = skinFile(path, limit);
  if (expected && !sameFile(stat, expected)) throw new Error('Skin file changed since discovery');
  const fd = openSync(path, constants.O_RDONLY | (constants.O_NOFOLLOW ?? 0) | (constants.O_NONBLOCK ?? 0));
  try {
    const opened = fstatSync(fd, { bigint: true });
    if (!opened.isFile() || opened.nlink !== 1n || opened.size > limit ||
        !sameFile(opened, stat) || !sameFile(opened, skinFile(path, limit))) {
      throw new Error('Skin file changed while opening');
    }
    const buffer = Buffer.allocUnsafe(Number(opened.size));
    let length = 0;
    while (length < buffer.length) {
      const bytes = readSync(fd, buffer, length, buffer.length - length, null);
      if (!bytes) break;
      length += bytes;
    }
    const after = fstatSync(fd, { bigint: true });
    if (length !== buffer.length || after.size !== opened.size || after.nlink !== 1n) {
      throw new Error('Skin file changed while reading');
    }
    return buffer;
  } finally {
    closeSync(fd);
  }
}

export function readSkinMedia({ path, dev, ino }) {
  return readSkinFile(path, mediaLimit, { dev, ino });
}

function dateKey(value) {
  if (!matches(value, /^\d{2}-\d{2}$/)) return;
  const date = new Date('2000-' + value + 'T00:00:00Z');
  if (Number.isFinite(+date) && date.toISOString().slice(5, 10) === value) return value;
}

function scanSkinPackDirectory(directory, packs, log) {
  let root;
  let entries;
  try {
    root = realpathSync(directory);
    // Resolve the parent directory first, then require real directories for the skin pack folder.
    const parent = dirname(directory);
    if (root !== join(realpathSync(dirname(parent)), basename(parent), basename(directory)) ||
        lstatSync(parent).isSymbolicLink() || lstatSync(directory).isSymbolicLink()) {
      throw new Error('Skin directory resolves outside its expected location');
    }
    entries = readdirSync(root, { withFileTypes: true }).sort((a, b) => a.name.localeCompare(b.name, 'en'));
  } catch (error) {
    if (error.code !== 'ENOENT') log('Could not scan skin packs', error);
    return;
  }

  for (const entry of entries) {
    const id = entry.name;
    if ((!entry.isDirectory() && !entry.isSymbolicLink()) || !isSkinSelection(id) || id === 'auto' || id === 'default') continue;
    try {
      const directory = join(root, id);
      if (!entry.isDirectory() || realpathSync(directory) !== directory) throw new Error('Invalid skin directory');
      const names = readdirSync(directory, { withFileTypes: true });
      if (!names.some(entry => entry.name === 'pack.json')) throw new Error('Missing pack.json');
      const files = new Map();
      for (const entry of names) {
        if (entry.name === '__MACOSX') continue;
        if (entry.isDirectory() || entry.isSymbolicLink()) throw new Error('Skin packs must contain only flat files');
        if (!matches(entry.name, skinFilePattern)) continue;
        const file = join(directory, entry.name);
        const { dev, ino } = skinFile(file, mediaLimit);
        files.set(entry.name, { path: file, dev, ino });
      }

      // A pack declares visual overrides only. Playback metadata stays in the built-in catalog.
      const manifest = JSON.parse(readSkinFile(join(directory, 'pack.json'), manifestLimit).toString('utf8'));
      const { name = id, actions, autoTrigger, calendar, period, priority = 0, characterId = 'gemini' } = manifest;
      if (!isCharacterId(characterId)) throw new Error('Invalid skin character');
      const { media } = getCharacter(characterId);
      const namesByLanguage = name && typeof name === 'object' && !Array.isArray(name) ? name : undefined;
      const fallbackName = namesByLanguage ? namesByLanguage.en ?? id : name;
      if (!validName(fallbackName) || (namesByLanguage &&
          (!Object.keys(namesByLanguage).length || Object.entries(namesByLanguage).some(([language, label]) =>
            !Object.hasOwn(languages, language) || !validName(label)))) || !Number.isSafeInteger(priority) ||
          (period !== undefined && !periods.includes(period)) ||
          (calendar !== undefined && (!dateKey(calendar?.start) || !dateKey(calendar?.end))) ||
          !actions || typeof actions !== 'object' || Array.isArray(actions)) throw new Error('Invalid pack.json');
      if (autoTrigger !== undefined &&
          (!autoTrigger || typeof autoTrigger !== 'object' || Array.isArray(autoTrigger) ||
            (autoTrigger.routineSlots !== undefined && (!Array.isArray(autoTrigger.routineSlots) ||
              !autoTrigger.routineSlots.every(slot => periods.includes(slot)))) ||
            (autoTrigger.festivals !== undefined && (!Array.isArray(autoTrigger.festivals) ||
              !autoTrigger.festivals.every(festival => matches(festival, /^[a-z0-9_-]+$/)))))) {
        throw new Error('Invalid skin autoTrigger');
      }
      const overrides = Object.create(null);
      for (const [action, override] of Object.entries(actions)) {
        if (media && !Object.hasOwn(media, action)) {
          log('Ignoring unsupported skin override: ' + id + '/' + action);
          continue;
        }
        const { video, frames } = override ?? {};
        if (!matches(action, /^[a-z0-9_-]+$/) || (video === undefined && frames === undefined) ||
            (video !== undefined && (!matches(video, skinFilePattern) || !video.endsWith('.webm') || !files.has(video))) ||
            (frames !== undefined && (!Array.isArray(frames) || !frames.length ||
              !frames.every(file => matches(file, skinFilePattern) && file.endsWith('.png') && files.has(file))))) {
          throw new Error('Invalid skin override: ' + action);
        }
        overrides[action] = override;
      }
      packs.get(characterId).set(id, {
        id, characterId, name: fallbackName, names: namesByLanguage,
        actions: overrides, autoTrigger, calendar, period, priority, files
      });
    } catch (error) {
      log('Ignoring skin pack ' + id, error);
    }
  }
}

export function discoverSkinPacksByCharacter(directory = [bundledSkinPacksDir, skinPacksDir], log = console.warn) {
  const packs = new Map(characterIds.map(id => [id, new Map()]));
  const directories = Array.isArray(directory) ? directory : [directory];
  for (const candidate of directories) {
    if (typeof candidate === 'string' && candidate) scanSkinPackDirectory(candidate, packs, log);
  }
  return packs;
}

export function discoverSkinPacks(directory, log) {
  return discoverSkinPacksByCharacter(directory, log).get('gemini');
}

export function resolveActiveSkinId(selection, routine, packs) {
  // Older callers supplied the pack map before the date.
  if (routine instanceof Map) [routine, packs] = [evaluateRoutine(packs), routine];
  if (selection !== 'auto') return packs.has(selection) ? selection : 'default';
  const day = routine.localDateKey.slice(5);
  const ordered = [...packs.values()].sort((a, b) => b.priority - a.priority);
  return ordered.find(({ autoTrigger, calendar }) => {
    if (routine.festival && autoTrigger?.festivals?.includes(routine.festival)) return true;
    if (autoTrigger?.festivals !== undefined || !calendar) return false;
    const { start, end } = calendar;
    return start <= end ? start <= day && day <= end : day >= start || day <= end;
  })?.id ?? ordered.find(pack => (pack.autoTrigger?.routineSlots ?? [pack.period]).includes(routine.slot))?.id ?? 'default';
}

export function resolveDefaultFile(directory, file, pattern, kind) {
  if (!matches(file, pattern)) throw new Error('Invalid character ' + kind + ': ' + file);
  const path = join(directory, file);
  if (!statSync(path, { throwIfNoEntry: false })?.isFile()) return;
  if (dirname(realpathSync(path)) !== realpathSync(directory)) {
    throw new Error('Invalid character ' + kind + ': ' + file);
  }
  return path;
}

export function resolveCharacterAssets(catalog, {
  characterId: requestedCharacter, assetRoot = characterAssetRoot, framesDir, videosDir, target,
  packs = new Map(), activeSkinId = 'default', log = () => {}
}) {
  const character = getCharacter(requestedCharacter === undefined ? 'gemini' : requestedCharacter);
  const characterId = character.id;
  const separateAssets = Boolean(character.assetSubdir);
  const actions = requestedCharacter === undefined ? catalog : compileActions(catalog, character, log);
  const assetRoute = '/assets/' + (separateAssets ? character.assetSubdir + '/' : '');

  if (separateAssets) {
    // Canonicalize the workspace parent, but require the assets tree itself to be real.
    const root = join(realpathSync(dirname(assetRoot)), basename(assetRoot), character.assetSubdir);
    framesDir = join(root, character.framesDir);
    videosDir = join(root, character.videosDir);
  } else {
    framesDir ??= join(assetRoot, character.framesDir);
    videosDir ??= join(dirname(framesDir), character.videosDir);
  }

  packs = new Map([...packs].filter(([, pack]) =>
    (Object.hasOwn(pack, 'characterId') ? pack.characterId : 'gemini') === characterId));
  const skin = packs.get(activeSkinId);
  const staticRoutes = new Map();

  function url(path, route) {
    if (target === 'desktop') return pathToFileURL(path).href;
    staticRoutes.set(route, path);
    return route;
  }

  function builtIn(directory, file, pattern, kind, folder) {
    try {
      const route = assetRoute + folder + '/' + file;
      if (separateAssets) {
        if (!matches(file, pattern)) throw new Error('Invalid character ' + kind);
        const path = join(directory, file);
        const info = lstatSync(path, { bigint: true });
        if (!info.isFile() || info.size > mediaLimit || realpathSync(path) !== path) {
          throw new Error('Invalid bundled character asset: ' + file);
        }
        return url(path, route);
      }
      const path = resolveDefaultFile(directory, file, pattern, kind);
      if (path) return url(path, route);
      // Preserve exact built-in routes even when a packaged file is temporarily missing.
      if (target === 'sidecar') staticRoutes.set(route, join(directory, file));
    } catch (error) {
      if (!separateAssets && target === 'desktop') throw error;
      if (error.code !== 'ENOENT') log(error.message, error);
    }
  }

  function skinUrl(pack, file) {
    const id = (separateAssets ? characterId + '/' : '') + pack.id + '/' + file;
    return target === 'desktop' ? 'gemini-skin://' + characterId + '/' + pack.id + '/' + file : '/packs/skins/' + id;
  }

  for (const pack of packs.values()) {
    for (const id of new Set(actions.map(action => action.mediaId ?? action.id))) {
      if (!Object.hasOwn(pack.actions, id)) continue;
      const { video, frames = [] } = pack.actions[id];
      if (video) staticRoutes.set(skinUrl(pack, video), pack.files.get(video));
      for (const file of frames) staticRoutes.set(skinUrl(pack, file), pack.files.get(file));
    }
  }

  const defaultFrame = builtIn(framesDir, idleFrame, framePattern, 'frame', 'states') ??
    (separateAssets ? builtIn(framesDir, 'idle_02.png', framePattern, 'frame', 'states') : undefined);
  if (separateAssets && !defaultFrame) log('Missing character idle frames: ' + characterId);
  const fallbackFrame = separateAssets ? defaultFrame ?? null
    : target === 'desktop' ? pathToFileURL(join(framesDir, idleFrame)).href : assetRoute + 'states/' + idleFrame;
  const resolved = actions.map(({ video: configuredVideo, ...action }) => {
    const mediaId = action.mediaId ?? action.id;
    const override = skin && Object.hasOwn(skin.actions, mediaId) ? skin.actions[mediaId] : undefined;
    const baseFrames = (!override?.frames || separateAssets) ? (action.frames ?? [])
      .map(file => builtIn(framesDir, file, framePattern, 'frame', 'states')).filter(Boolean) : [];
    let frames = override?.frames?.map(file => skinUrl(skin, file)) ?? baseFrames;
    if (!frames.length && action.spriteSheet === undefined && defaultFrame) frames = [defaultFrame];

    const defaultVideo = configuredVideo === undefined ? mediaId + '.webm' : configuredVideo;
    const video = override?.video ? skinUrl(skin, override.video) : override?.frames ? undefined
      : builtIn(videosDir, defaultVideo, videoPattern, 'video', 'videos');
    if (!override && configuredVideo !== undefined && !video) log('Missing character video: ' + defaultVideo);

    if (action.spriteSheet === undefined || override?.frames || target !== 'desktop') {
      const { spriteSheet, ...properties } = action;
      return { ...properties, frames, ...(override?.frames && baseFrames.length && { baseFrames }), ...(video && { video }) };
    }
    const { file, frameWidth, frameHeight, frames: count, columns, fps } = action.spriteSheet ?? {};
    if (![frameWidth, frameHeight, count, columns].every(value => Number.isSafeInteger(value) && value > 0) ||
        !Number.isSafeInteger(frameWidth * columns) || !Number.isSafeInteger(frameHeight * Math.ceil(count / columns)) ||
        !Number.isFinite(fps) || fps <= 0) {
      throw new Error('Invalid character sprite sheet dimensions or frame rate: ' + action.id);
    }
    const sheet = resolveDefaultFile(framesDir, file, /^[\w-]+\.(webp|png)$/i, 'sprite sheet');
    if (!sheet) throw new Error('Missing character sprite sheet: ' + file);
    return { ...action, frames, ...(video && { video }), spriteSheet: { ...action.spriteSheet, file: pathToFileURL(sheet).href } };
  });
  const variants = [];
  if (requestedCharacter !== undefined) {
    for (const [id, baseId] of Object.entries(workVariants[characterId])) {
      const base = resolved.find(action => action.id === baseId);
      if (!base || (skin && Object.hasOwn(skin.actions, base.mediaId ?? baseId))) continue;
      const video = builtIn(videosDir, id + '.webm', videoPattern, 'video', 'videos');
      if (!video) continue;
      const motion = { video, mediaId: id, frames: base.frames, frameMs: base.frameMs, playbackRate: 1 };
      variants.push({ id, ...motion });
      if (characterId === 'claude' && id === 'running_progress') {
        const manualWrench = resolved.find(action => action.id === 'wrench');
        if (manualWrench && !skin?.actions.running) Object.assign(manualWrench, motion);
      }
    }
  }
  return {
    characterId, actions: resolved, variants, activeSkinId: skin?.id ?? 'default', fallbackFrame, staticRoutes,
    availableSkins: [{ id: 'default', name: 'Default' }, ...[...packs.values()].map(({ id, name, names }) =>
      ({ id, name, ...(names && { names }) }))]
  };
}
