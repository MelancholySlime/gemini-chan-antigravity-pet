import { join } from 'node:path';
import { pathToFileURL, fileURLToPath } from 'node:url';
import { resolveDefaultFile } from './asset-resolver.mjs';

const directory = fileURLToPath(new URL('../assets/duets/', import.meta.url));
const duetVideoPattern = /^(highfive|parallel|relief|relief_claude)\.webm$/;

export function discoverDuetVideos({ target, assetDirectory = directory } = {}) {
  const urls = {};
  const routes = new Map();
  for (const scene of ['highfive', 'parallel', 'relief', 'relief_claude']) {
    const file = scene + '.webm';
    try {
      const path = resolveDefaultFile(assetDirectory, file, duetVideoPattern, 'duet video');
      if (!path) continue;
      const route = '/assets/duets/' + file;
      urls[scene] = target === 'desktop' ? pathToFileURL(path).href : route;
      if (target !== 'desktop') routes.set(route, join(assetDirectory, file));
    } catch {
      // Keep legacy handoff visuals when an optional file is unavailable.
    }
  }
  return { urls, routes };
}
