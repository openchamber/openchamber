import { z } from 'zod';
import { applyFolderChange, collectFolderSubtree } from '@openchamber/ui/src/lib/sessionFolders/folderChanges.ts';
import { binding } from '../../native.js';
import type * as API from '../../../contracts/lib/session-folders/folder-changes.js';

const text = z.string();
const id = text.trim().min(1).max(32768);
const name = text.trim().min(1).max(10000);
const ids = id.array().min(1).max(10000);
const timestamp = z.number().finite();
const from = z.record(text, id.nullable()).optional();
export const TOMBSTONE_TTL_MS = 2592000000;
export const folderSchema = z.object({
  id: text, name: text, sessionIds: text.array(), createdAt: timestamp, parentId: text.nullable().optional(),
  sessionSources: z.record(text, text).optional(), mergedFolderIds: text.array().optional(),
});
export const machineSessionsSchema = z.object({
  machine: z.object({ name: text, serverId: text.nullable() }),
  sessions: z.record(text, z.object({ title: text, pin: z.object({ at: timestamp, list: text.nullable() }).nullable() })),
});
const change = z.discriminatedUnion('type', [
  z.object({ type: z.literal('create'), scopeKey: id, folder: z.object({ id, name, parentId: id.nullable(), createdAt: timestamp }) }),
  z.object({ type: z.literal('rename'), scopeKey: id, folderId: id, name }),
  z.object({ type: z.literal('delete'), scopeKey: id, folderIds: ids }),
  z.object({ type: z.literal('assign'), scopeKey: id, folderId: id, sessionIds: ids, from }),
  z.object({ type: z.literal('unassign'), scopeKey: id, sessionIds: ids, from }),
  z.object({ type: z.literal('forget-sessions'), sessionIds: ids }),
  z.object({ type: z.literal('forget-scopes'), scopeKeys: ids }),
  z.object({ type: z.literal('import'), foldersMap: z.record(text, folderSchema.array()), deletedFolderIds: z.record(text, timestamp).optional() }),
]);
export const folderChangesBodySchema = z.object({ changes: change.array().min(1).max(1000) });
export const siblingName = binding<typeof API.siblingName>('core.siblingName');
export const folderAliases = binding<typeof API.folderAliases>('core.folderAliases');
export const resolveFolderAlias = binding<typeof API.resolveFolderAlias>('core.resolveAlias');
export const joinSiblingFolders = binding<typeof API.joinSiblingFolders>('core.joinFolders');
const apply = binding<(...args: [...Parameters<typeof API.applyFolderChanges>, typeof applyFolderChange, typeof collectFolderSubtree]) =>
  ReturnType<typeof API.applyFolderChanges>>('core.folderChanges');
export const applyFolderChanges: typeof API.applyFolderChanges = (snapshot, changes, now) =>
  apply(snapshot, changes, now, applyFolderChange, collectFolderSubtree);
