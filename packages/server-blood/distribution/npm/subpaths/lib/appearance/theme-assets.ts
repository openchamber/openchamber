import { constants } from 'node:fs';
import { binding } from '../../native.js';
import type * as API from '../../../contracts/lib/appearance/theme-assets.js';
export type { ThemeFontSlot, ThemeFontFiles, ThemeAssetKind } from '../../../contracts/lib/appearance/theme-assets.js';

export const THEME_FONT_SLOTS: typeof API.THEME_FONT_SLOTS = ['ui', 'code'];
export const THEME_ASSET_EXTENSION = /\.(?:png|jpe?g|webp|woff2?|ttf|otf)$/i;
export const BACKGROUND_IMAGE: API.ThemeAssetKind = {
  name: /^[^./\\][^/\\]*\.(?:png|jpe?g|webp)$/i, maxBytes: 16 * 1024 * 1024, sniff: binding('assets.image'),
};
export const FONT_FILE: API.ThemeAssetKind = {
  name: /^[^./\\][^/\\]*\.(?:woff2?|ttf|otf)$/i, maxBytes: 8 * 1024 * 1024, sniff: binding('assets.font'),
};
export const themeBackgroundImage = binding<typeof API.themeBackgroundImage>('assets.background');
export const withThemeBackgroundImage = binding<typeof API.withThemeBackgroundImage>('assets.withBackground');

export const createThemeAssets: typeof API.createThemeAssets = ({ fsPromises: fs, path, themesDir }) => {
  async function assetFile(name: string | undefined, kind: API.ThemeAssetKind) {
    if (name === undefined || !kind.name.test(name)) return null;
    const filePath = path.join(themesDir, name);
    try {
      const stat = await fs.lstat(filePath);
      if (!stat.isFile() || !stat.size || stat.size > kind.maxBytes) return null;
      return { filePath, revision: `${name}-${stat.size}-${Math.trunc(stat.mtimeMs)}` };
    } catch {
      return null;
    }
  }
  return {
    assetFile,
    async readAsset(name, kind) {
      const file = await assetFile(name, kind);
      if (!file) return null;
      const handle = await fs.open(file.filePath, constants.O_RDONLY | (constants.O_NOFOLLOW ?? 0));
      try {
        const stat = await handle.stat();
        if (!stat.isFile() || stat.size > kind.maxBytes) return null;
        const bytes = await handle.readFile();
        const type = bytes.length <= kind.maxBytes && kind.sniff(bytes);
        return type ? { bytes, type, revision: file.revision } : null;
      } finally {
        await handle.close();
      }
    },
    async fontFileRevisions(files) {
      const revisions: API.ThemeFontFiles = {};
      const missing: API.ThemeFontSlot[] = [];
      for (const slot of THEME_FONT_SLOTS) {
        if (files[slot] === undefined) continue;
        const file = await assetFile(files[slot], FONT_FILE);
        if (file) revisions[slot] = file.revision;
        else missing.push(slot);
      }
      return { revisions, missing };
    },
  };
};
