import { readFileSync } from 'node:fs';
import { basename, dirname } from 'node:path';
import { readSkinMedia, resolveDefaultFile } from '../../scripts/asset-resolver.mjs';

export function resolveVideo(directory, name) {
  try {
    return resolveDefaultFile(directory, name, /^[\w-]+\.webm$/i, 'video');
  } catch {
    // A missing or inaccessible clip leaves the PNG frames available.
  }
}

export function readRoutedAsset(route, asset) {
  if (route.startsWith('/packs/skins/')) return readSkinMedia(asset);
  const directory = dirname(asset);
  const name = basename(asset);
  const verified = route.endsWith('.webm') ? resolveVideo(directory, name)
    : resolveDefaultFile(directory, name, /^[\w-]+\.png$/i, 'frame');
  return verified && readFileSync(verified);
}
