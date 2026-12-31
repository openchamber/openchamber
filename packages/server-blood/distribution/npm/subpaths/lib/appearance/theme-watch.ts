import { createFolderChangeWatch } from '../fs/folder-change-watch.js';
import { THEME_ASSET_EXTENSION } from './theme-assets.js';
import type { createThemeFolderWatch as Create } from '../../../contracts/lib/appearance/theme-watch.js';
export type { ThemeFolderWatchOptions } from '../../../contracts/lib/appearance/theme-watch.js';

export const createThemeFolderWatch: typeof Create = options => {
  const { themesDir: root, fsPromises: fs, path, onChange, logger = console, pollMs = 1000, fsWatch, timers } = options;
  async function fingerprint() {
    const files = await fs.readdir(root).catch(() => []);
    const selected = files.filter(name => /\.json$/i.test(name) || THEME_ASSET_EXTENSION.test(name)).sort();
    const rows = await Promise.all(selected.map(async name => {
      const stamp = await fs.stat(path.join(root, name)).then(stat => `${stat.mtimeMs}:${stat.size}`, () => 'missing');
      return `${name}=${stamp}`;
    }));
    return rows.join('\n');
  }
  return createFolderChangeWatch({ root, fingerprint, onChange, logger, pollMs, fsWatch, timers });
};
