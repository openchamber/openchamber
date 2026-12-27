import { createHash, randomUUID } from 'node:crypto';
import { z } from 'zod';
import { jsonObjectSchema } from '@openchamber/account-core';
import type fs from 'node:fs/promises';
import type nodePath from 'node:path';
import type { JsonValue } from '../shared/json-values.js';
import type { Request } from '../shared/http-contracts.js';
import { isString } from '../shared/object-guards.js';
import { THEME_AUTHORING_COMMAND, materializeThemeAuthoringSkill } from './theme-authoring.js';
import { BACKGROUND_IMAGE, FONT_FILE, createThemeAssets, themeBackgroundImage, type ThemeFontSlot } from './theme-assets.js';
import { createThemePackages } from './theme-package.js';

export interface ThemeRuntimeDependencies {
  fsPromises: Pick<typeof fs, 'stat' | 'lstat' | 'open' | 'readFile' | 'readdir' | 'mkdir' | 'writeFile' | 'link' | 'unlink' | 'rename'>;
  path: Pick<typeof nodePath, 'join'>;
  themesDir: string;
  maxThemeJsonBytes: number;
  logger: Pick<Console, 'warn'>;
}

export type ThemeImportPlan<Result> = {
  result: Result;
  document?: z.output<typeof jsonObjectSchema> | null;
  background?: { image: Buffer | null; name: string };
};

export interface NormalizedTheme {
  colors?: unknown;
  background?: unknown;
  backgroundImageRevision?: string;
  fontFiles?: unknown;
  fontFileRevisions?: Partial<Record<ThemeFontSlot, string>>;
  metadata: {
    id: string;
    name: string;
    description: string;
    version: string;
    variant: 'light' | 'dark';
    tags: string[];
  };
}

interface ThemeFileInput {
  metadata?: unknown;
  colors?: unknown;
}

interface ThemeMetadataInput {
  id?: unknown;
  name?: unknown;
  variant?: unknown;
  tags?: unknown;
  description?: unknown;
  version?: unknown;
}

interface ThemeColorsInput {
  primary?: unknown;
  surface?: unknown;
  interactive?: unknown;
  status?: unknown;
  syntax?: unknown;
}

interface ThemeColorRoles {
  base?: unknown;
  background?: unknown;
  foreground?: unknown;
  muted?: unknown;
  mutedForeground?: unknown;
  elevated?: unknown;
  border?: unknown;
  error?: unknown;
  warning?: unknown;
  success?: unknown;
  info?: unknown;
  keyword?: unknown;
  string?: unknown;
  number?: unknown;
  function?: unknown;
  variable?: unknown;
  type?: unknown;
  comment?: unknown;
  operator?: unknown;
}

const isThemeFileInput = (value: unknown): value is ThemeFileInput & object => Boolean(value) && typeof value === 'object';
const isThemeMetadataInput = (value: unknown): value is ThemeMetadataInput => Boolean(value) && typeof value === 'object';
const isThemeColorsInput = (value: unknown): value is ThemeColorsInput => Boolean(value) && typeof value === 'object';
const isThemeSyntaxInput = (value: unknown): value is Pick<ThemeColorRoles, 'base'> => Boolean(value) && typeof value === 'object';
const hasThemeColorRoles = (value: unknown): value is ThemeColorRoles => Boolean(value);
const hasFileErrorCode = (value: unknown): value is { code?: unknown } => Boolean(value) && typeof value === 'object';

const color = z.string().regex(/^#(?:[\da-f]{3}|[\da-f]{4}|[\da-f]{6}|[\da-f]{8})$/i);
const role = z.string().regex(/^[a-zA-Z][a-zA-Z0-9]*$/).max(64);
const importedThemeSchema = z.object({
  metadata: z.object({
    name: z.string().trim().min(1).max(160),
    author: z.string().max(160).optional(),
    variant: z.enum(['light', 'dark']),
    description: z.string().max(1024).default(''),
    version: z.string().max(40).default('1.0.0'),
    tags: z.array(z.string().max(40)).max(16).default([]),
  }),
  colors: z.record(role, z.record(role, z.union([color, z.record(role, color)]))),
});
const fileErrorSchema = z.object({ code: z.string() });
const fontFilesSchema = z.object({ ui: z.string().optional(), code: z.string().optional() });

export class ThemeImportStorageError extends Error {
  code: string;
  status: number;

  constructor(code: string, status: number) {
    super(code);
    this.code = code;
    this.status = status;
  }
}

export const createThemeRuntime = (dependencies: ThemeRuntimeDependencies) => {
  const {
    fsPromises,
    path,
    themesDir,
    maxThemeJsonBytes,
    logger,
  } = dependencies;

  const isNonEmptyString = (value: unknown): value is string => typeof value === 'string' && value.trim().length > 0;
  const isValidThemeColor = isNonEmptyString;

  const normalizeThemeJson = (raw: JsonValue): NormalizedTheme | null => {
    if (!isThemeFileInput(raw)) {
      return null;
    }

    const metadata = isThemeMetadataInput(raw.metadata) ? raw.metadata : null;
    const colors = isThemeColorsInput(raw.colors) ? raw.colors : null;
    if (!metadata || !colors) {
      return null;
    }

    const id = metadata.id;
    const name = metadata.name;
    const variant = metadata.variant;
    if (!isNonEmptyString(id) || !isNonEmptyString(name) || (variant !== 'light' && variant !== 'dark')) {
      return null;
    }

    const primary = colors.primary;
    const surface = colors.surface;
    const interactive = colors.interactive;
    const status = colors.status;
    const syntax = colors.syntax;
    const syntaxBase = isThemeSyntaxInput(syntax) ? syntax.base : null;

    if (!hasThemeColorRoles(primary) || !hasThemeColorRoles(surface) || !hasThemeColorRoles(interactive) || !hasThemeColorRoles(status) || !hasThemeColorRoles(syntaxBase)) {
      return null;
    }

    const required = [
      primary.base,
      surface.background,
      surface.foreground,
      surface.muted,
      surface.mutedForeground,
      surface.elevated,
      interactive.border,
      status.error,
      status.warning,
      status.success,
      status.info,
      syntaxBase.keyword,
      syntaxBase.string,
      syntaxBase.number,
      syntaxBase.function,
      syntaxBase.variable,
      syntaxBase.type,
      syntaxBase.comment,
      syntaxBase.operator,
    ];

    if (!required.every(isValidThemeColor)) {
      return null;
    }

    const tags = Array.isArray(metadata.tags)
      ? metadata.tags.filter(isNonEmptyString)
      : [];

    return {
      ...raw,
      metadata: {
        ...metadata,
        id: id.trim(),
        name: name.trim(),
        description: isString(metadata.description) ? metadata.description : '',
        version: isString(metadata.version) && metadata.version.trim().length > 0 ? metadata.version : '1.0.0',
        variant,
        tags,
      },
    };
  };

  const lastValidThemes = new Map<string, NormalizedTheme>();
  const changeListeners = new Set<(user: boolean) => void>();
  const notifyChanges = (user: boolean) => { for (const listener of changeListeners) listener(user); };

  const assets = createThemeAssets({ fsPromises, path, themesDir });

  const withAssetRevisions = async (theme: NormalizedTheme): Promise<NormalizedTheme> => {
    const rest = { ...theme };
    delete rest.backgroundImageRevision;
    delete rest.fontFileRevisions;
    const image = themeBackgroundImage(theme);
    if (image !== undefined) {
      const file = await assets.assetFile(image, BACKGROUND_IMAGE);
      if (file) rest.backgroundImageRevision = file.revision;
      else logger.warn(`[themes] ${theme.metadata.id}: background.image must name a PNG, JPEG or WebP file of at most 16 MB beside the theme file`);
    }
    if (theme.fontFiles !== undefined) {
      const { revisions, missing } = await assets.fontFileRevisions((fontFilesSchema.safeParse(theme.fontFiles).data ?? {}));
      if (Object.keys(revisions).length > 0) rest.fontFileRevisions = revisions;
      if (missing.length > 0) logger.warn(`[themes] ${theme.metadata.id}: fontFiles.${missing.join(', fontFiles.')} must name a WOFF2, WOFF, TTF or OTF file of at most 8 MB beside the theme file`);
    }
    return rest;
  };

  const readThemeFile = async (name: string) => {
    const filePath = path.join(themesDir, name);
    try {
      const stat = await fsPromises.stat(filePath);
      if (!stat.isFile()) return undefined;
      if (stat.size > maxThemeJsonBytes) {
        logger.warn(`[themes] ${name} is too large (${stat.size} bytes)`);
        return null;
      }
      const normalized = normalizeThemeJson(JSON.parse(await fsPromises.readFile(filePath, 'utf8')));
      if (!normalized) logger.warn(`[themes] ${name} is not a valid theme`);
      return normalized;
    } catch (error) {
      logger.warn(`[themes] Failed to read ${name}:`, error);
      return null;
    }
  };

  const readCustomThemesFromDisk = async () => {
    try {
      const entries = await fsPromises.readdir(themesDir, { withFileTypes: true });
      const themes: NormalizedTheme[] = [];
      const seen = new Set<string>();
      const listed = new Set<string>();

      for (const entry of entries) {
        if (!entry.isFile() && !entry.isSymbolicLink()) continue;
        if (!entry.name.toLowerCase().endsWith('.json')) continue;

        const loaded = await readThemeFile(entry.name);
        if (loaded === undefined) continue;
        listed.add(entry.name);
        if (loaded) lastValidThemes.set(entry.name, loaded);
        const theme = loaded ?? lastValidThemes.get(entry.name);
        if (!theme) continue;
        if (!loaded) logger.warn(`[themes] Keeping the last valid version of ${entry.name}`);

        const id = theme.metadata.id;
        if (seen.has(id)) {
          logger.warn(`[themes] Skip ${entry.name}: duplicate theme id "${id}"`);
          continue;
        }

        seen.add(id);
        themes.push(await withAssetRevisions(theme));
      }

      for (const name of lastValidThemes.keys()) {
        if (!listed.has(name)) lastValidThemes.delete(name);
      }

      return themes;
    } catch (error) {
      if (hasFileErrorCode(error) && error.code === 'ENOENT') {
        lastValidThemes.clear();
        return [];
      }
      logger.warn('[themes] Failed to list custom themes dir:', error);
      throw error;
    }
  };

  const saveImportedTheme = (raw: Request['body']) => packages.serialize(async () => {
    const parsed = importedThemeSchema.safeParse(raw);
    if (!parsed.success) throw new ThemeImportStorageError('invalid', 400);
    const normalized = normalizeThemeJson({ ...parsed.data, metadata: { ...parsed.data.metadata, id: 'import' } });
    if (!normalized) throw new ThemeImportStorageError('invalid', 400);
    const digest = createHash('sha256').update(JSON.stringify(parsed.data)).digest('hex').slice(0, 24);
    const theme = { ...normalized, metadata: { ...normalized.metadata, id: `imported-vscode-${digest}` } };
    const contents = `${JSON.stringify(theme, null, 2)}\n`;
    if (Buffer.byteLength(contents, 'utf8') > maxThemeJsonBytes) throw new ThemeImportStorageError('size', 413);
    await fsPromises.mkdir(themesDir, { recursive: true });
    const target = path.join(themesDir, `${theme.metadata.id}.json`);
    const temporary = path.join(themesDir, `${randomUUID()}.tmp`);
    try {
      await fsPromises.writeFile(temporary, contents, { flag: 'wx', mode: 0o600 });
      try {
        await fsPromises.link(temporary, target);
      } catch (error) {
        const parsedError = fileErrorSchema.safeParse(error);
        if (!parsedError.success || parsedError.data.code !== 'EEXIST') throw error;
        if (await fsPromises.readFile(target, 'utf8') !== contents) throw new ThemeImportStorageError('conflict', 409);
      }
      notifyChanges(true);
      return theme;
    } finally {
      await fsPromises.unlink(temporary).catch((error) => {
        const parsedError = fileErrorSchema.safeParse(error);
        if (!parsedError.success || parsedError.data.code !== 'ENOENT') logger.warn('[themes] Failed to clean import temporary file');
      });
    }
  });

  const findTheme = async (id: string) => (await readCustomThemesFromDisk()).find((candidate) => candidate.metadata.id === id);

  const readThemeBackgroundImage = async (id: string) => {
    const theme = await findTheme(id);
    return theme ? assets.readAsset(themeBackgroundImage(theme), BACKGROUND_IMAGE) : null;
  };

  const readThemeFont = async (id: string, slot: ThemeFontSlot) => {
    const theme = await findTheme(id);
    return theme ? assets.readAsset((fontFilesSchema.safeParse(theme.fontFiles).data ?? {})[slot], FONT_FILE) : null;
  };

  const packages = createThemePackages({
    fsPromises, path, themesDir, maxThemeJsonBytes, normalizeThemeJson,
    listThemes: readCustomThemesFromDisk,
    readAsset: assets.readAsset,
  });

  const installThemePackage = async (bytes: Buffer, options: { digest: string; replace: { id: string; revision: string } | null }) => {
    const installed = await packages.install(bytes, options);
    notifyChanges(true);
    return installed;
  };

  const readSyncThemes = async (imageId?: string) => {
    const entries = await fsPromises.readdir(themesDir, { withFileTypes: true }).catch((error: Error) => {
      if (fileErrorSchema.safeParse(error).data?.code === 'ENOENT') return [];
      throw error;
    });
    const themes = new Map<string, { name: string; document: z.output<typeof jsonObjectSchema>; imageName: string | undefined; image: Buffer | null; imageStamp: string | null }>();
    for (const entry of entries) {
      if (!entry.name.toLowerCase().endsWith('.json')) continue;
      if (!entry.isFile()) throw new Error('Custom theme is not a regular file');
      const document = jsonObjectSchema.parse(JSON.parse(await fsPromises.readFile(path.join(themesDir, entry.name), 'utf8')));
      const theme = normalizeThemeJson(document);
      if (!theme || themes.has(theme.metadata.id)) throw new Error('Invalid or duplicate custom theme');
      const imageName = themeBackgroundImage(theme);
      let image = null;
      let imageStamp = null;
      if (imageName && BACKGROUND_IMAGE.name.test(imageName) && !imageName.includes(':')) {
        const stat = await fsPromises.lstat(path.join(themesDir, imageName)).catch((error: Error) => {
          if (fileErrorSchema.safeParse(error).data?.code === 'ENOENT') return null;
          throw error;
        });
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

  const importTheme = <Result>(id: string, mutate: (current: Awaited<ReturnType<typeof readSyncThemes>>) => ThemeImportPlan<Result>) => packages.serialize(async () => {
    const themes = await readSyncThemes(id);
    const { result, document, background } = mutate(themes);
    const current = themes.get(id);
    const name = current?.name ?? `${id}.json`;
    if (document) {
      if (normalizeThemeJson(document)?.metadata.id !== id) throw new ThemeImportStorageError('invalid', 400);
      if (!current && [...themes.values()].some((theme) => theme.name.toLowerCase() === name.toLowerCase())) {
        throw new ThemeImportStorageError('conflict', 409);
      }
      const nextImage = themeBackgroundImage(document);
      if (current?.image && nextImage && current.imageName !== nextImage && background?.name !== nextImage
        && !await assets.readAsset(nextImage, BACKGROUND_IMAGE)) {
        throw new ThemeImportStorageError('pending-background', 409);
      }
    }
    let replaced: Buffer | null = null;
    if (background) {
      const { name: filename, image } = background;
      const reference = image && document ? themeBackgroundImage(document) : current?.imageName;
      if (!BACKGROUND_IMAGE.name.test(filename) || filename.includes(':') || reference !== filename) throw new ThemeImportStorageError('invalid', 400);
      const shared = [...themes].some(([key, theme]) => key !== id && theme.imageName?.toLowerCase() === filename.toLowerCase());
      if (shared && !image) throw new ThemeImportStorageError('conflict', 409);
      if (image) {
        if (image.length > BACKGROUND_IMAGE.maxBytes || !BACKGROUND_IMAGE.sniff(image)) throw new ThemeImportStorageError('invalid', 400);
        const existing = await fsPromises.lstat(path.join(themesDir, filename)).catch((error: Error) => {
          if (fileErrorSchema.safeParse(error).data?.code === 'ENOENT') return null;
          throw error;
        });
        if (existing) {
          if (!existing.isFile() || existing.size > BACKGROUND_IMAGE.maxBytes) throw new ThemeImportStorageError('conflict', 409);
          replaced = await fsPromises.readFile(path.join(themesDir, filename));
          if ((shared || current?.imageName !== filename) && !replaced.equals(image)) throw new ThemeImportStorageError('conflict', 409);
        }
        await fsPromises.mkdir(themesDir, { recursive: true });
        await packages.writeAtomically(filename, image);
      }
    }
    try {
      if (document === null) {
        if (current) await fsPromises.unlink(path.join(themesDir, current.name));
      } else if (document) {
        await fsPromises.mkdir(themesDir, { recursive: true });
        await packages.writeAtomically(name, JSON.stringify(document, null, 2));
      }
    } catch (error) {
      if (background?.image) {
        if (replaced) await packages.writeAtomically(background.name, replaced);
        else await fsPromises.unlink(path.join(themesDir, background.name));
      }
      throw error;
    }
    if (background && !background.image && current?.image && document !== null) {
      await fsPromises.unlink(path.join(themesDir, background.name));
    }
    if (document !== undefined || background) notifyChanges(false);
    return result;
  });

  const materializeAuthoringCommands = async (instanceDir: string) => ({
    [THEME_AUTHORING_COMMAND]: await materializeThemeAuthoringSkill({ fsPromises, path, instanceDir, themesDir }),
  });

  return {
    normalizeThemeJson,
    readCustomThemesFromDisk,
    readSyncThemes,
    importTheme,
    subscribeChanges(listener: (user: boolean) => void) {
      changeListeners.add(listener);
      return () => { changeListeners.delete(listener); };
    },
    readThemeBackgroundImage,
    readThemeFont,
    installThemePackage,
    inspectThemePackage: packages.inspect,
    downloadThemePackage: packages.download,
    exportThemePackage: packages.exportPackage,
    materializeAuthoringCommands,
    saveImportedTheme,
    deleteImportedTheme: (id: string | undefined) => packages.serialize(async () => {
      if (!z.string().trim().min(1).max(256).safeParse(id).success) throw new ThemeImportStorageError('invalid', 400);
      const matches: string[] = [];
      let readFailure;
      let entries;
      try { entries = await fsPromises.readdir(themesDir, { withFileTypes: true }); }
      catch (error) {
        if (fileErrorSchema.safeParse(error).data?.code === 'ENOENT') return;
        throw error;
      }
      for (const entry of entries) {
        if (!entry.isFile() || !entry.name.toLowerCase().endsWith('.json')) continue;
        const target = path.join(themesDir, entry.name);
        let text;
        try {
          const stat = await fsPromises.lstat(target);
          if (!stat.isFile() || stat.isSymbolicLink() || stat.size > maxThemeJsonBytes) continue;
          text = await fsPromises.readFile(target, 'utf8');
        } catch (error) {
          if (fileErrorSchema.safeParse(error).data?.code !== 'ENOENT') readFailure = error;
          continue;
        }
        let theme;
        try { theme = normalizeThemeJson(JSON.parse(text)); }
        catch { theme = null; }
        theme ??= lastValidThemes.get(entry.name);
        if (theme?.metadata.id === id) matches.push(target);
      }
      if (matches.length > 1) throw new ThemeImportStorageError('conflict', 409);
      const [match] = matches;
      if (match === undefined) {
        if (readFailure) throw readFailure;
        return;
      }
      await fsPromises.unlink(match);
      if (id !== undefined) await packages.removePackageAssets(id);
      notifyChanges(true);
    }),
  };
};
