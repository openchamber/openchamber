import fs from 'node:fs/promises';
import path from 'node:path';
import { jsonObjectSchema, logicalKey, logicalKeyComponents, type JsonObject } from '@openchamber/account-core';
import { z } from 'zod';
import { binding } from '../../../native.js';
import { BACKGROUND_IMAGE, themeBackgroundImage } from '../../appearance/theme-assets.js';
import { ThemeImportStorageError, type ThemeImportPlan } from '../../appearance/theme-runtime.js';
import { createThemeFolderWatch } from '../../appearance/theme-watch.js';
import { itemRevision, libraryDefaults, snapshotLibrary } from './library-store.js';
import { fileItem, jsonItem, parseJsonItem, revisionOf, safeFileComponent } from './support.js';
import type { createThemesAdapter as Factory } from '../../../../contracts/lib/account-sync/adapters/themes.js';
import type { ApplyOp, ApplyResult, ItemBody, Listing } from '../../../../contracts/lib/account-sync/contracts.js';

type Theme = Awaited<ReturnType<Parameters<typeof Factory>[0]['themeRuntime']['readSyncThemes']>> extends Map<string, infer T> ? T : never;
type Batch = { theme?: ApplyOp; image?: ApplyOp };
type Outcome = 'invalid' | 'changed' | 'other' | 'image' | 'pending' | 'conflict' | 'applied';
const imageName = z.string().refine(value => safeFileComponent(value) && BACKGROUND_IMAGE.name.test(value));
const group = binding<(op: ApplyOp, parts: string[], valid: typeof safeFileComponent, key: typeof logicalKey,
  groups: Map<string, Batch>) => boolean>('account.themeGroup');
const outcome = binding<(op: ApplyOp, status: Outcome, hash?: typeof revision) => ApplyResult>('account.themeResult');
const select = binding<(doc: JsonObject | null | undefined, current: string | null | undefined,
  read: typeof themeBackgroundImage, kind: string, name?: string) => string | null | undefined>('account.themeImage');
function portable({ fontFiles: _fonts, fontFileRevisions: _versions, backgroundImageRevision: _image, ...doc }: JsonObject) {
  const parsed = jsonObjectSchema.safeParse(doc.background);
  if (parsed.success) {
    const { image, ...rest } = parsed.data;
    if (image !== undefined && !imageName.safeParse(image).success) doc.background = rest;
  }
  return doc;
}
const revision = (item: ItemBody) => item.meta.name ? revisionOf(`${item.meta.name}:${itemRevision(item)}`) : itemRevision(item);
function encode(theme: Theme, background: boolean) {
  if (!background) return jsonItem(portable(theme.document));
  const name = imageName.safeParse(theme.imageName);
  return name.success && theme.image ? fileItem(theme.image, { name: name.data }) : null;
}
function plan(current: Theme | undefined, { theme, image }: Batch, batch: ApplyOp[]): ThemeImportPlan<ApplyResult[]> {
  const changed = batch.filter(op => {
    const item = current && encode(current, op === image);
    return (item ? revision(item) : null) !== op.expectedRevision;
  });
  if (changed.length) return { result: batch.map(op => outcome(op, changed.includes(op) ? 'changed' : 'other')) };
  const change: ThemeImportPlan<ApplyResult[]> = { result: batch.map(op => outcome(op, 'applied', revision)) };
  if (theme) {
    change.document = theme.type === 'put' ? portable(parseJsonItem(theme.item, jsonObjectSchema)) : null;
    if (change.document && current?.document.fontFiles) change.document.fontFiles = current.document.fontFiles;
  }
  if (image) {
    const incoming = image.type === 'put' ? imageName.safeParse(image.item.meta.name).data : undefined;
    const name = select(change.document, current?.imageName, themeBackgroundImage, image.type, incoming);
    if (name === null) return { result: batch.map(op => outcome(op, 'image')) };
    if (name) change.background = { name, image: image.type === 'put' ? Buffer.from(image.item.body) : null };
  }
  return change;
}
export const createThemesAdapter: typeof Factory = ({ dataDir, themeRuntime: store }) => {
  const adapter: ReturnType<typeof Factory> = {
    ...libraryDefaults, namespace: 'themes',
    async list() {
      const items: Listing['items'] = [];
      for (const [id, theme] of await store.readSyncThemes()) {
        if (!safeFileComponent(id)) continue;
        const item = encode(theme, false);
        if (item) items.push({ key: logicalKey(id), scope: 'global', fingerprint: revision(item) });
        if (theme.imageStamp && imageName.safeParse(theme.imageName).success) {
          items.push({ key: logicalKey(id, 'background'), scope: 'global', fingerprint: theme.imageStamp });
        }
      }
      return { scopes: [{ id: 'global', complete: true }], items };
    },
    async read(key) {
      const [id, part] = logicalKeyComponents(key);
      const background = part === 'background';
      const theme = id && (await store.readSyncThemes(background ? id : undefined)).get(id);
      const item = theme && encode(theme, background);
      if (!item) throw new Error('Custom theme or background disappeared');
      return { item, revision: revision(item) };
    },
    async apply(ops) {
      const results: ApplyResult[] = [];
      const groups = new Map<string, Batch>();
      for (const op of ops) {
        if (!group(op, logicalKeyComponents(op.key), safeFileComponent, logicalKey, groups)) results.push(outcome(op, 'invalid'));
      }
      for (const [id, value] of groups) {
        const batch = [value.theme, value.image].filter(op => op !== undefined);
        try { results.push(...await store.importTheme(id, themes => plan(themes.get(id), value, batch))); }
        catch (error) {
          if (!(error instanceof ThemeImportStorageError) || error.status !== 409) throw error;
          results.push(...batch.map(op => outcome(op, error.code === 'pending-background' ? 'pending' : 'conflict')));
        }
      }
      return results;
    },
    watch(notify) {
      const off = store.subscribeChanges(user => notify(user ? { origin: 'user' } : undefined));
      const watcher = createThemeFolderWatch({ fsPromises: fs, path, themesDir: path.join(dataDir, 'themes'), onChange: () => notify() });
      return () => { off(); watcher.stop(); };
    },
    async snapshot(dir) {
      const items = new Map<string, ItemBody>();
      for (const { key } of (await adapter.list()).items) items.set(key, (await adapter.read(key)).item);
      await snapshotLibrary(dir, items);
    },
  };
  return adapter;
};
