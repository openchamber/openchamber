import fs from 'node:fs/promises';
import path from 'node:path';

import { jsonObjectSchema, logicalKey, logicalKeyComponents } from '@openchamber/account-core';
import { z } from 'zod';

import { BACKGROUND_IMAGE, themeBackgroundImage } from '../../appearance/theme-assets.js';
import { ThemeImportStorageError, type ThemeImportPlan } from '../../appearance/theme-runtime.js';
import { createThemeFolderWatch } from '../../appearance/theme-watch.js';
import type { ApplyOp, ApplyResult, ItemBody, Listing, SyncAdapter } from '../contracts.js';
import { itemRevision, libraryDefaults, snapshotLibrary } from './library-store.js';
import type { AccountSyncServices } from './services.js';
import { fileItem, jsonItem, parseJsonItem, revisionOf, safeFileComponent } from './support.js';

const imageFileName = z.string().refine((value) => safeFileComponent(value) && BACKGROUND_IMAGE.name.test(value));

const portableTheme = (document: ReturnType<typeof jsonObjectSchema.parse>) => {
  const { fontFiles: _fonts, fontFileRevisions: _fontRevisions, backgroundImageRevision: _imageRevision, ...theme } = document;
  const background = jsonObjectSchema.safeParse(theme.background);
  if (background.success) {
    const { image, ...rest } = background.data;
    if (image !== undefined && !imageFileName.safeParse(image).success) theme.background = rest;
  }
  return theme;
};

const revision = (item: ItemBody) => item.meta.name ? revisionOf(`${item.meta.name}:${itemRevision(item)}`) : itemRevision(item);

export const createThemesAdapter = ({ dataDir, themeRuntime }: Pick<AccountSyncServices, 'dataDir' | 'themeRuntime'>): SyncAdapter => {
  type StoredTheme = Awaited<ReturnType<typeof themeRuntime.readSyncThemes>> extends Map<string, infer Theme> ? Theme : never;
  const themeItem = (theme: StoredTheme, background: boolean) => {
    if (!background) return jsonItem(portableTheme(theme.document));
    const name = imageFileName.safeParse(theme.imageName);
    return theme.image && name.success ? fileItem(theme.image, { name: name.data }) : null;
  };
  const adapter: SyncAdapter = {
    ...libraryDefaults,
    namespace: 'themes',
    async list() {
      const items: Listing['items'] = [];
      for (const [id, theme] of await themeRuntime.readSyncThemes()) {
        if (!safeFileComponent(id)) continue;
        const item = themeItem(theme, false);
        if (item) items.push({ key: logicalKey(id), scope: 'global', fingerprint: revision(item) });
        if (theme.imageStamp && imageFileName.safeParse(theme.imageName).success) {
          items.push({ key: logicalKey(id, 'background'), scope: 'global', fingerprint: theme.imageStamp });
        }
      }
      return { scopes: [{ id: 'global', complete: true }], items };
    },
    async read(key) {
      const [id, part] = logicalKeyComponents(key);
      const theme = id && (await themeRuntime.readSyncThemes(part === 'background' ? id : undefined)).get(id);
      const item = theme ? themeItem(theme, part === 'background') : null;
      if (!item) throw new Error('Custom theme or background disappeared');
      return { item, revision: revision(item) };
    },
    async apply(ops) {
      const results: ApplyResult[] = [];
      const groups = new Map<string, { theme?: ApplyOp; image?: ApplyOp }>();
      for (const op of ops) {
        const [id, part, ...rest] = logicalKeyComponents(op.key);
        if (!id || !safeFileComponent(id) || rest.length || (part !== undefined && part !== 'background')
          || op.key !== (part ? logicalKey(id, part) : logicalKey(id)) || op.scope !== 'global') {
          results.push({ key: op.key, result: 'rejected', reason: 'Invalid theme key' });
          continue;
        }
        const batch = groups.get(id) ?? {};
        if (part) batch.image = op;
        else batch.theme = op;
        groups.set(id, batch);
      }
      for (const [id, { theme, image }] of groups) {
        const batch = [theme, image].filter((op) => op !== undefined);
        try {
          results.push(...await themeRuntime.importTheme<ApplyResult[]>(id, (themes) => {
            const current = themes.get(id);
            const changed = batch.filter((op) => {
              const item = current ? themeItem(current, op === image) : null;
              return (item ? revision(item) : null) !== op.expectedRevision;
            });
            if (changed.length) return {
              result: batch.map((op) => changed.includes(op) ? { key: op.key, result: 'changed' }
                : { key: op.key, result: 'deferred', reason: 'The other part of the theme changed locally' }),
            };
            const change: ThemeImportPlan<ApplyResult[]> = {
              result: batch.map((op) => ({ key: op.key, result: 'applied', revision: op.type === 'put' ? revision(op.item) : null })),
            };
            if (theme) {
              change.document = theme.type === 'put' ? portableTheme(parseJsonItem(theme.item, jsonObjectSchema)) : null;
              if (change.document && current?.document.fontFiles) change.document.fontFiles = current.document.fontFiles;
            }
            if (!image) return change;
            const nextName = change.document ? themeBackgroundImage(change.document) : current?.imageName;
            if (image.type === 'put') {
              const name = imageFileName.safeParse(image.item.meta.name);
              if (!name.success || name.data !== nextName || change.document === null) return {
                result: batch.map((op) => ({ key: op.key, result: 'deferred', reason: 'Theme refers to a different background file' })),
              };
              change.background = { name: name.data, image: Buffer.from(image.item.body) };
            } else if (current?.imageName && current.imageName === nextName && change.document !== null) {
              change.background = { name: current.imageName, image: null };
            }
            return change;
          }));
        } catch (error) {
          if (!(error instanceof ThemeImportStorageError) || error.status !== 409) throw error;
          const reason = error.code === 'pending-background'
            ? 'The replacement background has not arrived' : 'A local theme or image already uses this file';
          results.push(...batch.map((op): ApplyResult => ({ key: op.key, result: 'deferred', reason })));
        }
      }
      return results;
    },
    watch(markDirty) {
      const stopChanges = themeRuntime.subscribeChanges((user) => markDirty(user ? { origin: 'user' } : undefined));
      const watcher = createThemeFolderWatch({ fsPromises: fs, path, themesDir: path.join(dataDir, 'themes'), onChange: () => markDirty() });
      return () => { stopChanges(); watcher.stop(); };
    },
    async snapshot(dir) {
      const items = new Map<string, ItemBody>();
      for (const { key } of (await adapter.list()).items) items.set(key, (await adapter.read(key)).item);
      await snapshotLibrary(dir, items);
    },
  };
  return adapter;
};
