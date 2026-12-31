import { mergeFields } from '@openchamber/account-core';
import { z } from 'zod';
import { binding } from './native.js';
import { folderAliases, folderSchema, joinSiblingFolders, resolveFolderAlias, siblingName, TOMBSTONE_TTL_MS } from './lib/session-folders/folder-changes.js';
import { jsonItem, parseJsonItem } from './lib/account-sync/adapters/support.js';
import type { ApplyOp, MergeInput } from '../contracts/lib/account-sync/contracts.js';
import type { StoredFolderSnapshot as Snapshot, SessionFolder as Folder } from '../contracts/lib/session-folders/contracts.js';

const less = (a: string, b: string) => a < b;
const siblings = binding<(rows: Folder[], aliases: ReturnType<typeof folderAliases>, resolve: typeof resolveFolderAlias,
  join: typeof joinSiblingFolders, name: typeof siblingName, compare: typeof less) => Folder[]>('account.filingSiblings');
const members = binding<(rows: Folder[], compare: typeof less) => Map<string, string>>('account.filingMembers');
const order = z.object({ ids: z.string().array() });
const idOf = (component: string) => component.startsWith(':') ? component.slice(1) : component;
const orderOf = (data: Snapshot, dir: string) => data.folderOrder?.[dir] ?? (data.foldersMap[dir] ?? []).map(row => row.id);
const unique = (ids: string[]) => [...new Set(ids)];
function ordered(rows: Folder[], ids: string[]) {
  const index = new Map(ids.map((id, rank) => [id, rank]));
  return rows.sort((a, b) => (index.get(a.id) ?? ids.length) - (index.get(b.id) ?? ids.length));
}
function sources(row: Folder, device: string) {
  const ids = new Map(Object.entries(row.sessionSources ?? {}));
  return Object.fromEntries(row.sessionIds.map(id => [id, ids.get(id) ?? device]));
}
const fields = ({ id, name, createdAt, parentId, sessionIds, mergedFolderIds }: Folder) =>
  ({ id, name, createdAt, parentId: parentId ?? null, sessionIds, mergedFolderIds: mergedFolderIds ?? [] });
function encode(row: Folder, device: string) {
  return jsonItem({ ...fields(row), sessionIds: unique(row.sessionIds).sort(), sessionSources: sources(row, device),
    mergedFolderIds: unique(row.mergedFolderIds ?? []).filter(id => id > row.id).sort() });
}
export function normalizeFolders(input: Snapshot, dirs: string[], at: number, device: string) {
  let next = input;
  for (const dir of dirs) {
    const rows = input.foldersMap[dir] ?? [];
    const aliases = folderAliases(rows);
    const resolve = (id: string) => resolveFolderAlias(id, aliases);
    const retired = new Map<string, number>();
    const from = (row: Folder) => ({ ...row, sessionSources: sources(row, device) });
    const merged = siblings(rows, aliases, resolveFolderAlias, (winner, loser) => {
      const row = joinSiblingFolders(from(winner), from(loser));
      row.sessionIds.sort();
      row.mergedFolderIds = unique([...(row.mergedFolderIds ?? []), loser.id]).sort();
      aliases.set(loser.id, winner.id);
      retired.set(loser.id, at);
      return row;
    }, siblingName, less);
    const placement = members(merged, less);
    const normalized = merged.map(row => {
      const sessionIds = row.sessionIds.filter(id => placement.get(id) === row.id);
      return sessionIds.length === row.sessionIds.length ? row : { ...row, sessionIds };
    });
    const original = orderOf(input, dir);
    const ids = unique(original.map(resolve));
    if (normalized.length === rows.length && normalized.every((row, i) => row === rows[i])
      && ids.length === original.length && ids.every((id, i) => id === original[i])) continue;
    next = { ...next, foldersMap: { ...next.foldersMap, [dir]: ordered(normalized, ids) },
      folderOrder: { ...next.folderOrder, [dir]: ids }, deletedFolderIds: { ...next.deletedFolderIds, ...Object.fromEntries(retired) },
      collapsedFolderIds: unique(next.collapsedFolderIds.map(resolve)) };
  }
  return next;
}
export function folderBody(data: Snapshot, dir: string, component: string, device: string) {
  if (component === 'order') {
    const ids = orderOf(data, dir);
    return ids.length || data.folderOrder?.[dir] ? jsonItem({ ids }) : null;
  }
  const id = idOf(component);
  if (Object.hasOwn(data.deletedFolderIds ?? {}, id)) return null;
  const row = data.foldersMap[dir]?.find(entry => entry.id === id);
  return row ? encode(row, device) : null;
}
export function wasDeleted(before: Snapshot, next: Snapshot, dir: string, component: string, now: number) {
  const id = idOf(component);
  const removed = before.deletedFolderIds ?? {};
  const at = Object.hasOwn(removed, id) ? removed[id] : undefined;
  if (at === undefined || now - at > TOMBSTONE_TTL_MS) return false;
  const rows = next.foldersMap[dir] ?? [];
  const winner = resolveFolderAlias(id, folderAliases(rows));
  return winner === id || !rows.some(row => row.id === winner);
}
export function importFolder(data: Snapshot, dir: string, component: string, op: ApplyOp, at: number): Snapshot | null {
  const rows = data.foldersMap[dir] ?? [];
  if (component === 'order') {
    const folderOrder = { ...data.folderOrder };
    if (op.type === 'delete') delete folderOrder[dir];
    else folderOrder[dir] = parseJsonItem(op.item, order).ids;
    return { ...data, folderOrder, foldersMap: { ...data.foldersMap, [dir]: ordered([...rows], folderOrder[dir] ?? []) } };
  }
  const id = idOf(component);
  const deletedFolderIds = { ...data.deletedFolderIds };
  const remaining = rows.filter(row => row.id !== id);
  if (op.type === 'put') {
    const row = parseJsonItem(op.item, folderSchema);
    if (row.id !== id) throw new Error('Folder id does not match its key');
    if (Object.entries(data.foldersMap).some(([scope, list]) => scope !== dir && list.some(entry => entry.id === id))) return null;
    delete deletedFolderIds[id];
    remaining.push(row);
  } else Object.defineProperty(deletedFolderIds, id, { value: at, enumerable: true, writable: true, configurable: true });
  return { ...data, deletedFolderIds, foldersMap: { ...data.foldersMap, [dir]: ordered(remaining, orderOf(data, dir)) } };
}
export function mergeFolder({ base, local, remote }: MergeInput, device: string, preferLocal: boolean) {
  const left = parseJsonItem(local.item!, folderSchema);
  const right = parseJsonItem(remote.item!, folderSchema);
  if (!base && siblingName(left) === siblingName(right)) {
    return encode(preferLocal ? joinSiblingFolders(left, right) : joinSiblingFolders(right, left), device);
  }
  const ancestor = base && parseJsonItem(base, folderSchema);
  const { merged } = mergeFields({ base: ancestor && fields(ancestor), local: { ...local, value: fields(left) },
    remote: { ...remote, value: fields(right) }, sets: ['sessionIds', 'mergedFolderIds'] });
  const owners = mergeFields({ base: ancestor?.sessionSources ?? null, local: { ...local, value: left.sessionSources ?? {} },
    remote: { ...remote, value: right.sessionSources ?? {} } });
  return encode(folderSchema.parse({ ...merged, sessionSources: owners.merged }), device);
}
