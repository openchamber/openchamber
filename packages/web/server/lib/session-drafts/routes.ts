import express from 'express';
import { z } from 'zod';
import { projectPathFromId } from '../projects/project-id.js';
import type { Application } from '../shared/http-contracts.js';

type FolderTargetResolver = (directory: string, projectDirectory: string, target: string) => string;

export interface SessionDraftDependencies {
  fsPromises: Pick<typeof import('node:fs/promises'), 'readFile' | 'mkdir' | 'mkdtemp' | 'writeFile' | 'rename' | 'link' | 'unlink' | 'readdir' | 'rmdir' | 'stat'>;
  path: Pick<typeof import('node:path'), 'join' | 'resolve' | 'dirname'>;
  openchamberDataDir: string;
  onChanged?: (updatedAt: number) => void;
  onOpen?: (draftId: string) => Promise<void> | undefined;
  readTargetResolver?: () => Promise<FolderTargetResolver>;
  now?: () => number;
}

const FILE_NAME = 'session-drafts.json';
const ATTACHMENT_DIRECTORY = 'session-drafts';
const MAX_DRAFTS = 200;
const MAX_TEXT_LENGTH = 200_000;
const MAX_ATTACHMENTS = 20;
const MAX_BODY = '40mb';
const MAX_ATTACHMENT_BYTES = 25 * 1024 * 1024;

export const draftStorageIdSchema = z.string().min(1).max(200).regex(/^[A-Za-z0-9][A-Za-z0-9_.-]*$/);
const id = draftStorageIdSchema;

export const draftDataAttachmentSchema = z.object({
  kind: z.literal('data'), id, filename: z.string().max(1024), mimeType: z.string().max(256), size: z.number().int().nonnegative(),
});
const storedAttachmentSchema = z.discriminatedUnion('kind', [
  draftDataAttachmentSchema.extend({ pending: z.literal(true).optional(), stamp: z.string().optional() }),
  z.object({ kind: z.literal('path'), id, filename: z.string().max(1024), mimeType: z.string().max(256), size: z.number().int().nonnegative(), path: z.string().min(1).max(4096) }),
]);

export const draftAttachmentNoteSchema = z.object({
  id, reason: z.enum(['too-large', 'machine-bound']), size: z.number().int().nonnegative(),
  filename: z.string().max(1024).optional(),
});

export const storedDraftSchema = z.object({
  id,
  directory: z.string().min(1).max(4096),
  projectId: z.string().max(512).nullable(),
  targetFolderId: z.string().min(1).max(512).optional(),
  lead: z.literal(true).optional(),
  text: z.string().max(MAX_TEXT_LENGTH),
  mentions: z.array(z.string().max(4096)).max(500),
  attachments: z.array(storedAttachmentSchema).max(MAX_ATTACHMENTS),
  detachedAttachments: z.array(draftDataAttachmentSchema.extend({ stamp: z.string().optional() })).optional(),
  attachmentNotes: z.array(draftAttachmentNoteSchema).max(MAX_ATTACHMENTS).optional(),
  suppressedAttachmentNotes: z.array(id).max(MAX_ATTACHMENTS).optional(),
  createdAt: z.number(),
  updatedAt: z.number(),
});

const storeSchema = z.object({ version: z.literal(1), drafts: z.array(storedDraftSchema) });

type StoredAttachment = z.infer<typeof storedAttachmentSchema>;
export type StoredDraft = z.infer<typeof storedDraftSchema>;
type DraftStore = z.infer<typeof storeSchema>;

export const findDraftAttachment = (draft: StoredDraft, attachmentId: string) =>
  draft.attachments.find((entry) => entry.id === attachmentId) ?? draft.detachedAttachments?.find((entry) => entry.id === attachmentId);

const incomingAttachmentSchema = z.object({
  id,
  filename: z.string().max(1024),
  mimeType: z.string().max(256),
  size: z.number().int().nonnegative(),
  dataUrl: z.string().startsWith('data:').optional(),
  path: z.string().min(1).max(4096).optional(),
});

const putBodySchema = z.object({
  directory: z.string().min(1).max(4096),
  projectId: z.string().max(512).nullable().optional(),
  targetFolderId: z.string().min(1).max(512).optional(),
  lead: z.literal(true).optional(),
  text: z.string().max(MAX_TEXT_LENGTH),
  mentions: z.array(z.string().max(4096)).max(500).optional(),
  attachments: z.array(incomingAttachmentSchema).max(MAX_ATTACHMENTS).optional(),
  attachmentNotes: z.array(draftAttachmentNoteSchema.extend({ reason: z.literal('too-large') })).max(MAX_ATTACHMENTS).optional(),
  removedAttachmentNotes: z.array(id).optional(),
});

const decodeDataUrl = (dataUrl: string) => {
  const comma = dataUrl.indexOf(',');
  if (comma < 0 || !dataUrl.slice(0, comma).toLowerCase().endsWith(';base64')) return null;
  return Buffer.from(dataUrl.slice(comma + 1), 'base64');
};

const toPublicDraft = (draft: StoredDraft, resolveTarget?: FolderTargetResolver) => ({
  id: draft.id,
  directory: draft.directory,
  projectId: draft.projectId,
  targetFolderId: draft.targetFolderId && resolveTarget
    ? resolveTarget(draft.directory, projectPathFromId(draft.projectId ?? ''), draft.targetFolderId)
    : draft.targetFolderId,
  lead: draft.lead,
  text: draft.text,
  mentions: draft.mentions,
  attachments: draft.attachments.map((attachment) => ({
    id: attachment.id,
    filename: attachment.filename,
    mimeType: attachment.mimeType,
    size: attachment.size,
    kind: attachment.kind,
    pending: attachment.kind === 'data' ? attachment.pending : undefined,
    path: attachment.kind === 'path' ? attachment.path : undefined,
  })),
  attachmentNotes: draft.attachmentNotes,
  createdAt: draft.createdAt,
  updatedAt: draft.updatedAt,
});

const isMissingFileError = (error: unknown): error is { code: 'ENOENT' } => (
  error !== null
  && (typeof error === 'object' || typeof error === 'function')
  && 'code' in error
  && error.code === 'ENOENT'
);

type DraftImport<T> = { value: T } & (
  | { type: 'keep' }
  | { type: 'draft'; draft: StoredDraft | null }
  | { type: 'attachment'; attachmentId: string; data: Uint8Array }
  | { type: 'remove-attachment'; attachmentId: string; matches: (bytes: Uint8Array) => boolean; changed: T }
);

const stableStamp = (stamp: string) => stamp.split(':').filter((_part, index) => index !== 2).join(':');

export const createSessionDraftsStore = (dependencies: SessionDraftDependencies) => {
  const {
    fsPromises,
    path,
    openchamberDataDir,
    onChanged = () => {},
    onOpen = () => undefined,
    readTargetResolver,
    now = Date.now,
  } = dependencies;

  const filePath = path.join(openchamberDataDir, FILE_NAME);
  const attachmentRoot = path.join(openchamberDataDir, ATTACHMENT_DIRECTORY);
  const draftFolder = (draftId: string) => {
    const folder = path.resolve(attachmentRoot, draftId);
    if (path.dirname(folder) !== path.resolve(attachmentRoot)) throw new Error('Invalid session draft id');
    return folder;
  };
  const attachmentPath = (draftId: string, attachmentId: string) => {
    const file = path.resolve(draftFolder(draftId), attachmentId);
    if (path.dirname(file) !== draftFolder(draftId)) throw new Error('Invalid attachment id');
    return file;
  };
  const fileStamp = async (file: string) => {
    try {
      const { ino, mtimeMs, ctimeMs, size } = await fsPromises.stat(file);
      return `${ino}:${mtimeMs}:${ctimeMs}:${size}`;
    } catch (error) {
      if (isMissingFileError(error)) return '';
      throw error;
    }
  };
  const attachmentStamp = (draftId: string, attachmentId: string) => fileStamp(attachmentPath(draftId, attachmentId));
  let queue = Promise.resolve();
  const serialize = <T,>(task: () => Promise<T>) => {
    const pending = queue.then(task, task);
    queue = pending.then(() => undefined, () => undefined);
    return pending;
  };

  const readStore = async (): Promise<DraftStore> => {
    const raw = await fsPromises.readFile(filePath, 'utf8').catch((error) => {
      if (isMissingFileError(error)) return null;
      throw error;
    });
    if (raw === null) return { version: 1, drafts: [] };
    const parsed = storeSchema.safeParse(JSON.parse(raw));
    if (!parsed.success) throw new Error('Stored session drafts are malformed');
    return parsed.data;
  };

  const writeStore = async (store: DraftStore) => {
    await fsPromises.mkdir(path.dirname(filePath), { recursive: true });
    const tmp = `${filePath}.tmp-${process.pid}-${Date.now()}-${Math.random().toString(16).slice(2)}`;
    try {
      await fsPromises.writeFile(tmp, JSON.stringify(store, null, 2), 'utf8');
      await fsPromises.rename(tmp, filePath);
    } catch (error) {
      await fsPromises.unlink(tmp).catch(() => {});
      throw error;
    }
  };

  const removeCheckedAttachment = async (
    draftId: string, attachmentId: string, confirm: (staged: string) => Promise<boolean>, beforeDelete?: () => Promise<void>,
  ) => {
    const file = attachmentPath(draftId, attachmentId);
    const recoveryRoot = path.join(openchamberDataDir, 'session-drafts-recovery');
    await fsPromises.mkdir(recoveryRoot, { recursive: true, mode: 0o700 });
    const directory = await fsPromises.mkdtemp(path.join(recoveryRoot, `${draftId}-`));
    const staged = path.join(directory, attachmentId);
    try {
      await fsPromises.rename(file, staged);
    } catch (error) {
      await fsPromises.rmdir(directory).catch(() => {});
      if (isMissingFileError(error)) return false;
      throw error;
    }

    let remove = false;
    try {
      if (!await confirm(staged)) return false;
      await beforeDelete?.();
      remove = true;
      return true;
    } finally {
      if (!remove) {
        const restored = await fsPromises.link(staged, file).then(() => true, (error) => {
          if (!(error instanceof Error && 'code' in error && error.code === 'EEXIST')) throw error;
          return false;
        });
        if (restored) await fsPromises.unlink(staged);
      } else {
        await fsPromises.unlink(staged);
      }
      await fsPromises.rmdir(directory).catch(() => {});
    }
  };

  const recoverStagedAttachments = async (store: DraftStore) => {
    const recoveryRoot = path.join(openchamberDataDir, 'session-drafts-recovery');
    const directories = await fsPromises.readdir(recoveryRoot).catch((error) => {
      if (isMissingFileError(error)) return [];
      throw error;
    });
    for (const name of directories) {
      const draft = store.drafts.find((entry) => entry.id === name.slice(0, -7));
      const directory = path.join(recoveryRoot, name);
      for (const attachmentId of await fsPromises.readdir(directory)) {
        const staged = path.join(directory, attachmentId);
        const referenced = draft?.detachedAttachments?.some((entry) => entry.id === attachmentId)
          || draft?.attachments.some((entry) => entry.kind === 'data' && entry.id === attachmentId && !entry.pending);
        if (draft && referenced) {
          await fsPromises.mkdir(draftFolder(draft.id), { recursive: true });
          await fsPromises.link(staged, attachmentPath(draft.id, attachmentId)).catch((error) => {
            if (!(error instanceof Error && 'code' in error && error.code === 'EEXIST')) throw error;
          });
        }
        await fsPromises.unlink(staged);
      }
      await fsPromises.rmdir(directory);
    }
  };

  const readForSync = () => serialize(async () => {
    const store = await readStore();
    await recoverStagedAttachments(store);
    const drafts = [];
    for (const draft of store.drafts) {
      const attachments = await Promise.all(draft.attachments.map(async (attachment) => {
        if (attachment.kind !== 'data' || attachment.pending || attachment.stamp) return attachment;
        const stamp = await attachmentStamp(draft.id, attachment.id);
        return stamp ? { ...attachment, stamp } : attachment;
      }));
      const detached = draft.detachedAttachments ?? [];
      const kept = [];
      for (const attachment of detached) {
        const stamp = await attachmentStamp(draft.id, attachment.id);
        if (!stamp) continue;
        const removed = stamp === attachment.stamp && await removeCheckedAttachment(
          draft.id, attachment.id, async (file) => stableStamp(await fileStamp(file)) === stableStamp(stamp),
        );
        if (!removed) kept.push(attachment);
      }
      const unchanged = kept.length === detached.length && attachments.every((attachment, index) => attachment === draft.attachments[index]);
      drafts.push(unchanged ? draft : { ...draft, attachments, detachedAttachments: kept });
    }
    if (drafts.every((draft, index) => draft === store.drafts[index])) return store;
    const snapshot = { ...store, drafts };
    await writeStore(snapshot);
    return snapshot;
  });

  const listeners = new Set<(origin?: 'user') => void>();
  const opening = new Map<string, Promise<void>>();
  const announce = (origin?: 'user') => {
    for (const listener of listeners) listener(origin);
    try {
      onChanged(now());
    } catch {
      return;
    }
  };

  const removeAttachmentFiles = (draftId: string, keep = new Set<string>()) => Promise.resolve()
    .then(() => fsPromises.readdir(draftFolder(draftId)))
    .then((entries) => Promise.all(entries.filter((entry) => !keep.has(entry)).map((entry) => (
      fsPromises.unlink(attachmentPath(draftId, entry)).catch(() => {})
    ))))
    .then(() => keep.size === 0 ? fsPromises.rmdir(draftFolder(draftId)).catch(() => {}) : undefined)
    .catch(() => {});

  const openDraft = (draftId: string) => {
    const active = opening.get(draftId);
    if (active) return active;
    const opened = Promise.resolve().then(() => {
      for (const listener of listeners) listener();
      return onOpen(draftId);
    }).finally(() => { opening.delete(draftId); });
    opening.set(draftId, opened);
    return opened;
  };

  const saveDraft = async (store: DraftStore, draftId: string, draft: StoredDraft | null) => {
    const drafts = store.drafts.filter((entry) => entry.id !== draftId);
    if (draft) drafts.push(storedDraftSchema.parse(draft));
    if (drafts.length > MAX_DRAFTS) throw new Error('Session draft limit reached');
    await writeStore({ version: 1, drafts });
  };

  const writeAttachment = async (draftId: string, attachmentId: string, data: Uint8Array) => {
    const file = attachmentPath(draftId, attachmentId);
    await fsPromises.mkdir(draftFolder(draftId), { recursive: true });
    const tmp = `${file}.tmp-${process.pid}-${Math.random().toString(16).slice(2)}`;
    try {
      await fsPromises.writeFile(tmp, data, { mode: 0o600 });
      await fsPromises.rename(tmp, file);
    } catch (error) {
      await fsPromises.unlink(tmp).catch(() => {});
      throw error;
    }
    return attachmentStamp(draftId, attachmentId);
  };

  const importItem = <T>(draftId: string, plan: (current: StoredDraft | null) => Promise<DraftImport<T>>) => serialize(async () => {
    id.parse(draftId);
    const store = await readStore();
    const current = store.drafts.find((entry) => entry.id === draftId) ?? null;
    const change = await plan(current);
    if (change.type === 'keep') return change.value;
    if (change.type === 'draft') {
      if (change.draft && change.draft.id !== draftId) throw new Error('Draft id mismatch');
      await saveDraft(store, draftId, change.draft);
      if (!change.draft) await removeAttachmentFiles(draftId);
    } else if (change.type === 'remove-attachment') {
      id.parse(change.attachmentId);
      if (!current) return change.changed;
      const detached = current.detachedAttachments?.some((entry) => entry.id === change.attachmentId);
      const removed = await removeCheckedAttachment(
        draftId, change.attachmentId, async (file) => change.matches(await fsPromises.readFile(file)),
        () => saveDraft(store, draftId, {
          ...current,
          detachedAttachments: current.detachedAttachments?.filter((entry) => entry.id !== change.attachmentId),
          attachments: detached ? current.attachments : current.attachments.map((entry) =>
            entry.kind === 'data' && entry.id === change.attachmentId ? { ...entry, pending: true, stamp: undefined } : entry),
        }),
      );
      if (!removed) return change.changed;
    } else {
      id.parse(change.attachmentId);
      const attachment = current?.attachments.find((entry) => entry.id === change.attachmentId);
      if (!current || attachment?.kind !== 'data') throw new Error('Draft attachment is missing from its draft');
      const stamp = await writeAttachment(draftId, change.attachmentId, change.data);
      await saveDraft(store, draftId, {
        ...current, attachments: current.attachments.map((entry) => entry === attachment ? { ...attachment, pending: undefined, stamp } : entry),
      });
    }
    announce();
    return change.value;
  });

  const registerRoutes = (app: Application) => {
  app.get('/api/session-drafts', async (_req, res) => {
    try {
      const store = await readStore();
      const resolveTarget = store.drafts.some((draft) => draft.targetFolderId) ? await readTargetResolver?.().catch(() => undefined) : undefined;
      res.json({ drafts: store.drafts.map((draft) => toPublicDraft(draft, resolveTarget)) });
    } catch (error) {
      res.status(500).json({ error: error instanceof Error ? error.message : 'Failed to read session drafts' });
    }
  });

  app.put('/api/session-drafts/:id', express.json({ limit: MAX_BODY }), async (req, res) => {
    const draftId = id.safeParse(req.params.id);
    const body = putBodySchema.safeParse(req.body);
    if (!draftId.success || !body.success) return res.status(400).json({ error: 'Invalid session draft' });
    return serialize(async () => {
      try {
        const store = await readStore();
        const existing = store.drafts.find((draft) => draft.id === draftId.data) ?? null;
        if (!existing && store.drafts.length >= MAX_DRAFTS) {
          return res.status(409).json({ error: `At most ${MAX_DRAFTS} drafts are kept; send or discard one first` });
        }
        const prepared: Array<{ attachment: StoredAttachment; data?: Buffer }> = [];
        let bytes = 0;
        for (const incoming of body.data.attachments ?? []) {
          const kept = existing?.attachments.find((attachment) => attachment.id === incoming.id);
          if (incoming.dataUrl) {
            const data = decodeDataUrl(incoming.dataUrl);
            if (!data) return res.status(400).json({ error: `Attachment ${incoming.filename} is not a base64 data URL` });
            bytes += data.length;
            prepared.push({
              attachment: { kind: 'data', id: incoming.id, filename: incoming.filename, mimeType: incoming.mimeType, size: data.length },
              data,
            });
          } else if (incoming.path) {
            prepared.push({
              attachment: { kind: 'path', id: incoming.id, filename: incoming.filename, mimeType: incoming.mimeType, size: incoming.size, path: incoming.path },
            });
          } else if (kept) {
            if (kept.kind === 'data') bytes += kept.size;
            prepared.push({ attachment: kept });
          }
        }
        if (bytes > MAX_ATTACHMENT_BYTES && prepared.some(({ data }) => data)) {
          return res.status(413).json({ error: 'The draft\'s attachments are too large' });
        }

        for (const entry of prepared) {
          if (!entry.data || entry.attachment.kind !== 'data') continue;
          entry.attachment = { ...entry.attachment, stamp: await writeAttachment(draftId.data, entry.attachment.id, entry.data) };
        }
        const attachments = prepared.map(({ attachment }) => attachment);
        const detachedAttachments = existing?.detachedAttachments?.filter((entry) => !attachments.some((attachment) => attachment.id === entry.id));
        const incomingNotes = body.data.attachmentNotes ?? [];
        const replacedNotes = new Set([...body.data.removedAttachmentNotes ?? [], ...incomingNotes.map((note) => note.id)]);
        const attachmentNotes = [
          ...existing?.attachmentNotes?.filter((note) => !replacedNotes.has(note.id)) ?? [], ...incomingNotes,
        ].slice(-MAX_ATTACHMENTS);
        const at = now();
        const draft = {
          id: draftId.data,
          directory: body.data.directory,
          projectId: body.data.projectId ?? null,
          targetFolderId: body.data.targetFolderId,
          lead: body.data.lead,
          text: body.data.text,
          mentions: body.data.mentions ?? [],
          attachments,
          detachedAttachments,
          attachmentNotes: attachmentNotes.length > 0 ? attachmentNotes : undefined,
          createdAt: existing?.createdAt ?? at,
          updatedAt: at,
        };
        await saveDraft(store, draft.id, draft);
        const keptData = [...attachments.filter((attachment) => attachment.kind === 'data'), ...detachedAttachments ?? []];
        await removeAttachmentFiles(draft.id, new Set(keptData.map((attachment) => attachment.id)));
        announce('user');
        return res.json({ draft: toPublicDraft(draft) });
      } catch (error) {
        return res.status(500).json({ error: error instanceof Error ? error.message : 'Failed to save the session draft' });
      }
    });
  });

  app.delete('/api/session-drafts/:id', async (req, res) => {
    const draftId = id.safeParse(req.params.id);
    if (!draftId.success) return res.status(400).json({ error: 'Invalid session draft id' });
    return serialize(async () => {
      try {
        const store = await readStore();
        const drafts = store.drafts.filter((draft) => draft.id !== draftId.data);
        if (drafts.length !== store.drafts.length) {
          await writeStore({ version: 1, drafts });
          announce('user');
        }
        await removeAttachmentFiles(draftId.data);
        return res.json({ deleted: drafts.length !== store.drafts.length });
      } catch (error) {
        return res.status(500).json({ error: error instanceof Error ? error.message : 'Failed to discard the session draft' });
      }
    });
  });

  app.get('/api/session-drafts/:id/attachments/:attachmentId', async (req, res) => {
    const draftId = id.safeParse(req.params.id);
    const attachmentId = id.safeParse(req.params.attachmentId);
    if (!draftId.success || !attachmentId.success) return res.status(400).json({ error: 'Invalid attachment' });
    try {
      const find = async () => (await readStore()).drafts.find((draft) => draft.id === draftId.data)?.attachments
        .find((entry) => entry.id === attachmentId.data && entry.kind === 'data');
      let attachment = await find();
      if (attachment?.kind === 'data' && attachment.pending) {
        await openDraft(draftId.data);
        attachment = await find();
      }
      if (!attachment || (attachment.kind === 'data' && attachment.pending)) return res.status(404).json({ error: 'Attachment not found' });
      const data = await fsPromises.readFile(attachmentPath(draftId.data, attachmentId.data));
      res.setHeader('Content-Type', attachment.mimeType || 'application/octet-stream');
      res.setHeader('Cache-Control', 'private, no-store');
      return res.send(data);
    } catch (error) {
      return res.status(isMissingFileError(error) ? 404 : 500).json({ error: error instanceof Error ? error.message : 'Failed to read the attachment' });
    }
  });
  };

  return {
    registerRoutes, readStore, readForSync, attachmentPath, attachmentStamp, importItem, openDraft,
    isOpen: (draftId: string) => opening.has(draftId),
    subscribe(listener: (origin?: 'user') => void) {
      listeners.add(listener);
      return () => { listeners.delete(listener); };
    },
  };
};

export const registerSessionDraftRoutes = (app: Application, dependencies: SessionDraftDependencies | { store: ReturnType<typeof createSessionDraftsStore> }) =>
  ('store' in dependencies ? dependencies.store : createSessionDraftsStore(dependencies)).registerRoutes(app);
