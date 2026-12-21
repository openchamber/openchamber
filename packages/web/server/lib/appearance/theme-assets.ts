import { constants as fsConstants } from 'node:fs';
import type fs from 'node:fs/promises';
import type nodePath from 'node:path';
import { z } from 'zod';

export type ThemeFontSlot = 'ui' | 'code';
export type ThemeFontFiles = { ui?: string | undefined; code?: string | undefined };
export const THEME_FONT_SLOTS: readonly ThemeFontSlot[] = ['ui', 'code'];

const backgroundField = z.looseObject({});
const imageField = z.string();

export const themeBackgroundImage = (theme: { background?: unknown }): string | undefined => imageField.safeParse(backgroundField.safeParse(theme.background).data?.image).data;

export const withThemeBackgroundImage = (theme: { background?: unknown }, image: string | undefined) => {
  const rest = { ...backgroundField.safeParse(theme.background).data };
  delete rest.image;
  const background = image === undefined ? rest : { ...rest, image };
  return Object.keys(background).length > 0 ? background : undefined;
};

export interface ThemeAssetKind {
  name: RegExp;
  maxBytes: number;
  sniff: (bytes: Buffer) => string | null;
}

const sniffImageType = (bytes: Buffer) => {
  if (bytes.length >= 8 && bytes.subarray(0, 8).equals(Buffer.from([0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a]))) return 'image/png';
  if (bytes.length >= 3 && bytes[0] === 0xff && bytes[1] === 0xd8 && bytes[2] === 0xff) return 'image/jpeg';
  if (bytes.length >= 12 && bytes.toString('latin1', 0, 4) === 'RIFF' && bytes.toString('latin1', 8, 12) === 'WEBP') return 'image/webp';
  return null;
};

const sniffFontType = (bytes: Buffer) => {
  if (bytes.length < 4) return null;
  const tag = bytes.toString('latin1', 0, 4);
  if (tag === 'wOF2') return 'font/woff2';
  if (tag === 'wOFF') return 'font/woff';
  if (tag === 'OTTO') return 'font/otf';
  if (tag === 'true' || bytes.readUInt32BE(0) === 0x00010000) return 'font/ttf';
  return null;
};

export const BACKGROUND_IMAGE: ThemeAssetKind = {
  name: /^[^./\\][^/\\]*\.(?:png|jpe?g|webp)$/i,
  maxBytes: 16 * 1024 * 1024,
  sniff: sniffImageType,
};

export const FONT_FILE: ThemeAssetKind = {
  name: /^[^./\\][^/\\]*\.(?:woff2?|ttf|otf)$/i,
  maxBytes: 8 * 1024 * 1024,
  sniff: sniffFontType,
};

export const THEME_ASSET_EXTENSION = /\.(?:png|jpe?g|webp|woff2?|ttf|otf)$/i;

type AssetFs = Pick<typeof fs, 'lstat' | 'open'>;

export const createThemeAssets = ({ fsPromises, path, themesDir }: { fsPromises: AssetFs; path: Pick<typeof nodePath, 'join'>; themesDir: string }) => {
  const assetFile = async (name: string | undefined, kind: ThemeAssetKind) => {
    if (name === undefined || !kind.name.test(name)) return null;
    const filePath = path.join(themesDir, name);
    try {
      const stat = await fsPromises.lstat(filePath);
      if (!stat.isFile() || stat.size === 0 || stat.size > kind.maxBytes) return null;
      return { filePath, revision: `${name}-${stat.size}-${Math.trunc(stat.mtimeMs)}` };
    } catch {
      return null;
    }
  };

  const readAsset = async (name: string | undefined, kind: ThemeAssetKind) => {
    const file = await assetFile(name, kind);
    if (!file) return null;
    const handle = await fsPromises.open(file.filePath, fsConstants.O_RDONLY | (fsConstants.O_NOFOLLOW ?? 0));
    try {
      const stat = await handle.stat();
      if (!stat.isFile() || stat.size > kind.maxBytes) return null;
      const bytes = await handle.readFile();
      const type = bytes.length <= kind.maxBytes ? kind.sniff(bytes) : null;
      return type ? { bytes, type, revision: file.revision } : null;
    } finally {
      await handle.close();
    }
  };

  const fontFileRevisions = async (fontFiles: ThemeFontFiles) => {
    const revisions: Partial<Record<ThemeFontSlot, string>> = {};
    const missing: ThemeFontSlot[] = [];
    for (const slot of THEME_FONT_SLOTS) {
      const name = fontFiles[slot];
      if (name === undefined) continue;
      const file = await assetFile(name, FONT_FILE);
      if (file) revisions[slot] = file.revision;
      else missing.push(slot);
    }
    return { revisions, missing };
  };

  return { assetFile, readAsset, fontFileRevisions };
};
