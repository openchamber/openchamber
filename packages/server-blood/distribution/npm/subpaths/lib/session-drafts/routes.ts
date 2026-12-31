import express from 'express';
import { z } from 'zod';
import { binding } from '../../native.js';
import { projectPathFromId } from '../projects/project-id.js';
import { isMissingFileError } from '../shared/file-errors.js';
import type * as API from '../../../contracts/lib/session-drafts/routes.js';
import type { Application, Response } from '../shared/http-contracts.js';

const id = z.string().min(1).max(200).regex(/^[A-Za-z0-9][A-Za-z0-9_.-]*$/);
export const draftStorageIdSchema = id;
const pathText = z.string().min(1).max(4096);
const size = z.number().int().nonnegative();
const filename = z.string().max(1024);
const part = { id, filename, mimeType: z.string().max(256), size };
export const draftDataAttachmentSchema = z.object({ kind: z.literal('data'), ...part });
export const draftAttachmentNoteSchema = z.object({
  id, reason: z.enum(['too-large', 'machine-bound']), size, filename: filename.optional(),
});
const detached = draftDataAttachmentSchema.extend({ stamp: z.string().optional() });
const attachment = z.discriminatedUnion('kind', [
  draftDataAttachmentSchema.extend({ pending: z.literal(true).optional(), stamp: z.string().optional() }),
  z.object({ kind: z.literal('path'), ...part, path: pathText }),
]);
const fields = {
  directory: pathText, projectId: z.string().max(512).nullable(), targetFolderId: z.string().min(1).max(512).optional(),
  lead: z.literal(true).optional(), text: z.string().max(200000), mentions: z.string().max(4096).array().max(500),
};
export const storedDraftSchema = z.object({
  id, ...fields, attachments: attachment.array().max(20), detachedAttachments: detached.array().optional(),
  attachmentNotes: draftAttachmentNoteSchema.array().max(20).optional(), suppressedAttachmentNotes: id.array().max(20).optional(),
  createdAt: z.number(), updatedAt: z.number(),
});
const storeSchema = z.object({ version: z.literal(1), drafts: storedDraftSchema.array() });
const incoming = z.object({
  ...fields, projectId: fields.projectId.optional(), mentions: fields.mentions.optional(),
  attachments: z.object({ ...part, dataUrl: z.string().startsWith('data:').optional(), path: pathText.optional() }).array().max(20).optional(),
  attachmentNotes: draftAttachmentNoteSchema.extend({ reason: z.literal('too-large') }).array().max(20).optional(),
  removedAttachmentNotes: id.array().optional(),
});
type Store = z.infer<typeof storeSchema>;
type Draft = API.StoredDraft;
type Resolver = Awaited<ReturnType<NonNullable<API.SessionDraftDependencies['readTargetResolver']>>>;
type Prepared = { draft: Draft; writes: { item: z.infer<typeof detached>; bytes: Buffer }[]; keep: Set<string> };
function decode(url: string) {
  const comma = url.indexOf(',');
  if (comma < 0 || !url.slice(0, comma).toLowerCase().endsWith(';base64')) return null;
  return Buffer.from(url.slice(comma + 1), 'base64');
}
export const findDraftAttachment = binding<typeof API.findDraftAttachment>('core.draftFind');
const project = binding<(draft: Draft, resolve: Resolver | undefined, path: typeof projectPathFromId) => object>('core.draftPublic');
const prepare = binding<(key: string, value: z.infer<typeof incoming>, drafts: Draft[], decodeUrl: typeof decode) =>
  Prepared | { status: number; error: string }>('core.draftPrepare');
const update = binding<(draft: Draft, key: string, stamp?: string) => Draft>('core.draftUpdate');
const referenced = binding<(draft: Draft, key: string) => boolean>('core.draftReferenced');

function failure(res: Response, cause: unknown, fallback: string, status = 500) {
  return res.status(status).json({ error: cause instanceof Error ? cause.message : fallback });
}
function sameFile(stamp: string) {
  const [inode, modified, , bytes] = stamp.split(':');
  return `${inode}:${modified}:${bytes}`;
}

export const createSessionDraftsStore: typeof API.createSessionDraftsStore = ({
  fsPromises: fs, path, openchamberDataDir: root, onChanged, onOpen, readTargetResolver, now = Date.now,
}) => {
  const metadata = path.join(root, 'session-drafts.json');
  const files = path.join(root, 'session-drafts');
  const recovery = path.join(root, 'session-drafts-recovery');
  const opening = new Map<string, Promise<void>>();
  const listeners = new Set<(origin?: 'user') => void>();
  let tail = Promise.resolve();
  function serialize<T>(task: () => Promise<T>) {
    const operation = tail.then(task);
    tail = operation.then(() => undefined, () => undefined);
    return operation;
  }
  function announce(origin?: 'user') {
    for (const listener of listeners) listener(origin);
    try { onChanged?.(now()); } catch { return; }
  }
  function openDraft(key: string) {
    const active = opening.get(key);
    if (active) return active;
    const promise = Promise.resolve().then(() => {
      for (const listener of listeners) listener();
      return onOpen?.(key);
    }).finally(() => { opening.delete(key); });
    opening.set(key, promise);
    return promise;
  }
  function child(parent: string, name: string, label: string) {
    const file = path.resolve(parent, name);
    if (path.dirname(file) !== path.resolve(parent)) throw new Error(`Invalid ${label} id`);
    return file;
  }
  const folder = (key: string) => child(files, key, 'session draft');
  const attachmentPath = (key: string, partId: string) => child(folder(key), partId, 'attachment');
  async function stamp(file: string) {
    try {
      const { ino, mtimeMs, ctimeMs, size } = await fs.stat(file);
      return `${ino}:${mtimeMs}:${ctimeMs}:${size}`;
    } catch (error) {
      if (isMissingFileError(error)) return '';
      throw error;
    }
  }
  const attachmentStamp = (key: string, partId: string) => stamp(attachmentPath(key, partId));
  async function readStore(): Promise<Store> {
    let text: string;
    try { text = await fs.readFile(metadata, 'utf8'); }
    catch (error) {
      if (isMissingFileError(error)) return { version: 1, drafts: [] };
      throw error;
    }
    const result = storeSchema.safeParse(JSON.parse(text));
    if (!result.success) throw new Error('Stored session drafts are malformed');
    return result.data;
  }
  async function atomic(file: string, body: Uint8Array | string) {
    await fs.mkdir(path.dirname(file), { recursive: true });
    const temp = `${file}.tmp-${process.pid}-${Date.now()}-${Math.random().toString(16).slice(2)}`;
    try {
      await fs.writeFile(temp, body, typeof body === 'string' ? 'utf8' : { mode: 0o600 });
      await fs.rename(temp, file);
    } catch (error) {
      await fs.unlink(temp).catch(() => undefined);
      throw error;
    }
  }
  const write = (store: Store) => atomic(metadata, JSON.stringify(store, null, 2));
  async function save(store: Store, key: string, draft: Draft | null) {
    const drafts = store.drafts.filter(item => item.id !== key);
    if (draft) drafts.push(storedDraftSchema.parse(draft));
    if (drafts.length > 200) throw new Error('Session draft limit reached');
    await write({ version: 1, drafts });
  }
  async function putFile(key: string, partId: string, bytes: Uint8Array) {
    const file = attachmentPath(key, partId);
    await atomic(file, bytes);
    return stamp(file);
  }
  async function cleanup(key: string, keep = new Set<string>()) {
    try {
      const dir = folder(key);
      await Promise.all((await fs.readdir(dir)).filter(name => !keep.has(name)).map(name =>
        fs.unlink(attachmentPath(key, name)).catch(() => undefined)));
      if (!keep.size) await fs.rmdir(dir);
    } catch { return; }
  }
  async function restore(source: string, target: string) {
    try { await fs.link(source, target); return true; }
    catch (error) {
      if (error instanceof Error && 'code' in error && error.code === 'EEXIST') return false;
      throw error;
    }
  }
  async function remove(key: string, partId: string, confirm: (file: string) => Promise<boolean>, commit?: () => Promise<void>) {
    const file = attachmentPath(key, partId);
    await fs.mkdir(recovery, { recursive: true, mode: 0o700 });
    const dir = await fs.mkdtemp(path.join(recovery, `${key}-`));
    const staged = path.join(dir, partId);
    try {
      try { await fs.rename(file, staged); }
      catch (error) {
        if (isMissingFileError(error)) return false;
        throw error;
      }
      let committed = false;
      try {
        if (!await confirm(staged)) return false;
        await commit?.();
        committed = true;
        return true;
      } finally {
        if (committed || await restore(staged, file)) await fs.unlink(staged);
      }
    } finally { await fs.rmdir(dir).catch(() => undefined); }
  }
  async function recover(store: Store) {
    const entries = await fs.readdir(recovery).catch(error => {
      if (isMissingFileError(error)) return [];
      throw error;
    });
    for (const entry of entries) {
      const draft = store.drafts.find(row => row.id === entry.slice(0, -7));
      const dir = path.join(recovery, entry);
      for (const name of await fs.readdir(dir)) {
        const staged = path.join(dir, name);
        if (draft && referenced(draft, name)) {
          await fs.mkdir(folder(draft.id), { recursive: true });
          await restore(staged, attachmentPath(draft.id, name));
        }
        await fs.unlink(staged);
      }
      await fs.rmdir(dir);
    }
  }
  const readForSync = () => serialize(async () => {
    const store = await readStore();
    await recover(store);
    let dirty = false;
    for (const draft of store.drafts) {
      let changed = false;
      for (const item of draft.attachments) {
        if (item.kind !== 'data' || item.pending || item.stamp) continue;
        const current = await attachmentStamp(draft.id, item.id);
        if (current) { item.stamp = current; changed = true; }
      }
      const kept = [];
      for (const item of draft.detachedAttachments ?? []) {
        const current = await attachmentStamp(draft.id, item.id);
        if (!current || (current === item.stamp && await remove(draft.id, item.id, async file =>
          sameFile(await stamp(file)) === sameFile(current)))) changed = true;
        else kept.push(item);
      }
      if (changed) { draft.detachedAttachments = kept; dirty = true; }
    }
    if (dirty) await write(store);
    return store;
  });
  const importItem: ReturnType<typeof API.createSessionDraftsStore>['importItem'] = (key, plan) => serialize(async () => {
    id.parse(key);
    const store = await readStore();
    const draft = store.drafts.find(entry => entry.id === key) ?? null;
    const action = await plan(draft);
    if (action.type === 'keep') return action.value;
    if (action.type === 'draft') {
      if (action.draft && action.draft.id !== key) throw new Error('Draft id mismatch');
      await save(store, key, action.draft);
      if (!action.draft) await cleanup(key);
    } else {
      const name = id.parse(action.attachmentId);
      if (action.type === 'remove-attachment') {
        if (!draft || !await remove(key, name, async file => action.matches(await fs.readFile(file)),
          () => save(store, key, update(draft, name)))) return action.changed;
      } else {
        if (draft?.attachments.find(item => item.id === name)?.kind !== 'data') throw new Error('Draft attachment is missing from its draft');
        await save(store, key, update(draft, name, await putFile(key, name, action.data)));
      }
    }
    announce();
    return action.value;
  });
  function registerRoutes(app: Application) {
    const base = '/api/session-drafts';
    app.get(base, async (_req, res) => {
      try {
        const { drafts } = await readStore();
        const resolve = drafts.some(row => row.targetFolderId) ? await readTargetResolver?.().catch(() => undefined) : undefined;
        res.json({ drafts: drafts.map(row => project(row, resolve, projectPathFromId)) });
      } catch (error) { failure(res, error, 'Failed to read session drafts'); }
    });
    app.put(`${base}/:id`, express.json({ limit: '40mb' }), async (req, res) => {
      const key = id.safeParse(req.params.id);
      const body = incoming.safeParse(req.body);
      if (!key.success || !body.success) return res.status(400).json({ error: 'Invalid session draft' });
      return serialize(async () => {
        try {
          const store = await readStore();
          const result = prepare(key.data, body.data, store.drafts, decode);
          if ('error' in result) return res.status(result.status).json({ error: result.error });
          const { draft, writes, keep } = result;
          for (const { item, bytes } of writes) item.stamp = await putFile(draft.id, item.id, bytes);
          draft.updatedAt = now();
          draft.createdAt ??= draft.updatedAt;
          await save(store, draft.id, draft);
          await cleanup(draft.id, keep);
          announce('user');
          return res.json({ draft: project(draft, undefined, projectPathFromId) });
        } catch (error) { return failure(res, error, 'Failed to save the session draft'); }
      });
    });
    app.delete(`${base}/:id`, async (req, res) => {
      const key = id.safeParse(req.params.id);
      if (!key.success) return res.status(400).json({ error: 'Invalid session draft id' });
      return serialize(async () => {
        try {
          const store = await readStore();
          const deleted = store.drafts.some(row => row.id === key.data);
          if (deleted) { await save(store, key.data, null); announce('user'); }
          await cleanup(key.data);
          return res.json({ deleted });
        } catch (error) { return failure(res, error, 'Failed to discard the session draft'); }
      });
    });
    app.get(`${base}/:id/attachments/:attachmentId`, async (req, res) => {
      const key = id.safeParse(req.params.id);
      const name = id.safeParse(req.params.attachmentId);
      if (!key.success || !name.success) return res.status(400).json({ error: 'Invalid attachment' });
      try {
        const find = async () => (await readStore()).drafts.find(row => row.id === key.data)?.attachments
          .find(item => item.id === name.data && item.kind === 'data');
        let item = await find();
        if (item?.kind === 'data' && item.pending) { await openDraft(key.data); item = await find(); }
        if (!item || (item.kind === 'data' && item.pending)) return res.status(404).json({ error: 'Attachment not found' });
        const bytes = await fs.readFile(attachmentPath(key.data, name.data));
        res.setHeader('Content-Type', item.mimeType || 'application/octet-stream');
        res.setHeader('Cache-Control', 'private, no-store');
        return res.send(bytes);
      } catch (error) { return failure(res, error, 'Failed to read the attachment', isMissingFileError(error) ? 404 : 500); }
    });
  }
  return {
    registerRoutes, openDraft, readForSync, readStore, attachmentPath, attachmentStamp, importItem,
    isOpen: key => opening.has(key),
    subscribe(listener) { listeners.add(listener); return () => { listeners.delete(listener); }; },
  };
};
export const registerSessionDraftRoutes: typeof API.registerSessionDraftRoutes = (app, options) =>
  ('store' in options ? options.store : createSessionDraftsStore(options)).registerRoutes(app);
