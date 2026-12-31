import { randomUUID } from 'node:crypto';
import { realpathSync } from 'node:fs';
import { mkdir, readFile, rename, rm, writeFile } from 'node:fs/promises';
import { dirname, isAbsolute, join, resolve, sep } from 'node:path';
import { GUEST_CAPABILITIES, type GuestCapability } from '@openchamber/sdk';
import { z } from 'zod';
import { binding } from '../../native.js';
import { withSourceControlFileLock } from '../source-control/file-lock.js';
import { hasErrorCode } from './input-guards.js';
import { extensionDigestSchema, extensionSourceSchema, guestPackageDigest } from './sync-source.js';
import type * as API from '../../../contracts/lib/guests/persist.js';
import type { ExtensionStore } from '../../../contracts/lib/guests/persist.js';
export type { ExtensionStore };

const text = z.string().min(1);
const strings = z.array(text);
const pathString = text.refine(path => !path.includes('\0'));
const oauth = z.object({ authorizeUrl: text, tokenUrl: text });
const instances = z.union([z.object({ kind: z.literal('fixed'), origin: text }), z.object({ kind: z.literal('user') })]);
const flag = z.literal(true);
const urls = { origin: text.nullable(), identifier: text.nullable(), urls: strings };
const scope = z.object({
  filesystem: strings.optional(), origins: strings.optional(), urlSchemes: strings.optional(), wake: strings.optional(),
  apiOrigin: text.optional(), oauth: oauth.optional(),
  service: z.object({
    exec: strings, sockets: strings,
    sourceControl: z.object({ defaultInstances: strings, custom: z.boolean() }).optional(),
    sessionEvents: z.object({ events: strings, content: z.boolean() }).optional(),
    keepRunning: flag.optional(), schedule: strings.optional(), mentions: flag.optional(),
    sessionControl: z.object({ content: z.boolean() }).optional(), notifications: instances.optional(),
    tracker: z.object({ instances, oauth: oauth.nullable(), urls: strings }).optional(),
    quota: z.object({ providers: strings }).optional(),
  }).optional(),
  links: z.object({ action: text, keys: strings, ...urls }).optional(),
  inlineWidgets: z.array(z.object({ name: text, args: strings, ...urls, content: z.boolean() })).optional(),
});
const identity = z.string().uuid();
const origin = z.object({
  url: pathString, ref: text.max(256).refine(ref => !ref.includes('\0')).optional(),
  gitIdentityId: z.string().trim().min(1).max(128).optional(),
});
export const syncApprovalSchema = z.object({
  digest: extensionDigestSchema,
  granted: z.array(z.enum(GUEST_CAPABILITIES)).min(1).max(GUEST_CAPABILITIES.length),
  scope,
});
export type CapabilityScope = z.infer<typeof scope>;
export type GitOrigin = z.infer<typeof origin>;
export type SyncApproval = z.infer<typeof syncApprovalSchema>;

const table = <T extends z.ZodType>(schema: T) => z.record(z.string(), schema);
const flags = table(flag).optional();
const rawTable = table(z.unknown());
const schema = z.object({
  paths: z.array(pathString), installedIds: table(text).optional(),
  sources: table(z.enum(['path', 'zip', 'git'])).optional(), gitOrigins: rawTable.optional(),
  capabilityGrants: table(z.array(z.string())).optional(), capabilityScopes: rawTable.optional(),
  disabledGuests: flags, notifyEnabledGuests: flags, guestFolders: table(z.array(pathString)).optional(),
  serviceSocketOverrides: table(table(pathString)).optional(), storageIds: rawTable.optional(),
  portableSources: table(z.object({ id: z.string(), source: extensionSourceSchema, pinPending: flag.optional() })).optional(),
  syncApprovals: rawTable.optional(), importedApprovals: flags, pendingSyncRemovals: flags,
});
const known = new Set<string>(GUEST_CAPABILITIES);
const recognized = (name: string): name is GuestCapability => known.has(name);
function validRows<T>(entries: z.output<typeof rawTable>, parser: z.ZodType<T>) {
  return Object.fromEntries(Object.entries(entries).flatMap(([key, value]) => {
    const parsed = parser.safeParse(value);
    return parsed.success ? [[key, parsed.data] as const] : [];
  }));
}
export const extensionsPersistPath = (dataDir: string) => {
  if (!pathString.safeParse(dataDir).success || !isAbsolute(dataDir)) throw new Error('Guest persist needs an absolute OpenChamber data dir');
  return join(dataDir, 'extensions.json');
};
export const guestCopiesDir = (file: string) => join(dirname(file), 'extensions');
function canonical(file: string) {
  try { return realpathSync(file); } catch { return resolve(file); }
}
export const isCopiedGuestRoot = (root: string, file: string) => {
  const dir = canonical(guestCopiesDir(file));
  const target = canonical(root);
  return target === dir || target.startsWith(dir + sep);
};
export async function readExtensionStore(file: string): Promise<ExtensionStore> {
  let raw: string;
  try { raw = await readFile(file, 'utf8'); } catch (error) {
    if (!(error instanceof Error && hasErrorCode(error) && error.code === 'ENOENT')) throw error;
    raw = '{"paths":[]}';
  }
  let data: z.output<typeof schema>;
  try { data = schema.parse(JSON.parse(raw)); } catch { throw new Error('Invalid extensions store'); }
  const grants = Object.entries(data.capabilityGrants ?? {}).map(([id, names]) => [id, names.filter(recognized)] as const);
  return {
    paths: data.paths, sources: data.sources ?? {}, gitOrigins: validRows(data.gitOrigins ?? {}, origin),
    capabilityGrants: Object.fromEntries(grants), capabilityScopes: validRows(data.capabilityScopes ?? {}, scope),
    disabledGuests: data.disabledGuests ?? {}, guestFolders: data.guestFolders ?? {},
    serviceSocketOverrides: data.serviceSocketOverrides ?? {},
    ...(data.installedIds && { installedIds: data.installedIds }),
    ...(data.notifyEnabledGuests && { notifyEnabledGuests: data.notifyEnabledGuests }),
    ...(data.storageIds && { storageIds: validRows(data.storageIds, identity) }),
    ...(data.portableSources && { portableSources: data.portableSources }),
    ...(data.syncApprovals && { syncApprovals: table(syncApprovalSchema).parse(data.syncApprovals) }),
    ...(data.importedApprovals && { importedApprovals: data.importedApprovals }),
    ...(data.pendingSyncRemovals && { pendingSyncRemovals: data.pendingSyncRemovals }),
  };
}
async function lock<T>(file: string, operation: () => Promise<T>, waitMs: number) {
  let completed: { value: T } | undefined;
  try {
    return await withSourceControlFileLock(file, async () => {
      completed = { value: await operation() };
      return completed.value;
    }, { waitMs });
  } catch (error) {
    if (!completed) throw error;
    console.warn('[guests] Could not release an extension lock.');
    return completed.value;
  }
}
export const withGuestCheckoutLock: typeof API.withGuestCheckoutLock = (file, operation, { waitMs = 10_000 } = {}) =>
  lock(`${file}.checkouts.lock`, operation, waitMs);

type StoreWrite = Parameters<typeof API.writeExtensionStore>[1];
type Publication = Parameters<typeof API.onExtensionStorePublished>[0];
const validators = { origin, identity, scope };
const payload = binding<(store: StoreWrite, schemas: typeof validators) => StoreWrite>('spaces.storePayload');
const writers = new Set<Parameters<typeof API.onExtensionStoreWrite>[0]>();
const publications = new Set<Publication>();
export const onExtensionStoreWrite: typeof API.onExtensionStoreWrite = listener => {
  writers.add(listener);
  return () => writers.delete(listener);
};
export const onExtensionStorePublished: typeof API.onExtensionStorePublished = listener => {
  publications.add(listener);
  return () => { publications.delete(listener); };
};
let serial = 0;
async function save(file: string, store: StoreWrite, by?: 'user') {
  const data = payload(store, validators);
  for (const listener of writers) listener(file);
  await mkdir(dirname(file), { recursive: true });
  const temp = `${file}.tmp-${process.pid}-${Date.now()}-${++serial}`;
  try {
    await writeFile(temp, `${JSON.stringify(data, null, 2)}\n`, { flag: 'wx', mode: 0o600 });
    await rename(temp, file);
  } catch (error) {
    await rm(temp, { force: true }).catch(() => undefined);
    throw error;
  }
  for (const listener of writers) listener(file);
  for (const listener of publications) listener(file, by);
}
const writes = new Map<string, Promise<void>>();
function enqueue(file: string, write: () => Promise<void>) {
  const next = (writes.get(file) ?? Promise.resolve()).then(() => lock(`${file}.write.lock`, write, 10_000));
  const tail = next.catch(() => undefined).finally(() => {
    if (writes.get(file) === tail) writes.delete(file);
  });
  writes.set(file, tail);
  return next;
}
export const writeExtensionStore: typeof API.writeExtensionStore = (file, store) => enqueue(file, () => save(file, store));
export const updateExtensionStore: typeof API.updateExtensionStore = (file, mutate, by) => enqueue(file, async () => {
  const next = await mutate(await readExtensionStore(file));
  if (next) await save(file, next, by);
});
export const writeExtensionPaths: typeof API.writeExtensionPaths = (paths, file) =>
  updateExtensionStore(file, current => ({ ...current, paths }));
type Ids = NonNullable<ExtensionStore['storageIds']>;
const allocate = binding<(rows: Parameters<typeof API.ensureGuestStorageIds>[1], paths: string[],
  ids: Ids, result: Ids, generate: typeof randomUUID) => boolean>('spaces.storeIdentity');
export const ensureGuestStorageIds: typeof API.ensureGuestStorageIds = async (file, rows) => {
  const result: Ids = {};
  await updateExtensionStore(file, current => {
    const storageIds = { ...current.storageIds };
    return allocate(rows, current.paths, storageIds, result, randomUUID) ? { ...current, storageIds } : null;
  });
  return result;
};
const canNotify = binding<(current: ExtensionStore, guest: Parameters<typeof API.setGuestNotifyEnabled>[1],
  id: string) => boolean>('spaces.storeNotify');
export const setGuestNotifyEnabled: typeof API.setGuestNotifyEnabled = async (file, guest, enabled) => {
  const uuid = identity.safeParse(guest.storageId);
  if (!uuid.success) return false;
  let saved = false;
  await updateExtensionStore(file, current => {
    if (!canNotify(current, guest, uuid.data)) return null;
    const notifyEnabledGuests = { ...current.notifyEnabledGuests };
    if (enabled) notifyEnabledGuests[guest.id] = true;
    else delete notifyEnabledGuests[guest.id];
    saved = true;
    return { ...current, notifyEnabledGuests };
  });
  return saved;
};
export const withGuestFolders: typeof API.withGuestFolders = (current, id, folders) => {
  const result = { ...current };
  if (folders.length) result[id] = [...folders];
  else delete result[id];
  return result;
};
export const setGuestFolders: typeof API.setGuestFolders = (id, file, folders) =>
  updateExtensionStore(file, current => ({ ...current, guestFolders: withGuestFolders(current.guestFolders, id, folders) }));
export const withCapabilityGrants: typeof API.withCapabilityGrants = (current, id, granted, permissions) => {
  const capabilityGrants = { ...current.capabilityGrants };
  const capabilityScopes = { ...current.capabilityScopes };
  if (granted.length) capabilityGrants[id] = [...granted];
  else delete capabilityGrants[id];
  if (granted.length && permissions) capabilityScopes[id] = permissions;
  else delete capabilityScopes[id];
  return { ...current, capabilityGrants, capabilityScopes };
};
export const withPinnedGuestSource: typeof API.withPinnedGuestSource = async (current, root, id, source) => {
  const next = { ...current, portableSources: { ...current.portableSources, [root]: { id, source } } };
  if (current.importedApprovals?.[id] !== true) return next;
  const approval = current.syncApprovals?.[id];
  if (approval && await guestPackageDigest(root).catch(() => null) === approval.digest) return next;
  const importedApprovals = { ...current.importedApprovals };
  delete importedApprovals[id];
  return { ...withCapabilityGrants(next, id, [], null), importedApprovals };
};
export const setCapabilityGrants: typeof API.setCapabilityGrants = (id, file, granted, permissions = null, root) =>
  updateExtensionStore(file, async current => {
    const syncApprovals = { ...current.syncApprovals };
    const importedApprovals = { ...current.importedApprovals };
    delete syncApprovals[id];
    delete importedApprovals[id];
    if (granted.length && permissions && root && current.portableSources?.[root]?.id === id) {
      const digest = await guestPackageDigest(root);
      if (digest) syncApprovals[id] = { digest, granted: [...granted].sort(), scope: permissions };
    }
    return { ...withCapabilityGrants(current, id, granted, permissions), syncApprovals, importedApprovals };
  }, 'user');
