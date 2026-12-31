import fs from 'node:fs/promises';
import path from 'node:path';
import { logicalKey, logicalKeyComponents, type JsonObject } from '@openchamber/account-core';
import { z } from 'zod';
import { binding } from '../../../native.js';
import {
  draftAttachmentNoteSchema, draftDataAttachmentSchema, draftStorageIdSchema, findDraftAttachment, storedDraftSchema,
} from '../../session-drafts/routes.js';
import { createProjectScopeBindings, projectScopeOf } from './projects.js';
import {
  FILE_CONTENT_TYPE, fileItem, fileStamp, JSON_CONTENT_TYPE, jsonItem, MAX_ITEM_BYTES, parseJsonItem,
  readOptionalFile, revisionOf, watchFolder,
} from './support.js';
import type { createDraftsAdapter as Factory } from '../../../../contracts/lib/account-sync/adapters/drafts.js';
import type { ApplyOp, ApplyResult, Listing } from '../../../../contracts/lib/account-sync/contracts.js';
import type { StoredDraft } from '../../../../contracts/lib/session-drafts/routes.js';

type Attachment = StoredDraft['attachments'][number];
type Key = { scope: string; id: string; attachmentId: string | null };
type Projects = Awaited<ReturnType<ReturnType<typeof createProjectScopeBindings>['list']>>;
const absolute = (dir: string) => path.posix.isAbsolute(dir) || path.win32.isAbsolute(dir);
const relative = (dir: string) => !absolute(dir) && !dir.includes('\0') && !dir.split(/[\\/]/).some(part => part === '.' || part === '..');
const subdir = (root: string, dir: string) => path.relative(root, dir).split(path.sep).join('/');
const contains = (root: string, dir: string) => absolute(dir) && relative(subdir(root, dir));
const manifest = storedDraftSchema.omit({
  id: true, directory: true, projectId: true, attachments: true, detachedAttachments: true, attachmentNotes: true, suppressedAttachmentNotes: true,
}).extend({
  relativeDirectory: z.string().max(4096).refine(relative),
  attachments: draftDataAttachmentSchema.extend({
    size: z.number().int().min(0).max(MAX_ITEM_BYTES), key: z.string(),
  }).array().max(20),
  attachmentNotes: draftAttachmentNoteSchema.array().max(20),
});
const valid = (id: string) => draftStorageIdSchema.safeParse(id).success;
const parse = binding<(parts: string[], check: typeof valid) => Key | null>('account.draftKey');
const parseKey = (key: string) => parse(logicalKeyComponents(key), valid);
const priority = binding<(op: ApplyOp, key: Key | null) => number>('account.draftRank');
const local = binding<(entry: Attachment, max: number) => boolean>('account.draftLocal');
const localOnly = (entry: Attachment) => local(entry, MAX_ITEM_BYTES);
const projectOf = binding<(draft: StoredDraft, projects: Projects, within: typeof contains) =>
  [string, { id: string; directory: string }] | undefined>('account.draftOwner');
const checkLinks = binding<(op: ApplyOp, attachments: z.infer<typeof manifest>['attachments'], existing: Attachment[],
  key: (id: string) => string) => ApplyResult | undefined>('account.draftLinks');
const checkAttachment = binding<(op: ApplyOp, entry: ReturnType<typeof findDraftAttachment> | null,
  context: { detached?: boolean; local: boolean; present: boolean }, max: number, contentType: string,
  isOpen: () => boolean) => ApplyResult | undefined>('account.draftAttachment');
const attachmentKey = (scope: string, id: string, file: string) => logicalKey(scope, id, 'att', file);

function encode(scope: string, root: string, draft: StoredDraft) {
  const notes = new Map((draft.attachmentNotes ?? []).map(note => [note.id, note]));
  const attachments = draft.attachments.flatMap(entry => {
    const { id, kind, size, filename, mimeType } = entry;
    if (localOnly(entry)) {
      if (!draft.suppressedAttachmentNotes?.includes(id)) {
        notes.set(id, kind === 'path' ? { id, size, reason: 'machine-bound' }
          : { id, size, reason: 'too-large', filename: path.win32.basename(filename) });
      }
      return [];
    }
    notes.delete(id);
    return [{ id, kind, size, mimeType, filename: path.win32.basename(filename), key: attachmentKey(scope, draft.id, id) }];
  });
  const value: JsonObject = {
    relativeDirectory: subdir(root, draft.directory), text: draft.text, mentions: draft.mentions.filter(value => !absolute(value)),
    attachments, createdAt: draft.createdAt, updatedAt: draft.updatedAt,
    attachmentNotes: [...notes.values()].slice(0, 20).map(({ filename, ...note }) => filename === undefined ? note : { ...note, filename }),
  };
  if (draft.targetFolderId && !draft.targetFolderId.startsWith('archived:')) value.targetFolderId = draft.targetFolderId;
  if (draft.lead) value.lead = true;
  return jsonItem(value);
}
export const createDraftsAdapter: typeof Factory = ({ sessionDraftsStore: store, projectIdentityRuntime: identity, dataDir }) => {
  const projects = createProjectScopeBindings(identity, dataDir, 'drafts').list;
  const file = 'session-drafts.json';
  async function bodyOf(draft: StoredDraft, id: string) {
    const entry = draft.attachments.find(item => item.id === id);
    const source = store.attachmentPath(draft.id, id);
    if (entry?.kind === 'data' && !entry.pending) return fileItem(new Uint8Array(await fs.readFile(source)));
    if (!draft.detachedAttachments?.some(item => item.id === id)) return null;
    const bytes = await readOptionalFile(source);
    return bytes ? fileItem(bytes) : null;
  }
  async function viewOf(draft: StoredDraft, scope: string, root: string) {
    const stamps = new Map<string, string>();
    for (const entry of draft.attachments) {
      if (entry.kind === 'data' && !entry.pending && !localOnly(entry)) stamps.set(entry.id, await store.attachmentStamp(draft.id, entry.id));
    }
    const item = encode(scope, root, draft);
    const revision = revisionOf(JSON.stringify([revisionOf(item.body), [...stamps]]));
    return { item, revision, stamps };
  }
  async function apply(op: ApplyOp): Promise<ApplyResult> {
    const parsed = parseKey(op.key);
    const { key } = op;
    if (!parsed || parsed.scope !== op.scope) return { key, result: 'rejected', reason: 'invalid draft key' };
    const { id, scope, attachmentId } = parsed;
    const keep = (reason: string, result: 'deferred' | 'rejected' = 'deferred') =>
      ({ type: 'keep' as const, value: { key, result, reason } });
    return store.importItem<ApplyResult>(id, async current => {
      const mapped = await projects();
      const project = mapped.get(scope);
      if (!project) return keep('project unavailable');
      if (current && projectOf(current, mapped, contains)?.[0] !== scope) return keep('draft id already used in another scope');
      const view = current && !attachmentId ? await viewOf(current, scope, project.directory) : null;
      const body = current && attachmentId ? await bodyOf(current, attachmentId) : null;
      const changed = { key, result: 'changed' as const };
      if ((body ? revisionOf(body.body) : view?.revision ?? null) !== op.expectedRevision) return { type: 'keep', value: changed };
      const value = { key, result: 'applied' as const, revision: op.type === 'put' ? revisionOf(op.item.body) : null };
      const personal = current?.attachments.filter(localOnly) ?? [];
      if (attachmentId) {
        const entry = current && findDraftAttachment(current, attachmentId);
        const detached = current?.detachedAttachments?.some(item => item.id === attachmentId);
        const failure = checkAttachment(op, entry, { detached, local: personal.length > 0, present: Boolean(body) },
          MAX_ITEM_BYTES, FILE_CONTENT_TYPE, () => store.isOpen(id));
        if (failure) return { type: 'keep', value: failure };
        if (op.type === 'delete') return { type: 'remove-attachment', attachmentId, value, changed,
          matches: bytes => revisionOf(bytes) === op.expectedRevision };
        return { type: 'attachment', attachmentId, data: op.item.body, value };
      }
      if (op.type === 'delete') return personal.length ? keep('draft has local-only attachments') : { type: 'draft', draft: null, value };
      try {
        const { relativeDirectory, attachments, ...fields } = parseJsonItem(op.item, manifest);
        const failure = checkLinks(op, attachments, personal, name => attachmentKey(scope, id, name));
        if (failure) return { type: 'keep', value: failure };
        const draft: StoredDraft = {
          ...fields, id, projectId: project.id, directory: path.join(project.directory, relativeDirectory),
          attachments: await Promise.all(attachments.map(async ({ key: _key, ...entry }) => {
            const old = current?.attachments.find(item => item.id === entry.id);
            const detached = current?.detachedAttachments?.find(item => item.id === entry.id);
            const ready = detached && await fileStamp(store.attachmentPath(id, entry.id));
            const stamp = old?.kind === 'data' ? old.stamp : detached?.stamp;
            return { ...entry, stamp, pending: ready ? undefined : old?.kind === 'data' ? old.pending : true as const };
          })),
        };
        const canonical = encode(scope, project.directory, draft);
        if (op.item.contentType !== JSON_CONTENT_TYPE || Object.keys(op.item.meta).length || !Buffer.from(canonical.body).equals(op.item.body)) {
          return keep('noncanonical draft item', 'rejected');
        }
        draft.mentions.push(...current?.mentions.filter(absolute) ?? []);
        if (draft.mentions.length > 500) return keep('draft has local-only mentions');
        const retained = new Set(attachments.map(entry => entry.id));
        const removed = (current?.attachments ?? []).flatMap(entry => entry.kind === 'data' && !entry.pending && !localOnly(entry)
          ? [{ ...draftDataAttachmentSchema.parse(entry), stamp: entry.stamp ?? view?.stamps.get(entry.id) }] : []);
        draft.detachedAttachments = [...current?.detachedAttachments ?? [], ...removed].filter(entry => !retained.has(entry.id));
        draft.attachments.push(...personal);
        draft.suppressedAttachmentNotes = personal.map(entry => entry.id);
        const { revision } = await viewOf(draft, scope, project.directory);
        return { type: 'draft', draft, value: { ...value, revision } };
      } catch { return keep('invalid draft item', 'rejected'); }
    });
  }
  return {
    namespace: 'drafts', schemaVersion: 1, upload: { mode: 'debounce', ms: 10000 }, keepBase: 'hash',
    compress: true, pad: false, available: () => ({ ok: true }), scopeOf: projectScopeOf,
    async list() {
      const mapped = await projects();
      const scopes = new Map([...mapped.keys()].map(id => [id, { id, complete: true }]));
      const items: Listing['items'] = [];
      for (const draft of (await store.readForSync()).drafts) {
        const owner = projectOf(draft, mapped, contains);
        if (!owner) {
          const entry = draft.projectId && scopes.get(identity.storageIdOf(draft.projectId));
          if (entry) entry.complete = false;
          continue;
        }
        const [scope, project] = owner;
        const view = await viewOf(draft, scope, project.directory);
        items.push({ key: logicalKey(scope, draft.id), scope, fingerprint: view.revision });
        for (const entry of draft.attachments) {
          if (entry.kind !== 'data' || entry.pending) continue;
          const fingerprint = view.stamps.get(entry.id) ?? await store.attachmentStamp(draft.id, entry.id);
          if (fingerprint) items.push({ key: attachmentKey(scope, draft.id, entry.id), scope, fingerprint });
          else {
            const listed = scopes.get(scope);
            if (listed) listed.complete = false;
          }
        }
        for (const entry of draft.detachedAttachments ?? []) {
          const fingerprint = await store.attachmentStamp(draft.id, entry.id);
          if (fingerprint) items.push({ key: attachmentKey(scope, draft.id, entry.id), scope, fingerprint });
        }
      }
      return { scopes: [...scopes.values()], items };
    },
    async read(key) {
      const parsed = parseKey(key);
      const project = parsed && (await projects()).get(parsed.scope);
      const draft = parsed && (await store.readStore()).drafts.find(item => item.id === parsed.id);
      if (parsed && project && draft) {
        if (!parsed.attachmentId) {
          const { item, revision } = await viewOf(draft, parsed.scope, project.directory);
          return { item, revision };
        }
        const item = await bodyOf(draft, parsed.attachmentId);
        if (item) return { item, revision: revisionOf(item.body) };
      }
      throw new Error('Draft item no longer exists');
    },
    async apply(ops) {
      const rank = (op: ApplyOp) => priority(op, parseKey(op.key));
      const results: ApplyResult[] = [];
      for (const op of [...ops].sort((a, b) => rank(a) - rank(b))) results.push(await apply(op));
      return results;
    },
    watch(notify) {
      const off = store.subscribe(origin => origin ? notify({ origin }) : notify());
      const unsubscribe = identity.subscribe(() => notify());
      const stop = watchFolder(dataDir, notify, () => fileStamp(path.join(dataDir, file)));
      return () => { off(); unsubscribe(); stop(); };
    },
    async snapshot(dir) {
      await fs.mkdir(dir, { recursive: true, mode: 0o700 });
      await fs.writeFile(path.join(dir, file), JSON.stringify(await store.readStore()), { mode: 0o600 });
      try { await fs.cp(path.join(dataDir, 'session-drafts'), path.join(dir, 'session-drafts'), { recursive: true }); }
      catch (error) { if (!(error instanceof Error && 'code' in error && error.code === 'ENOENT')) throw error; }
    },
  };
};
