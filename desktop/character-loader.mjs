import { evaluateRoutine } from '../scripts/routine.mjs';
import { readFileSync } from 'node:fs';
import { discoverSkinPacksByCharacter, resolveActiveSkinId, resolveCharacterAssets } from '../scripts/asset-resolver.mjs';
import { getCharacter } from '../scripts/character-registry.mjs';
import { mergeQuotes, mergeLocalizedQuotes } from '../sidecars/gemini_chan/quotes.mjs';

export function loadCharacter({
  name, actionsPath, quotesPath, framesDir, videosDir, logoPath, customQuotesPath, localizedQuotesPaths,
  skin = 'auto', skinDirectory, characterId = 'gemini'
}, log = console.warn) {
  const read = path => JSON.parse(readFileSync(path, 'utf8'));
  const catalog = read(actionsPath);
  if (!catalog.length || new Set(catalog.map(({ id }) => id)).size !== catalog.length ||
      catalog.some(action => !action.id || (action.frames?.length && !(action.frameMs > 0)))) {
    throw new Error('The character pack must define unique actions with timed frames.');
  }
  const character = getCharacter(characterId);
  const packs = discoverSkinPacksByCharacter(skinDirectory, log).get(characterId);
  let assets;

  function assetsFor(selection, routine = evaluateRoutine()) {
    const activeSkinId = resolveActiveSkinId(selection, routine, packs);
    if (assets?.activeSkinId !== activeSkinId) {
      assets = resolveCharacterAssets(catalog, { characterId, framesDir, videosDir, target: 'desktop', packs, activeSkinId, log });
    }
    return assets;
  }

  let customQuotes;
  if (customQuotesPath) {
    try { customQuotes = read(customQuotesPath); }
    catch (error) {
      if (error.code !== 'ENOENT') log('Could not read custom desktop quotes', error);
    }
  }

  const ids = catalog.map(action => action.id);
  const readQuotes = path => {
    try { return read(path); }
    catch (error) {
      if (characterId === 'gemini') throw error;
      if (error.code !== 'ENOENT') log('Could not load ' + characterId + ' quotes', error);
      return {};
    }
  };
  const paths = characterId === 'gemini' ? { en: quotesPath, ...localizedQuotesPaths } : character.quotePaths;
  const { en, ...localized } = paths;
  const builtIn = readQuotes(en);
  const overrides = characterId === 'gemini' ? customQuotes : undefined;
  const quoteBooks = Object.keys(localized).length && mergeLocalizedQuotes(ids, builtIn,
    Object.fromEntries(Object.entries(localized).map(([language, path]) => [language, readQuotes(path)])),
    overrides);
  return { name: characterId === 'gemini' ? name : character.name, logoPath, ...assetsFor(skin), assetsFor,
    quotes: quoteBooks?.en ?? mergeQuotes(ids, builtIn, overrides), quoteBooks };
}
