import { createHash, randomUUID } from 'node:crypto';
import { z } from 'zod';
import { jsonObjectSchema } from '@openchamber/account-core';
import { binding } from '../../native.js';
import { BACKGROUND_IMAGE, FONT_FILE, themeBackgroundImage, createThemeAssets } from './theme-assets.js';
import { THEME_AUTHORING_COMMAND, materializeThemeAuthoringSkill } from './theme-authoring.js';
import { createThemePackages } from './theme-package.js';
import type * as API from '../../../contracts/lib/appearance/theme-runtime.js';
export type { NormalizedTheme, ThemeImportPlan, ThemeRuntimeDependencies } from '../../../contracts/lib/appearance/theme-runtime.js';

type Theme = API.NormalizedTheme;
type Runtime = ReturnType<typeof API.createThemeRuntime>;
type SyncMap = Awaited<ReturnType<Runtime['readSyncThemes']>>;
const copy = (raw: Theme, original: Theme['metadata'], fields: Theme['metadata']) =>
  ({ ...raw, metadata: { ...original, ...fields } });
const normalize = binding<(input: unknown, merge: typeof copy) => Theme | null>('theme.normalize');
const policy = binding<(id: string, themes: SyncMap, doc: unknown, bg: unknown, image: typeof themeBackgroundImage,
  name: string, checked?: boolean) => 'pending-background' | 'invalid' | 'conflict' | 'same-only' | null>('theme.importCheck');
const fonts = z.object({ ui: z.string().optional(), code: z.string().optional() });
const role = z.string().regex(/^[a-zA-Z][a-zA-Z0-9]*$/).max(64);
const color = z.string().regex(/^#(?:[\da-f]{3}|[\da-f]{4}|[\da-f]{6}|[\da-f]{8})$/i);
const importing = z.object({
  metadata: z.object({
    name: z.string().trim().min(1).max(160), author: z.string().max(160).optional(),
    variant: z.enum(['light', 'dark']), description: z.string().max(1024).default(''),
    version: z.string().max(40).default('1.0.0'), tags: z.array(z.string().max(40)).max(16).default([]),
  }),
  colors: z.record(role, z.record(role, z.union([color, z.record(role, color)]))),
});
const code = (error: unknown) => error && typeof error === 'object' && 'code' in error ? error.code : undefined;
const absent = (error: unknown) => {
  if (code(error) !== 'ENOENT') throw error;
  return null;
};
export class ThemeImportStorageError extends Error {
  code: string;
  status: number;
  constructor(reason: string, status: number) {
    super(reason);
    this.code = reason;
    this.status = status;
  }
}
const invalid = () => new ThemeImportStorageError('invalid', 400);
const conflict = () => new ThemeImportStorageError('conflict', 409);

export const createThemeRuntime: typeof API.createThemeRuntime = dependencies => {
  const { fsPromises: fs, path, themesDir, maxThemeJsonBytes: max, logger } = dependencies;
  const file = (name: string) => path.join(themesDir, name);
  const ensure = () => fs.mkdir(themesDir, { recursive: true });
  const entries = () => fs.readdir(themesDir, { withFileTypes: true });
  const cache = new Map<string, Theme>();
  const changes = new Set<(user: boolean) => void>();
  const notify = (user: boolean) => { for (const listener of changes) listener(user); };
  const assets = createThemeAssets(dependencies);
  const normalizeThemeJson: Runtime['normalizeThemeJson'] = raw => normalize(raw, copy);
  async function revisions(theme: Theme) {
    const result = { ...theme };
    delete result.backgroundImageRevision;
    delete result.fontFileRevisions;
    const name = themeBackgroundImage(theme);
    if (name !== undefined) {
      const image = await assets.assetFile(name, BACKGROUND_IMAGE);
      if (image) result.backgroundImageRevision = image.revision;
      else logger.warn(`[themes] ${theme.metadata.id}: background.image must name a PNG, JPEG or WebP file of at most 16 MB beside the theme file`);
    }
    if (theme.fontFiles !== undefined) {
      const info = await assets.fontFileRevisions(fonts.safeParse(theme.fontFiles).data ?? {});
      if (Object.keys(info.revisions).length) result.fontFileRevisions = info.revisions;
      if (info.missing.length) logger.warn(`[themes] ${theme.metadata.id}: fontFiles.${info.missing.join(', fontFiles.')} must name a WOFF2, WOFF, TTF or OTF file of at most 8 MB beside the theme file`);
    }
    return result;
  }
  async function load(name: string) {
    try {
      const stat = await fs.stat(file(name));
      if (!stat.isFile()) return undefined;
      if (stat.size > max) {
        logger.warn(`[themes] ${name} is too large (${stat.size} bytes)`);
        return null;
      }
      const theme = normalizeThemeJson(JSON.parse(await fs.readFile(file(name), 'utf8')));
      if (!theme) logger.warn(`[themes] ${name} is not a valid theme`);
      return theme;
    } catch (error) {
      logger.warn(`[themes] Failed to read ${name}:`, error);
      return null;
    }
  }
  async function readCustomThemesFromDisk() {
    const result = new Map<string, Theme>();
    const seen = new Set<string>();
    try {
      for (const entry of await entries()) {
        const { name } = entry;
        if ((!entry.isFile() && !entry.isSymbolicLink()) || !name.toLowerCase().endsWith('.json')) continue;
        const current = await load(name);
        if (current === undefined) continue;
        seen.add(name);
        if (current) cache.set(name, current);
        const theme = current ?? cache.get(name);
        if (!theme) continue;
        if (!current) logger.warn(`[themes] Keeping the last valid version of ${name}`);
        const { id } = theme.metadata;
        if (result.has(id)) logger.warn(`[themes] Skip ${name}: duplicate theme id "${id}"`);
        else result.set(id, await revisions(theme));
      }
      for (const name of cache.keys()) if (!seen.has(name)) cache.delete(name);
      return [...result.values()];
    } catch (error) {
      if (code(error) === 'ENOENT') {
        cache.clear();
        return [];
      }
      logger.warn('[themes] Failed to list custom themes dir:', error);
      throw error;
    }
  }
  const packages = createThemePackages({
    ...dependencies, normalizeThemeJson, listThemes: readCustomThemesFromDisk, readAsset: assets.readAsset,
  });
  const find = async (id: string) => (await readCustomThemesFromDisk()).find(theme => theme.metadata.id === id);
  const readSyncThemes: Runtime['readSyncThemes'] = async imageId => {
    const themes: SyncMap = new Map();
    for (const entry of await entries().catch(absent) ?? []) {
      if (!entry.name.toLowerCase().endsWith('.json')) continue;
      if (!entry.isFile()) throw new Error('Custom theme is not a regular file');
      const document = jsonObjectSchema.parse(JSON.parse(await fs.readFile(file(entry.name), 'utf8')));
      const theme = normalizeThemeJson(document);
      if (!theme || themes.has(theme.metadata.id)) throw new Error('Invalid or duplicate custom theme');
      const imageName = themeBackgroundImage(theme);
      let image = null;
      let imageStamp = null;
      if (imageName && BACKGROUND_IMAGE.name.test(imageName) && !imageName.includes(':')) {
        const stat = await fs.lstat(file(imageName)).catch(absent);
        if (stat) {
          if (!stat.isFile() || stat.size > BACKGROUND_IMAGE.maxBytes) throw new Error('Invalid theme background file');
          imageStamp = `${imageName}:${stat.size}:${stat.mtimeMs}:${stat.ctimeMs}`;
          if (imageId === theme.metadata.id) {
            image = (await assets.readAsset(imageName, BACKGROUND_IMAGE))?.bytes;
            if (!image) throw new Error('Invalid or unreadable theme background');
          }
        }
      }
      themes.set(theme.metadata.id, { name: entry.name, document, image, imageName, imageStamp });
    }
    return themes;
  };
  const importTheme: Runtime['importTheme'] = (id, mutate) => packages.serialize(async () => {
    const themes = await readSyncThemes(id);
    const { document, background, result } = mutate(themes);
    const current = themes.get(id);
    const name = current?.name ?? `${id}.json`;
    if (document && normalizeThemeJson(document)?.metadata.id !== id) throw invalid();
    let decision = policy(id, themes, document, background, themeBackgroundImage, name);
    if (decision === 'pending-background' && document) {
      if (!await assets.readAsset(themeBackgroundImage(document), BACKGROUND_IMAGE)) throw new ThemeImportStorageError(decision, 409);
      decision = policy(id, themes, document, background, themeBackgroundImage, name, true);
    }
    if (decision === 'invalid' || (background && !BACKGROUND_IMAGE.name.test(background.name))) throw invalid();
    if (decision === 'conflict') throw conflict();
    let replaced: Buffer | null = null;
    if (background?.image) {
      const { name: filename, image } = background;
      if (image.length > BACKGROUND_IMAGE.maxBytes || !BACKGROUND_IMAGE.sniff(image)) throw invalid();
      const stat = await fs.lstat(file(filename)).catch(absent);
      if (stat) {
        if (!stat.isFile() || stat.size > BACKGROUND_IMAGE.maxBytes) throw conflict();
        replaced = await fs.readFile(file(filename));
        if (decision === 'same-only' && !replaced.equals(image)) throw conflict();
      }
      await ensure();
      await packages.writeAtomically(filename, image);
    }
    try {
      if (document === null && current) await fs.unlink(file(current.name));
      if (document) {
        await ensure();
        await packages.writeAtomically(name, JSON.stringify(document, null, 2));
      }
    } catch (error) {
      if (background?.image) {
        if (replaced) await packages.writeAtomically(background.name, replaced);
        else await fs.unlink(file(background.name));
      }
      throw error;
    }
    if (background && !background.image && current?.image && document !== null) await fs.unlink(file(background.name));
    if (document !== undefined || background) notify(false);
    return result;
  });
  const saveImportedTheme: Runtime['saveImportedTheme'] = raw => packages.serialize(async () => {
    const parsed = importing.safeParse(raw);
    if (!parsed.success) throw invalid();
    const normalized = normalizeThemeJson({ ...parsed.data, metadata: { ...parsed.data.metadata, id: 'import' } });
    if (!normalized) throw invalid();
    const digest = createHash('sha256').update(JSON.stringify(parsed.data)).digest('hex').slice(0, 24);
    const theme = { ...normalized, metadata: { ...normalized.metadata, id: `imported-vscode-${digest}` } };
    const contents = `${JSON.stringify(theme, null, 2)}\n`;
    if (Buffer.byteLength(contents) > max) throw new ThemeImportStorageError('size', 413);
    await ensure();
    const temp = file(`${randomUUID()}.tmp`);
    const target = file(`${theme.metadata.id}.json`);
    try {
      await fs.writeFile(temp, contents, { flag: 'wx', mode: 0o600 });
      try { await fs.link(temp, target); } catch (error) {
        if (code(error) !== 'EEXIST') throw error;
        if (await fs.readFile(target, 'utf8') !== contents) throw conflict();
      }
      notify(true);
      return theme;
    } finally {
      await fs.unlink(temp).catch(error => {
        if (code(error) !== 'ENOENT') logger.warn('[themes] Failed to clean import temporary file');
      });
    }
  });
  const deleteImportedTheme: Runtime['deleteImportedTheme'] = id => packages.serialize(async () => {
    if (typeof id !== 'string' || !id.trim() || id.trim().length > 256) throw invalid();
    const matches: string[] = [];
    let failure;
    for (const entry of await entries().catch(absent) ?? []) {
      if (!entry.isFile() || !entry.name.toLowerCase().endsWith('.json')) continue;
      const target = file(entry.name);
      let text;
      try {
        const stat = await fs.lstat(target);
        if (!stat.isFile() || stat.isSymbolicLink() || stat.size > max) continue;
        text = await fs.readFile(target, 'utf8');
      } catch (error) {
        if (code(error) !== 'ENOENT') failure = error;
        continue;
      }
      let theme;
      try { theme = normalizeThemeJson(JSON.parse(text)); } catch { theme = null; }
      if ((theme ?? cache.get(entry.name))?.metadata.id === id) matches.push(target);
    }
    if (matches.length > 1) throw conflict();
    if (!matches[0]) {
      if (failure) throw failure;
      return;
    }
    await fs.unlink(matches[0]);
    await packages.removePackageAssets(id);
    notify(true);
  });
  return {
    normalizeThemeJson, readCustomThemesFromDisk, readSyncThemes, importTheme, saveImportedTheme, deleteImportedTheme,
    subscribeChanges(listener) {
      changes.add(listener);
      return () => { changes.delete(listener); };
    },
    async readThemeBackgroundImage(id) {
      const theme = await find(id);
      return theme ? assets.readAsset(themeBackgroundImage(theme), BACKGROUND_IMAGE) : null;
    },
    async readThemeFont(id, slot) {
      const theme = await find(id);
      return theme ? assets.readAsset(fonts.safeParse(theme.fontFiles).data?.[slot], FONT_FILE) : null;
    },
    async installThemePackage(bytes, options) {
      const installed = await packages.install(bytes, options);
      notify(true);
      return installed;
    },
    inspectThemePackage: packages.inspect, downloadThemePackage: packages.download, exportThemePackage: packages.exportPackage,
    async materializeAuthoringCommands(instanceDir) {
      return { [THEME_AUTHORING_COMMAND]: await materializeThemeAuthoringSkill({ ...dependencies, instanceDir }) };
    },
  };
};
