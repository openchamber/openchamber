import { createHash, randomUUID } from 'node:crypto';
import type fs from 'node:fs/promises';
import type nodePath from 'node:path';
import { z } from 'zod';
import type { JsonValue } from '../shared/json-values.js';
import { stripImageMetadata } from './image-metadata.js';
import { openZipArchive, writeStoredZip } from './theme-archive.js';
import { BACKGROUND_IMAGE, FONT_FILE, THEME_FONT_SLOTS, themeBackgroundImage, withThemeBackgroundImage, type ThemeAssetKind, type ThemeFontFiles } from './theme-assets.js';

export const THEME_PACKAGE_MAX_BYTES = 48 * 1024 * 1024;
const PACKAGE_LIMITS = { maxFileBytes: 16 * 1024 * 1024, maxTotalBytes: THEME_PACKAGE_MAX_BYTES, maxEntries: 16 };
const THEME_ID = /^[a-z0-9][a-z0-9._-]{0,79}$/i;
const PACKAGE_ASSET = (id: string) => new RegExp(`^${id.replace(/[.]/g, '\\.')}-(?:background|ui|code)-[0-9a-f]{8}\\.(?:png|jpe?g|webp|woff2?|ttf|otf)$`, 'i');
const DOWNLOAD_SITE = 'openchamber.dev';
const DOWNLOAD_API = 'api.openchamber.dev';
const PUBLISHED_PACKAGE = /^\/v1\/gallery\/themes\/[a-f0-9-]{36}\/(?:install|download)\.octheme$/;
const fileErrorSchema = z.object({ code: z.string() });

export class ThemePackageError extends Error {
  code: 'invalid' | 'conflict' | 'locked' | 'changed' | 'size' | 'source' | 'download';
  status: number;
  themeName: string | null;

  constructor(code: ThemePackageError['code'], status: number, themeName: string | null = null) {
    super(code);
    this.code = code;
    this.status = status;
    this.themeName = themeName;
  }
}

interface ListedTheme {
  metadata: { id: string; name: string };
  background?: unknown;
  fontFiles?: unknown;
}

interface ThemePackageDependencies<Listed extends ListedTheme> {
  fsPromises: Pick<typeof fs, 'lstat' | 'readdir' | 'readFile' | 'mkdir' | 'writeFile' | 'rename' | 'unlink'>;
  path: Pick<typeof nodePath, 'join'>;
  themesDir: string;
  maxThemeJsonBytes: number;
  normalizeThemeJson: (raw: JsonValue) => ListedTheme | null;
  listThemes: () => Promise<Listed[]>;
  readAsset: (name: string | undefined, kind: ThemeAssetKind) => Promise<{ bytes: Buffer } | null>;
}

const extensionOf = (name: string) => name.slice(name.lastIndexOf('.') + 1).toLowerCase();
const fontFilesField = z.object({ ui: z.string().optional(), code: z.string().optional() });
const packageThemeSchema = z.looseObject({ background: z.looseObject({ image: z.string().optional() }).optional(), fontFiles: fontFilesField.optional() });

export interface ThemePackageConflict {
  id: string;
  name: string;
  locked: boolean;
  revision: string;
}

export const createThemePackages = <Listed extends ListedTheme>({ fsPromises, path, themesDir, maxThemeJsonBytes, normalizeThemeJson, listThemes, readAsset }: ThemePackageDependencies<Listed>) => {
  let queue: Promise<unknown> = Promise.resolve();
  const serialize = <T>(work: () => Promise<T>): Promise<T> => {
    const run = queue.then(work, work);
    queue = run.catch(() => {});
    return run;
  };

  const writeAtomically = async (name: string, data: Buffer | string) => {
    const temporary = path.join(themesDir, `${randomUUID()}.tmp`);
    try {
      await fsPromises.writeFile(temporary, data, { flag: 'wx', mode: 0o600 });
      await fsPromises.rename(temporary, path.join(themesDir, name));
    } finally {
      await fsPromises.unlink(temporary).catch(() => {});
    }
  };

  const exists = (name: string) => fsPromises.lstat(path.join(themesDir, name)).then(() => true, () => false);

  const referencedByOthers = async (id: string) => {
    const names = new Set<string>();
    for (const theme of await listThemes()) {
      if (theme.metadata.id === id) continue;
      const image = themeBackgroundImage(theme);
      if (image) names.add(image.toLowerCase());
      const fonts = fontFilesField.safeParse(theme.fontFiles).data ?? {};
      for (const slot of THEME_FONT_SLOTS) if (fonts[slot]) names.add(fonts[slot].toLowerCase());
    }
    return names;
  };

  const removePackageAssets = async (id: string, keep: ReadonlySet<string> = new Set()) => {
    if (!THEME_ID.test(id)) return;
    const pattern = PACKAGE_ASSET(id);
    let names: string[];
    try {
      names = await fsPromises.readdir(themesDir);
    } catch (error) {
      if (fileErrorSchema.safeParse(error).data?.code === 'ENOENT') return;
      throw error;
    }
    const shared = await referencedByOthers(id);
    for (const name of names) {
      if (pattern.test(name) && !keep.has(name.toLowerCase()) && !shared.has(name.toLowerCase())) await fsPromises.unlink(path.join(themesDir, name)).catch(() => {});
    }
  };

  const prepare = async (bytes: Buffer) => {
    if (bytes.length > THEME_PACKAGE_MAX_BYTES) throw new ThemePackageError('size', 413);
    let archive: ReturnType<typeof openZipArchive>;
    try {
      archive = openZipArchive(bytes, PACKAGE_LIMITS);
    } catch {
      throw new ThemePackageError('invalid', 400);
    }
    const topLevel = new Set(archive.names.filter((name) => !name.includes('/')));
    const jsonNames = [...topLevel].filter((name) => name.toLowerCase().endsWith('.json'));
    if (jsonNames.length !== 1 || jsonNames[0] === undefined) throw new ThemePackageError('invalid', 400);
    const readEntry = async (name: string) => {
      try {
        return await archive.read(name);
      } catch {
        throw new ThemePackageError('invalid', 400);
      }
    };
    const jsonBytes = await readEntry(jsonNames[0]);
    if (jsonBytes.length > maxThemeJsonBytes) throw new ThemePackageError('size', 413);
    let raw: JsonValue;
    try {
      raw = JSON.parse(jsonBytes.toString('utf8'));
    } catch {
      throw new ThemePackageError('invalid', 400);
    }
    const normalized = normalizeThemeJson(raw);
    const fields = packageThemeSchema.safeParse(raw);
    if (!normalized || !fields.success || !THEME_ID.test(normalized.metadata.id)) throw new ThemePackageError('invalid', 400);
    const id = normalized.metadata.id;
    const theme = { ...fields.data, metadata: normalized.metadata, backgroundImageRevision: undefined, fontFileRevisions: undefined };

    const assets: { name: string; data: Buffer }[] = [];
    const takeAsset = async (name: string, kind: ThemeAssetKind, target: string) => {
      if (!topLevel.has(name) || !kind.name.test(name)) throw new ThemePackageError('invalid', 400);
      const data = await readEntry(name);
      if (data.length === 0 || data.length > kind.maxBytes || !kind.sniff(data)) throw new ThemePackageError('invalid', 400);
      const file = `${id}-${target}-${createHash('sha256').update(data).digest('hex').slice(0, 8)}.${extensionOf(name)}`;
      assets.push({ name: file, data });
      return file;
    };
    const image = fields.data.background?.image;
    if (image !== undefined) theme.background = withThemeBackgroundImage(theme, await takeAsset(image, BACKGROUND_IMAGE, 'background'));
    if (fields.data.fontFiles !== undefined) {
      const installed: ThemeFontFiles = {};
      for (const slot of THEME_FONT_SLOTS) {
        const name = fields.data.fontFiles[slot];
        if (name !== undefined) installed[slot] = await takeAsset(name, FONT_FILE, slot);
      }
      theme.fontFiles = installed;
    }
    const contents = `${JSON.stringify(theme, null, 2)}\n`;
    if (Buffer.byteLength(contents, 'utf8') > maxThemeJsonBytes) throw new ThemePackageError('size', 413);
    const digest = createHash('sha256').update(bytes).digest('hex');
    return { id, name: normalized.metadata.name, theme: JSON.parse(contents), contents, assets, digest };
  };

  const destinationOf = async (id: string): Promise<{ id: string; revision: string } | null> => {
    const target = path.join(themesDir, `${id}.json`);
    try {
      const stat = await fsPromises.lstat(target);
      if (!stat.isFile() || stat.size > maxThemeJsonBytes) return { id: '', revision: '' };
      const text = await fsPromises.readFile(target, 'utf8');
      const revision = createHash('sha256').update(text).digest('hex');
      try {
        return { id: normalizeThemeJson(JSON.parse(text))?.metadata.id ?? '', revision };
      } catch {
        return { id: '', revision };
      }
    } catch (error) {
      return fileErrorSchema.safeParse(error).data?.code === 'ENOENT' ? null : { id: '', revision: '' };
    }
  };

  const conflictFor = async (id: string, name: string): Promise<ThemePackageConflict | null> => {
    const existing = (await listThemes()).find((candidate) => candidate.metadata.id === id);
    const destination = await destinationOf(id);
    if (destination !== null && destination.id !== id) return { id, name: existing?.metadata.name ?? name, locked: true, revision: '' };
    if (!existing) return null;
    return { id, name: existing.metadata.name, locked: destination === null, revision: destination?.revision ?? '' };
  };

  const holdsBytes = async (name: string, data: Buffer) => {
    const target = path.join(themesDir, name);
    try {
      const stat = await fsPromises.lstat(target);
      return stat.isFile() && stat.size === data.length && (await fsPromises.readFile(target)).equals(data);
    } catch {
      return false;
    }
  };

  const inspect = async (bytes: Buffer) => {
    const plan = await prepare(bytes);
    return { theme: plan.theme, digest: plan.digest, conflict: await conflictFor(plan.id, plan.name) };
  };

  const install = (bytes: Buffer, { digest, replace }: { digest: string; replace: { id: string; revision: string } | null }) => serialize(async () => {
    const plan = await prepare(bytes);
    if (plan.digest !== digest) throw new ThemePackageError('changed', 409);
    const conflict = await conflictFor(plan.id, plan.name);
    if (conflict?.locked) throw new ThemePackageError('locked', 409, conflict.name);
    if (conflict && replace?.id !== plan.id) throw new ThemePackageError('conflict', 409, conflict.name);
    if (conflict && replace?.revision !== conflict.revision) throw new ThemePackageError('changed', 409);

    await fsPromises.mkdir(themesDir, { recursive: true });
    const created: string[] = [];
    try {
      for (const asset of plan.assets) {
        if (await holdsBytes(asset.name, asset.data)) continue;
        const existed = await exists(asset.name);
        await writeAtomically(asset.name, asset.data);
        if (!existed) created.push(asset.name);
      }
      await writeAtomically(`${plan.id}.json`, plan.contents);
    } catch (error) {
      for (const name of created) await fsPromises.unlink(path.join(themesDir, name)).catch(() => {});
      throw error;
    }
    await removePackageAssets(plan.id, new Set(plan.assets.map((asset) => asset.name.toLowerCase())));
    return (await listThemes()).find((candidate) => candidate.metadata.id === plan.id) ?? null;
  });

  const download = async (value: string, fetchImpl: typeof fetch = fetch) => {
    const trusted = (candidate: string) => {
      let url: URL;
      try {
        url = new URL(candidate);
      } catch {
        throw new ThemePackageError('source', 400);
      }
      const published = url.hostname === DOWNLOAD_SITE || (url.hostname === DOWNLOAD_API && PUBLISHED_PACKAGE.test(url.pathname));
      if (url.protocol !== 'https:' || !published || url.port || url.username || url.password) throw new ThemePackageError('source', 400);
      return url;
    };
    let url = trusted(value);
    const signal = AbortSignal.timeout(60_000);
    for (let redirects = 0; redirects < 4; redirects++) {
      let response: Response;
      try {
        response = await fetchImpl(url, { signal, redirect: 'manual' });
      } catch {
        throw new ThemePackageError('download', 502);
      }
      if ([301, 302, 303, 307, 308].includes(response.status)) {
        await response.body?.cancel();
        url = trusted(new URL(response.headers.get('location') ?? '', url).href);
        continue;
      }
      if (!response.ok || !response.body) {
        await response.body?.cancel();
        throw new ThemePackageError('download', 502);
      }
      if (Number(response.headers.get('content-length')) > THEME_PACKAGE_MAX_BYTES) {
        await response.body.cancel();
        throw new ThemePackageError('size', 413);
      }
      const reader = response.body.getReader();
      const chunks: Uint8Array[] = [];
      let length = 0;
      try {
        while (true) {
          const { done, value: chunk } = await reader.read();
          if (done) break;
          length += chunk.byteLength;
          if (length > THEME_PACKAGE_MAX_BYTES) throw new ThemePackageError('size', 413);
          chunks.push(chunk);
        }
      } catch (error) {
        if (error instanceof ThemePackageError) throw error;
        throw new ThemePackageError('download', 502);
      } finally {
        await reader.cancel().catch(() => {});
        reader.releaseLock();
      }
      return Buffer.concat(chunks, length);
    }
    throw new ThemePackageError('download', 502);
  };

  const exportPackage = (id: string) => serialize(async () => {
    const theme = (await listThemes()).find((candidate) => candidate.metadata.id === id);
    if (!theme || !THEME_ID.test(id)) return null;
    const files: { name: string; data: Buffer }[] = [];
    const addAsset = async (name: string | undefined, kind: ThemeAssetKind) => {
      if (name === undefined) return false;
      if (files.some((file) => file.name === name)) return true;
      const asset = await readAsset(name, kind);
      if (!asset) return false;
      const data = kind === BACKGROUND_IMAGE ? Buffer.from(stripImageMetadata(asset.bytes)) : asset.bytes;
      files.push({ name, data });
      return true;
    };
    const backgroundImage = themeBackgroundImage(theme);
    const fontFiles = fontFilesField.safeParse(theme.fontFiles).data ?? {};
    const keptFonts: ThemeFontFiles = {};
    for (const slot of THEME_FONT_SLOTS) {
      if (await addAsset(fontFiles[slot], FONT_FILE)) keptFonts[slot] = fontFiles[slot];
    }
    const json = {
      ...theme,
      backgroundImageRevision: undefined,
      fontFileRevisions: undefined,
      background: withThemeBackgroundImage(theme, await addAsset(backgroundImage, BACKGROUND_IMAGE) ? backgroundImage : undefined),
      fontFiles: Object.keys(keptFonts).length > 0 ? keptFonts : undefined,
    };
    files.unshift({ name: `${id}.json`, data: Buffer.from(`${JSON.stringify(json, null, 2)}\n`, 'utf8') });
    return { bytes: writeStoredZip(files), fileName: `${id}.octheme` };
  });

  return { inspect, install, download, exportPackage, removePackageAssets, serialize, writeAtomically };
};
