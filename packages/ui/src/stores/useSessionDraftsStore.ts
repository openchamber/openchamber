import { z } from 'zod';
import { create } from 'zustand';
import { runtimeFetch } from '@/lib/runtime-fetch';
import { getRuntimeKey } from '@/lib/runtime-switch';
import type { AttachedFile } from '@/stores/types/sessionTypes';
import { getDeferredSafeStorage } from '@/stores/utils/safeStorage';


const attachmentSchema = z.object({
  id: z.string().min(1),
  filename: z.string(),
  mimeType: z.string(),
  size: z.number(),
  kind: z.enum(['data', 'path']),
  path: z.string().optional(),
});

const attachmentNoteSchema = z.object({
  id: z.string().min(1),
  reason: z.enum(['too-large', 'machine-bound']),
  size: z.number(),
  filename: z.string().optional(),
});

const draftSchema = z.object({
  id: z.string().min(1),
  directory: z.string().min(1),
  projectId: z.string().nullable(),
  targetFolderId: z.string().min(1).optional(),
  lead: z.boolean().optional(),
  text: z.string(),
  mentions: z.array(z.string()),
  attachments: z.array(attachmentSchema),
  attachmentNotes: z.array(attachmentNoteSchema).optional(),
  createdAt: z.number(),
  updatedAt: z.number(),
});

const listSchema = z.object({ drafts: z.array(draftSchema) });
const savedSchema = z.object({ draft: draftSchema });

export type SessionDraft = z.infer<typeof draftSchema>;
export type SessionDraftAttachmentNote = z.infer<typeof attachmentNoteSchema>;
type SessionDraftAttachment = z.infer<typeof attachmentSchema>;

type SessionDraftContent = {
  directory: string;
  projectId: string | null;
  targetFolderId?: string;
  lead?: boolean;
  text: string;
  mentions: readonly string[];
  attachments: readonly AttachedFile[];
};

const putAttachmentSchema = z.object({
  id: z.string().min(1),
  filename: z.string(),
  mimeType: z.string(),
  size: z.number(),
  path: z.string().optional(),
  dataUrl: z.string().optional(),
});

const putBodySchema = z.object({
  directory: z.string().min(1),
  projectId: z.string().nullable(),
  targetFolderId: z.string().min(1).optional(),
  lead: z.literal(true).optional(),
  text: z.string(),
  mentions: z.array(z.string()),
  attachments: z.array(putAttachmentSchema),
  attachmentNotes: z.array(attachmentNoteSchema).optional(),
  removedAttachmentNotes: z.array(z.string()).optional(),
});

type PutBody = z.infer<typeof putBodySchema>;

const unsyncedSchema = z.object({ runtimeKey: z.string(), body: putBodySchema, draft: draftSchema, tooLarge: z.boolean().optional() });
type UnsyncedDraft = z.infer<typeof unsyncedSchema>;

type SessionDraftsState = {
  drafts: readonly SessionDraft[];
  runtimeKey: string | null;
};

type SessionDraftsActions = {
  load: () => Promise<void>;
  save: (draftId: string, content: SessionDraftContent) => Promise<void>;
  discard: (draftId: string, options?: { final?: boolean }) => Promise<void>;
  move: (draftId: string, directory: string) => Promise<void>;
};

export const createSessionDraftId = (): string => `d${Date.now().toString(36)}${Math.random().toString(36).slice(2, 10)}`;

const EMPTY: readonly SessionDraft[] = [];

const uploadedAttachmentIds = new Map<string, Set<string>>();
const keyOf = (runtimeKey: string, draftId: string): string => `${runtimeKey}\u0000${draftId}`;
const uploadKey = (draftId: string): string => keyOf(getRuntimeKey(), draftId);

type DraftWrite = { runtimeKey: string; done: Promise<void> };
const writeQueues = new Map<string, DraftWrite>();
const enqueue = (draftId: string, task: () => Promise<void>): Promise<void> => {
  const previous = writeQueues.get(draftId)?.done ?? Promise.resolve();
  const entry: DraftWrite = { runtimeKey: getRuntimeKey(), done: Promise.resolve() };
  const run = (): Promise<void> => {
    entry.runtimeKey = getRuntimeKey();
    return task();
  };
  const next = previous.then(run, run);
  entry.done = next.catch(() => undefined);
  writeQueues.set(draftId, entry);
  return next;
};

const finishedDraftKeys = new Set<string>();

const UNSYNCED_STORAGE_KEY = 'openchamber.sessionDrafts.unsynced.v1';
const storage = getDeferredSafeStorage();

const readStoredUnsynced = (): Map<string, UnsyncedDraft> => {
  const parsed = z.array(unsyncedSchema).safeParse((() => {
    try {
      return JSON.parse(storage.getItem(UNSYNCED_STORAGE_KEY) ?? '[]');
    } catch {
      return null;
    }
  })());
  return new Map((parsed.success ? parsed.data : []).map((entry) => [keyOf(entry.runtimeKey, entry.draft.id), entry]));
};

const unsyncedDrafts = readStoredUnsynced();

const persistUnsynced = (key: string): void => {
  const stored = readStoredUnsynced();
  const entry = unsyncedDrafts.get(key);
  if (entry) {
    stored.set(key, {
      runtimeKey: entry.runtimeKey,
      draft: entry.draft,
      body: { ...entry.body, attachments: entry.body.attachments.map(({ dataUrl: _bytes, ...attachment }) => attachment) },
    });
  } else {
    stored.delete(key);
  }
  if (stored.size === 0) storage.removeItem(UNSYNCED_STORAGE_KEY);
  else storage.setItem(UNSYNCED_STORAGE_KEY, JSON.stringify([...stored.values()]));
};

const forgetUnsynced = (key: string): void => {
  if (unsyncedDrafts.delete(key)) persistUnsynced(key);
};

const serverDraftKeys = new Map<string, number>();

export const hasUnsyncedSessionDraft = (draftId: string): boolean => unsyncedDrafts.has(uploadKey(draftId));

export class SessionDraftTooLargeError extends Error {}

const revisions = new Map<string, number>();
const revisionOf = (runtimeKey: string): number => revisions.get(runtimeKey) ?? 0;
const bumpRevision = (runtimeKey: string): void => {
  revisions.set(runtimeKey, revisionOf(runtimeKey) + 1);
};

let lastRead = 0;
let shownRead = 0;
let appliedLists = 0;

const missesConfirmedWrite = (runtimeKey: string, confirmedBefore: ReadonlyMap<string, number>, listed: ReadonlyMap<string, number>): boolean => (
  [...new Set([...confirmedBefore.keys(), ...serverDraftKeys.keys()])].some((key) => {
    const confirmed = serverDraftKeys.get(key);
    if (!key.startsWith(keyOf(runtimeKey, '')) || confirmed === confirmedBefore.get(key)) return false;
    return confirmed === undefined ? listed.has(key) : (listed.get(key) ?? -1) < confirmed;
  })
);

export const attachmentIdOf = (file: AttachedFile): string => file.draftAttachmentId ?? `a${file.id.replace(/[^A-Za-z0-9_.-]/g, '-')}`;

const composerAttachmentIds = new Map<string, Set<string>>();
const MAX_ATTACHMENT_NOTES = 20;
const heldNoteIds = new Map<string, Set<string>>();

export const isSessionDraftNoteHeldHere = (draftId: string, noteId: string): boolean => (
  heldNoteIds.get(uploadKey(draftId))?.has(noteId) === true
);

const notesAfter = (body: PutBody, previous: readonly SessionDraftAttachmentNote[] = []): SessionDraftAttachmentNote[] => {
  const incoming = body.attachmentNotes ?? [];
  const replaced = new Set([...body.removedAttachmentNotes ?? [], ...incoming.map((note) => note.id)]);
  return [...previous.filter((note) => !replaced.has(note.id)), ...incoming];
};

export const forgetSessionDraftComposerAttachments = (draftId: string): void => {
  composerAttachmentIds.delete(uploadKey(draftId));
};

const serverPathOf = (file: AttachedFile): string | null => {
  if (file.source === 'server' && file.serverPath) return file.serverPath;
  if (!file.dataUrl.startsWith('file://')) return null;
  try {
    return decodeURIComponent(file.dataUrl.slice('file://'.length));
  } catch {
    return null;
  }
};

const unsyncedRowOf = (draftId: string, body: PutBody, previous: SessionDraft | undefined): SessionDraft => {
  const at = Date.now();
  return {
    id: draftId,
    directory: body.directory,
    projectId: body.projectId,
    targetFolderId: body.targetFolderId,
    lead: body.lead,
    text: body.text,
    mentions: body.mentions,
    attachments: body.attachments.map(({ id, filename, mimeType, size, path }) => (
      path ? { id, filename, mimeType, size, kind: 'path' as const, path } : { id, filename, mimeType, size, kind: 'data' as const }
    )),
    attachmentNotes: notesAfter(body, previous?.attachmentNotes),
    createdAt: previous?.createdAt ?? at,
    updatedAt: at,
  };
};

export const useSessionDraftsStore = create<SessionDraftsState & SessionDraftsActions>()((set, get) => {
  const draftsOf = (runtimeKey: string): readonly SessionDraft[] => (get().runtimeKey === runtimeKey ? get().drafts : EMPTY);

  const showRow = (runtimeKey: string, draft: SessionDraft): void => {
    set({ drafts: [...draftsOf(runtimeKey).filter((entry) => entry.id !== draft.id), draft], runtimeKey });
  };

  const put = async (draftId: string, runtimeKey: string, body: PutBody, keepFailed = true): Promise<void> => {
    const key = keyOf(runtimeKey, draftId);
    const confirmedBefore = serverDraftKeys.get(key);
    const appliedBefore = appliedLists;
    const response = await runtimeFetch(`/api/session-drafts/${encodeURIComponent(draftId)}`, {
      method: 'PUT',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify(body),
    }).catch(() => null);
    if (!response?.ok) {
      if (keepFailed) {
        const previous = draftsOf(runtimeKey).find((entry) => entry.id === draftId);
        const draft = unsyncedRowOf(draftId, body, previous);
        unsyncedDrafts.set(key, { runtimeKey, body, draft, tooLarge: response?.status === 413 });
        persistUnsynced(key);
        if (runtimeKey === getRuntimeKey()) showRow(runtimeKey, draft);
      }
      if (response?.status === 413) throw new SessionDraftTooLargeError('The draft\'s attachments are too large to keep');
      throw new Error(`Failed to save the draft (${response?.status ?? 'offline'})`);
    }
    forgetUnsynced(key);
    for (const id of body.removedAttachmentNotes ?? []) heldNoteIds.get(key)?.delete(id);
    const parsed = savedSchema.safeParse(await response.json().catch(() => null));
    const confirmed = serverDraftKeys.get(key);
    serverDraftKeys.set(key, parsed.success ? parsed.data.draft.updatedAt : 0);
    if (!parsed.success || runtimeKey !== getRuntimeKey()) return;
    const draft = parsed.data.draft;
    uploadedAttachmentIds.set(key, new Set(draft.attachments.map((attachment) => attachment.id)));
    const listedNewer = confirmed !== undefined && confirmed !== confirmedBefore && confirmed > draft.updatedAt;
    const listedWithout = confirmed === undefined && appliedLists !== appliedBefore;
    if (!listedNewer) showRow(runtimeKey, draft);
    if (listedNewer || listedWithout) void get().load();
  };

  const unsyncedRowsOf = (runtimeKey: string): SessionDraft[] => (
    [...unsyncedDrafts.values()].filter((entry) => entry.runtimeKey === runtimeKey).map((entry) => entry.draft)
  );

  const retryUnsynced = (runtimeKey: string): void => {
    for (const [key, entry] of unsyncedDrafts) {
      if (entry.runtimeKey !== runtimeKey || entry.tooLarge) continue;
      void enqueue(entry.draft.id, async () => {
        const current = unsyncedDrafts.get(key);
        if (!current || current.tooLarge || finishedDraftKeys.has(key) || runtimeKey !== getRuntimeKey()) return;
        bumpRevision(runtimeKey);
        await put(current.draft.id, runtimeKey, current.body);
      }).catch(() => undefined);
    }
  };

  return {
    drafts: EMPTY,
    runtimeKey: null,

    load: async () => {
      const runtimeKey = getRuntimeKey();
      const read = ++lastRead;
      if (get().runtimeKey !== runtimeKey) {
        set({ drafts: unsyncedRowsOf(runtimeKey), runtimeKey });
        shownRead = read;
      }
      const startedAt = revisionOf(runtimeKey);
      const confirmedBefore = new Map(serverDraftKeys);
      const response = await runtimeFetch('/api/session-drafts').catch(() => null);
      const parsed = response?.ok ? listSchema.safeParse(await response.json().catch(() => null)) : null;
      if (!parsed?.success || runtimeKey !== getRuntimeKey() || read < shownRead) return;
      const listed = new Map(parsed.data.drafts.map((draft) => [keyOf(runtimeKey, draft.id), draft.updatedAt]));
      if (startedAt !== revisionOf(runtimeKey) || missesConfirmedWrite(runtimeKey, confirmedBefore, listed)) {
        const writes = [...writeQueues.values()].filter((write) => write.runtimeKey === runtimeKey);
        await Promise.all(writes.map((write) => write.done));
        if (read === lastRead && runtimeKey === getRuntimeKey()) await get().load();
        return;
      }
      shownRead = read;
      appliedLists += 1;
      for (const key of serverDraftKeys.keys()) if (key.startsWith(keyOf(runtimeKey, ''))) serverDraftKeys.delete(key);
      for (const [key, updatedAt] of listed) serverDraftKeys.set(key, updatedAt);
      const unsynced = unsyncedRowsOf(runtimeKey);
      const unsyncedIds = new Set(unsynced.map((draft) => draft.id));
      set({ drafts: [...parsed.data.drafts.filter((draft) => !unsyncedIds.has(draft.id)), ...unsynced], runtimeKey });
      retryUnsynced(runtimeKey);
    },

    save: (draftId, content) => {
      const runtimeKey = getRuntimeKey();
      const unloaded = storedAttachmentsOutsideComposer(draftId, content.attachments.map(attachmentIdOf));
      return enqueue(draftId, async () => {
        const key = keyOf(runtimeKey, draftId);
        if (finishedDraftKeys.has(key) || runtimeKey !== getRuntimeKey()) return;
        bumpRevision(runtimeKey);
        const uploaded = uploadedAttachmentIds.get(key) ?? new Set<string>();
        const local: SessionDraftAttachmentNote[] = [];
        const attachments: PutBody['attachments'] = content.attachments.flatMap((file) => {
          const base = { id: attachmentIdOf(file), filename: file.filename, mimeType: file.mimeType, size: file.size };
          if (file.source === 'local' && file.saveOnSend && !file.dataUrl) {
            local.push({ id: base.id, filename: file.filename, size: file.size, reason: 'too-large' });
            return [];
          }
          const serverPath = serverPathOf(file);
          if (serverPath) return [{ ...base, path: serverPath }];
          if (file.source !== 'local' || !file.dataUrl.startsWith('data:')) return [];
          return [uploaded.has(base.id) ? base : { ...base, dataUrl: file.dataUrl }];
        });
        attachments.push(...unloaded);
        const held = heldNoteIds.get(key) ?? new Set<string>();
        for (const note of local) held.add(note.id);
        heldNoteIds.set(key, held);
        const removed = [...held].filter((id) => !local.some((note) => note.id === id));
        await put(draftId, runtimeKey, {
          directory: content.directory,
          projectId: content.projectId,
          targetFolderId: content.targetFolderId,
          lead: content.lead === true ? true : undefined,
          text: content.text,
          mentions: [...content.mentions],
          attachments,
          attachmentNotes: local.length > 0 ? local.slice(0, MAX_ATTACHMENT_NOTES) : undefined,
          removedAttachmentNotes: removed.length > 0 ? removed : undefined,
        });
      });
    },

    discard: (draftId, options) => enqueue(draftId, async () => {
      const key = uploadKey(draftId);
      if (options?.final) finishedDraftKeys.add(key);
      forgetUnsynced(key);
      uploadedAttachmentIds.delete(key);
      composerAttachmentIds.delete(key);
      const runtimeKey = getRuntimeKey();
      bumpRevision(runtimeKey);
      const previous = draftsOf(runtimeKey);
      if (get().runtimeKey === runtimeKey) set({ drafts: previous.filter((draft) => draft.id !== draftId) });
      const response = await runtimeFetch(`/api/session-drafts/${encodeURIComponent(draftId)}`, { method: 'DELETE' }).catch(() => null);
      const onServer = serverDraftKeys.has(key);
      if (response?.ok) serverDraftKeys.delete(key);
      if (response?.ok || !onServer) heldNoteIds.delete(key);
      if (response?.ok || !onServer || runtimeKey !== getRuntimeKey()) return;
      const removed = previous.find((draft) => draft.id === draftId);
      if (removed && get().runtimeKey === runtimeKey) {
        set((state) => ({ drafts: state.drafts.some((draft) => draft.id === draftId) ? state.drafts : [...state.drafts, removed] }));
      }
      throw new Error('Failed to discard the draft');
    }),

    move: (draftId, directory) => enqueue(draftId, async () => {
      const key = uploadKey(draftId);
      const runtimeKey = getRuntimeKey();
      const draft = draftsOf(runtimeKey).find((entry) => entry.id === draftId);
      if (!draft || finishedDraftKeys.has(key) || draft.directory === directory) return;
      bumpRevision(runtimeKey);
      const unsynced = unsyncedDrafts.get(key);
      await put(draftId, runtimeKey, unsynced ? { ...unsynced.body, directory } : {
        directory,
        projectId: draft.projectId,
        text: draft.text,
        mentions: draft.mentions,
        attachments: draft.attachments.map(({ id, filename, mimeType, size }) => ({ id, filename, mimeType, size })),
      }, false).catch(() => {
        throw new Error('Failed to move the draft');
      });
    }),
  };
});

export const readSessionDraftAttachment = async (draftId: string, attachment: SessionDraftAttachment): Promise<string | null> => {
  if (attachment.kind !== 'data') return null;
  const response = await runtimeFetch(`/api/session-drafts/${encodeURIComponent(draftId)}/attachments/${encodeURIComponent(attachment.id)}`).catch(() => null);
  if (!response?.ok) return null;
  const blob = await response.blob();
  return new Promise((resolve) => {
    const reader = new FileReader();
    reader.onload = () => resolve(reader.result instanceof ArrayBuffer ? null : reader.result);
    reader.onerror = () => resolve(null);
    reader.readAsDataURL(blob);
  });
};

const storedAttachmentsOutsideComposer = (draftId: string, composerIds: readonly string[]) => {
  const key = uploadKey(draftId);
  const held = composerAttachmentIds.get(key) ?? new Set<string>();
  for (const id of composerIds) held.add(id);
  composerAttachmentIds.set(key, held);
  const { drafts, runtimeKey } = useSessionDraftsStore.getState();
  if (runtimeKey !== getRuntimeKey()) return [];
  return (drafts.find((draft) => draft.id === draftId)?.attachments ?? [])
    .filter(({ id }) => !held.has(id))
    .map(({ id, filename, mimeType, size }) => ({ id, filename, mimeType, size }));
};

export const hasUnloadedSessionDraftAttachments = (draftId: string): boolean => storedAttachmentsOutsideComposer(draftId, []).length > 0;
