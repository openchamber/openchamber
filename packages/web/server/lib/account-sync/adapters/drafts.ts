import fs from 'node:fs/promises';
import path from 'node:path';
import { logicalKey, logicalKeyComponents, type JsonObject } from '@openchamber/account-core';
import { z } from 'zod';
import {
  draftAttachmentNoteSchema, draftDataAttachmentSchema, draftStorageIdSchema, findDraftAttachment, storedDraftSchema, type StoredDraft,
} from '../../session-drafts/routes.js';
import type { ApplyOp, ApplyResult, SyncAdapter } from '../contracts.js';
import { createProjectScopeBindings, projectScopeOf } from './projects.js';
import type { AccountSyncServices } from './services.js';
import { FILE_CONTENT_TYPE, fileItem, fileStamp, JSON_CONTENT_TYPE, jsonItem, MAX_ITEM_BYTES, parseJsonItem, readOptionalFile, revisionOf, watchFolder } from './support.js';

const isAbsolute = (value: string) => path.posix.isAbsolute(value) || path.win32.isAbsolute(value);
const isRelativeDirectory = (value: string) =>
  !isAbsolute(value) && !value.includes('\0') && value.split(/[\\/]/).every((part) => part !== '..' && part !== '.');

const manifestSchema = storedDraftSchema.omit({
  id: true, directory: true, projectId: true, attachments: true, detachedAttachments: true, attachmentNotes: true, suppressedAttachmentNotes: true,
}).extend({
  relativeDirectory: z.string().max(4096).refine(isRelativeDirectory),
  attachments: z.array(draftDataAttachmentSchema.extend({
    size: z.number().int().min(0).max(MAX_ITEM_BYTES),
    key: z.string(),
  })).max(20),
  attachmentNotes: z.array(draftAttachmentNoteSchema).max(20),
});

type Attachment = StoredDraft['attachments'][number];
const isLocalOnly = (attachment: Attachment) => attachment.kind === 'path' || attachment.size > MAX_ITEM_BYTES;
const attachmentKey = (scope: string, draftId: string, id: string) => logicalKey(scope, draftId, 'att', id);
const localNote = ({ id, kind, size, filename }: Attachment) => kind === 'path'
  ? { id, reason: 'machine-bound' as const, size }
  : { id, reason: 'too-large' as const, size, filename: path.win32.basename(filename) };

const relativeDirectoryOf = (root: string, directory: string) => path.relative(root, directory).split(path.sep).join('/');

const draftItem = (scope: string, root: string, draft: StoredDraft) => {
  const { id, targetFolderId, lead, text, mentions, attachments, createdAt, updatedAt } = draft;
  const notes = new Map((draft.attachmentNotes ?? []).map((note) => [note.id, note]));
  const portable = attachments.flatMap((attachment) => {
    const { id: attachmentId, kind, filename, mimeType, size } = attachment;
    if (kind === 'path' || size > MAX_ITEM_BYTES) {
      if (!draft.suppressedAttachmentNotes?.includes(attachmentId)) notes.set(attachmentId, localNote(attachment));
      return [];
    }
    notes.delete(attachmentId);
    return [{ id: attachmentId, kind, filename: path.win32.basename(filename), mimeType, size, key: attachmentKey(scope, id, attachmentId) }];
  });
  const manifest: JsonObject = {
    relativeDirectory: relativeDirectoryOf(root, draft.directory), text, mentions: mentions.filter((mention) => !isAbsolute(mention)),
    attachments: portable,
    attachmentNotes: [...notes.values()].slice(0, 20).map(({ filename, ...note }) => filename === undefined ? note : { ...note, filename }),
    createdAt, updatedAt,
  };
  if (targetFolderId && !targetFolderId.startsWith('archived:')) manifest.targetFolderId = targetFolderId;
  if (lead) manifest.lead = lead;
  return jsonItem(manifest);
};

const parseKey = (key: string) => {
  const [scope, id, kind, attachmentId, extra] = logicalKeyComponents(key);
  if (!scope || !draftStorageIdSchema.safeParse(id).success || !id || extra !== undefined) return null;
  if (kind === undefined) return { scope, id, attachmentId: null };
  if (kind !== 'att' || !attachmentId || !draftStorageIdSchema.safeParse(attachmentId).success) return null;
  return { scope, id, attachmentId };
};

export const createDraftsAdapter = ({ sessionDraftsStore: store, projectIdentityRuntime, dataDir }: Pick<AccountSyncServices, 'sessionDraftsStore' | 'projectIdentityRuntime' | 'dataDir'>): SyncAdapter => {
  const projects = createProjectScopeBindings(projectIdentityRuntime, dataDir, 'drafts').list;
  type Projects = Awaited<ReturnType<typeof projects>>;
  const projectOf = (draft: StoredDraft, mapped: Projects) => [...mapped.entries()]
    .filter(([, project]) => (!draft.projectId || draft.projectId === project.id)
      && isAbsolute(draft.directory) && isRelativeDirectory(relativeDirectoryOf(project.directory, draft.directory)))
    .sort(([, a], [, b]) => b.directory.length - a.directory.length)[0];
  const file = path.join(dataDir, 'session-drafts.json');
  const attachmentItem = async (draft: StoredDraft, id: string) => {
    const attachment = draft.attachments.find((entry) => entry.id === id);
    const file = store.attachmentPath(draft.id, id);
    if (attachment?.kind === 'data' && !attachment.pending) return fileItem(new Uint8Array(await fs.readFile(file)));
    if (!draft.detachedAttachments?.some((entry) => entry.id === id)) return null;
    const bytes = await readOptionalFile(file);
    return bytes ? fileItem(bytes) : null;
  };
  const draftView = async (draft: StoredDraft, scope: string, root: string) => {
    const stamps = new Map<string, string>();
    for (const attachment of draft.attachments) {
      if (attachment.kind === 'data' && !attachment.pending && !isLocalOnly(attachment)) {
        stamps.set(attachment.id, await store.attachmentStamp(draft.id, attachment.id));
      }
    }
    const item = draftItem(scope, root, draft);
    return { item, revision: revisionOf(JSON.stringify([revisionOf(item.body), [...stamps]])), stamps };
  };

  const applyOne = async (op: ApplyOp): Promise<ApplyResult> => {
    const key = parseKey(op.key);
    if (!key || key.scope !== op.scope) return { key: op.key, result: 'rejected', reason: 'invalid draft key' };
    const { scope, id, attachmentId } = key;
    const keep = (result: 'deferred' | 'rejected', reason: string) => ({
      type: 'keep' as const, value: { key: op.key, result, reason },
    });
    return store.importItem<ApplyResult>(id, async (current) => {
      const mapped = await projects();
      const project = mapped.get(scope);
      if (!project) return keep('deferred', 'project unavailable');
      if (current && projectOf(current, mapped)?.[0] !== scope) return keep('deferred', 'draft id already used in another scope');
      const view = current && !attachmentId ? await draftView(current, scope, project.directory) : null;
      const body = current && attachmentId ? await attachmentItem(current, attachmentId) : null;
      if ((body ? revisionOf(body.body) : view?.revision ?? null) !== op.expectedRevision) {
        return { type: 'keep', value: { key: op.key, result: 'changed' } };
      }
      const value = { key: op.key, result: 'applied' as const, revision: op.type === 'put' ? revisionOf(op.item.body) : null };
      if (attachmentId) {
        const attachment = current && findDraftAttachment(current, attachmentId);
        const detached = current?.detachedAttachments?.some((entry) => entry.id === attachmentId);
        if (!attachment) return keep('deferred', 'draft attachment not declared');
        if (isLocalOnly(attachment)) return keep('deferred', 'attachment is local to this machine');
        if (op.type === 'delete') {
          if (!detached && current?.attachments.some(isLocalOnly)) {
            return keep('deferred', 'draft has local-only attachments');
          }
          return {
            type: 'remove-attachment', attachmentId, value, changed: { key: op.key, result: 'changed' },
            matches: (bytes) => revisionOf(bytes) === op.expectedRevision,
          };
        }
        if (detached) return keep('deferred', 'draft attachment not declared');
        if (!body && !store.isOpen(id)) return keep('deferred', 'lazy');
        if (op.item.contentType !== FILE_CONTENT_TYPE || op.item.body.length > MAX_ITEM_BYTES || Object.keys(op.item.meta).length !== 0) {
          return keep('rejected', 'invalid draft attachment body');
        }
        if (op.item.body.length !== attachment.size) return keep('deferred', 'draft attachment size has changed');
        return { type: 'attachment', attachmentId, data: op.item.body, value };
      }
      const localOnly = current?.attachments.filter(isLocalOnly) ?? [];
      if (op.type === 'delete') {
        return localOnly.length === 0 ? { type: 'draft', draft: null, value } : keep('deferred', 'draft has local-only attachments');
      }
      try {
        const { relativeDirectory, attachments, ...manifest } = parseJsonItem(op.item, manifestSchema);
        if (attachments.some((entry) => entry.key !== attachmentKey(scope, id, entry.id)) || new Set(attachments.map((entry) => entry.id)).size !== attachments.length) {
          return keep('rejected', 'invalid draft attachment keys');
        }
        if (localOnly.some((entry) => attachments.some((incoming) => incoming.id === entry.id)) || localOnly.length + attachments.length > 20) {
          return keep('deferred', 'draft has local-only attachments');
        }
        const draft: StoredDraft = {
          ...manifest, id, projectId: project.id, directory: path.join(project.directory, relativeDirectory),
          attachments: await Promise.all(attachments.map(async ({ key: _key, ...entry }) => {
            const old = current?.attachments.find((existing) => existing.id === entry.id);
            const detached = current?.detachedAttachments?.find((existing) => existing.id === entry.id);
            const ready = detached && await fileStamp(store.attachmentPath(id, entry.id));
            const stamp = old?.kind === 'data' ? old.stamp : detached?.stamp;
            return { ...entry, pending: ready ? undefined : old?.kind === 'data' ? old.pending : true as const, stamp };
          })),
        };
        const portable = draftItem(scope, project.directory, draft);
        if (op.item.contentType !== JSON_CONTENT_TYPE || Object.keys(op.item.meta).length !== 0 || !Buffer.from(portable.body).equals(op.item.body)) {
          return keep('rejected', 'noncanonical draft item');
        }
        const mentions = [...draft.mentions, ...(current?.mentions.filter(isAbsolute) ?? [])];
        if (mentions.length > 500) return keep('deferred', 'draft has local-only mentions');
        const detachedAttachments = [
          ...current?.detachedAttachments ?? [],
          ...(current?.attachments.flatMap((entry) =>
            entry.kind === 'data' && !entry.pending && !isLocalOnly(entry)
              ? [{ ...draftDataAttachmentSchema.parse(entry), stamp: entry.stamp ?? view?.stamps.get(entry.id) }]
              : [],
          ) ?? []),
        ].filter((entry) => !attachments.some((incoming) => incoming.id === entry.id));
        const imported = {
          ...draft,
          attachments: [...draft.attachments, ...localOnly],
          detachedAttachments,
          suppressedAttachmentNotes: localOnly.map((attachment) => attachment.id),
          mentions,
        };
        const { revision } = await draftView(imported, scope, project.directory);
        return { type: 'draft', value: { ...value, revision }, draft: imported };
      } catch {
        return keep('rejected', 'invalid draft item');
      }
    });
  };

  return {
    namespace: 'drafts',
    schemaVersion: 1,
    upload: { mode: 'debounce', ms: 10_000 },
    keepBase: 'hash',
    compress: true,
    pad: false,
    available: () => ({ ok: true }),
    scopeOf: projectScopeOf,
    async list() {
      const mapped = await projects();
      const scopes = new Map([...mapped.keys()].map((id) => [id, { id, complete: true }]));
      const items = [];
      for (const draft of (await store.readForSync()).drafts) {
        const owner = projectOf(draft, mapped);
        if (!owner) {
          const scope = draft.projectId && scopes.get(projectIdentityRuntime.storageIdOf(draft.projectId));
          if (scope) scope.complete = false;
          continue;
        }
        const [scope, { directory }] = owner;
        const view = await draftView(draft, scope, directory);
        items.push({ key: logicalKey(scope, draft.id), scope, fingerprint: view.revision });
        for (const attachment of draft.attachments) {
          if (attachment.kind !== 'data' || attachment.pending) continue;
          const fingerprint = view.stamps.get(attachment.id) ?? await store.attachmentStamp(draft.id, attachment.id);
          if (!fingerprint) {
            const listed = scopes.get(scope);
            if (listed) listed.complete = false;
            continue;
          }
          items.push({ key: attachmentKey(scope, draft.id, attachment.id), scope, fingerprint });
        }
        for (const attachment of draft.detachedAttachments ?? []) {
          const fingerprint = await store.attachmentStamp(draft.id, attachment.id);
          if (fingerprint) items.push({ key: attachmentKey(scope, draft.id, attachment.id), scope, fingerprint });
        }
      }
      return { scopes: [...scopes.values()], items };
    },
    async read(key) {
      const parsed = parseKey(key);
      const project = parsed && (await projects()).get(parsed.scope);
      const draft = parsed && (await store.readStore()).drafts.find((entry) => entry.id === parsed.id);
      if (!parsed || !project || !draft) throw new Error('Draft item no longer exists');
      if (!parsed.attachmentId) {
        const { item, revision } = await draftView(draft, parsed.scope, project.directory);
        return { item, revision };
      }
      const item = await attachmentItem(draft, parsed.attachmentId);
      if (!item) throw new Error('Draft item no longer exists');
      return { item, revision: revisionOf(item.body) };
    },
    async apply(ops) {
      const rank = (op: ApplyOp) => parseKey(op.key)?.attachmentId ? (op.type === 'delete' ? 1 : 3) : (op.type === 'put' ? 0 : 2);
      const results = [];
      for (const op of [...ops].sort((a, b) => rank(a) - rank(b))) results.push(await applyOne(op));
      return results;
    },
    watch(markDirty) {
      const stopStore = store.subscribe((origin) => origin ? markDirty({ origin }) : markDirty());
      const stopProjects = projectIdentityRuntime.subscribe(() => markDirty());
      const stopFile = watchFolder(dataDir, markDirty, () => fileStamp(file));
      return () => { stopStore(); stopProjects(); stopFile(); };
    },
    async snapshot(dir) {
      await fs.mkdir(dir, { recursive: true, mode: 0o700 });
      await fs.writeFile(path.join(dir, 'session-drafts.json'), JSON.stringify(await store.readStore()), { mode: 0o600 });
      await fs.cp(path.join(dataDir, 'session-drafts'), path.join(dir, 'session-drafts'), { recursive: true }).catch((error: Error) => {
        if (!('code' in error) || error.code !== 'ENOENT') throw error;
      });
    },
  };
};
