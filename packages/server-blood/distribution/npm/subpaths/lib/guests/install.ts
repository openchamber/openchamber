import { randomUUID } from 'node:crypto';
import { lstat, mkdir, readFile, realpath, rename, rm, stat } from 'node:fs/promises';
import { isAbsolute, join, resolve } from 'node:path';
import { z } from 'zod';
import { binding } from '../../native.js';
import { archiveLimit, downloadZip } from '../../guest-download.js';
import { inspectGuestPackage, listInstalledGuests, resolveGuestPackageRoot, toPublicGuest } from './catalog.js';
import { isReservedBuiltInId } from './builtins.js';
import { hasPendingSwap, isGuestSwapArtifactPath, isRestoredGuestCheckout } from './checkout-swap.js';
import { isMissingOwner } from './installation-owners.js';
import { cloneGitRepository, isHttpsZipUrl, parseGitInstallUrl } from './clone.js';
import { enterpriseBlockedCapabilities } from './enterprise.js';
import { extractZipBuffer, unwrapGuestRoot } from './extract-zip.js';
import { forgetGuestPluginOptions, guestPluginOptionsPersistPathFromExtensions } from './opencode-plugin-options.js';
import { guestCopiesDir, isCopiedGuestRoot, readExtensionStore, setGuestFolders, updateExtensionStore,
  withGuestCheckoutLock, withGuestFolders, type ExtensionStore, type GitOrigin } from './persist.js';
import { forgetServiceFailure, stopGuestService } from './service.js';
import { removeGuestData, removeGuestStorage } from './storage.js';
import { extensionDigest, gitExtensionSource, type ExtensionSource } from './sync-source.js';
import type { GuestPackage } from './contracts.js';
import type * as API from '../../../contracts/lib/guests/install.js';

export { downloadZip };
type Options = NonNullable<Parameters<typeof API.installGuestFromGitSource>[2]>;
type Result = Awaited<ReturnType<typeof API.installGuest>>;
type Source = 'git' | 'zip' | 'path';
type Store = ExtensionStore;
type StorageId = NonNullable<Store['storageIds']>[string];
const register = binding<(store: Store, id: string, root: string, source: Source, origin: GitOrigin | undefined,
  storageId: StorageId, portable: ExtensionSource | null) => Store>('spaces.registerGuest');
const unregister = binding<(store: Store, id: string, preserve: boolean) => Store>('spaces.unregisterGuest');
const fail = (code: string, id?: string) => ({ ok: false, code, ...(id && { id }) } as const);
const remove = (root: string) => rm(root, { force: true, recursive: true });
const text = z.string().trim().min(1);
const request = z.object({ path: text.optional(), url: text.optional(), gitIdentityId: text.max(128).optional(),
  replace: z.boolean().optional() }).refine(value => Boolean(value.path) !== Boolean(value.url));
export const parseInstallRequest: typeof API.parseInstallRequest = body => request.safeParse(body).data ?? null;

async function detach(id: string, persistPath: string, preserve: boolean) {
  const list = await listInstalledGuests({ persistPath, underCheckoutLock: true });
  const guest = list.find(entry => entry.id === id);
  if (guest?.source === 'bundled') return fail('bundled');
  let removed: string | null | undefined;
  await updateExtensionStore(persistPath, async store => {
    const paths: string[] = [];
    const sources: Store['sources'] = {};
    const gitOrigins: Store['gitOrigins'] = {};
    for (const entry of store.paths) {
      if (store.installedIds?.[entry] === id) {
        const root = await resolveGuestPackageRoot(entry);
        const owned = root ? guest?.packageRoot === root || (!guest && await isRestoredGuestCheckout(persistPath, id, root))
          : await isMissingOwner(entry) && !await hasPendingSwap(persistPath, id, entry);
        if (owned) { removed = root; continue; }
      }
      paths.push(entry);
      if (store.sources[entry]) sources[entry] = store.sources[entry];
      if (store.gitOrigins[entry]) gitOrigins[entry] = store.gitOrigins[entry];
    }
    return removed === undefined ? null : unregister({ ...store, paths, sources, gitOrigins }, id, preserve);
  }, 'user');
  return removed === undefined ? fail('not-found') : { ok: true, root: removed } as const;
}
async function uninstall(id: string, file: string, locked: boolean,
  { preserveStorageId = false, pluginSecretVault }: NonNullable<Parameters<typeof API.uninstallGuest>[2]>) {
  const run = () => detach(id, file, preserveStorageId);
  const result = await (locked ? run() : withGuestCheckoutLock(file, run));
  if (!result.ok) return result;
  await stopGuestService(id);
  forgetServiceFailure(id);
  if (!preserveStorageId) {
    await removeGuestStorage(file, id);
    await removeGuestData(file, id);
    await forgetGuestPluginOptions(id, guestPluginOptionsPersistPathFromExtensions(file), pluginSecretVault);
  }
  if (result.root && isCopiedGuestRoot(result.root, file)) await remove(result.root);
  return { ok: true } as const;
}
export const uninstallGuest: typeof API.uninstallGuest = (id, file, options = {}) => uninstall(id, file, false, options);
async function persist(guest: GuestPackage, root: string, source: Source, persistPath: string,
  { replace, folders, sync }: Options, origin?: GitOrigin, portable: ExtensionSource | null = null): Promise<Result> {
  const { id } = guest;
  if (isReservedBuiltInId(id)) return fail('reserved-id');
  const existing = await listInstalledGuests({ persistPath, underCheckoutLock: true });
  const saved = await readExtensionStore(persistPath);
  const roots = await Promise.all(saved.paths.map(path => resolveGuestPackageRoot(path)));
  const path = saved.paths[roots.indexOf(root)];
  if (path) {
    if (saved.installedIds?.[path] !== id) return fail('id-taken', id);
    if (!replace) return fail('already-installed', id);
    if (folders) await setGuestFolders(id, persistPath, folders);
    return { ok: true, replaced: true, guest: toPublicGuest({ ...guest, path: root, source,
      enabled: !saved.disabledGuests?.[id], notifyEnabled: saved.notifyEnabledGuests?.[id] === true,
      storageId: saved.storageIds?.[id], capabilityGrants: saved.capabilityGrants?.[id] ?? [],
      folders: folders ? [...folders] : saved.guestFolders?.[id] }) };
  }
  const replaced = existing.some(item => item.id === id) || Object.values(saved.installedIds ?? {}).includes(id);
  if (replaced) {
    if (!replace) return fail('id-taken', id);
    const result = await uninstall(id, persistPath, true, { preserveStorageId: true });
    if (!result.ok) return result.code === 'not-found' ? fail('id-taken', id) : result;
  }
  let storageId: StorageId;
  let selected: string[] | undefined;
  let published = false;
  await updateExtensionStore(persistPath, async store => {
    storageId = store.storageIds?.[id] ?? randomUUID();
    const guestFolders = folders ? withGuestFolders(store.guestFolders, id, folders) : store.guestFolders;
    selected = guestFolders?.[id];
    const next = register({ ...store, guestFolders }, id, root, source, origin, storageId, portable);
    const commit = sync ? await sync.update(next, guest, root) : next;
    published = commit !== null;
    return commit;
  }, sync ? undefined : 'user');
  if (!published) return fail('changed');
  return { ok: true, replaced, guest: toPublicGuest({ ...guest, path: root, source, enabled: true,
    storageId, capabilityGrants: [], folders: selected }) };
}
async function copied(file: string, options: Options, input: Buffer | GitOrigin): Promise<Result> {
  const { sync, replace, openchamberVersion, gitBinary } = options;
  const origin = Buffer.isBuffer(input) ? undefined : input;
  const source = origin ? 'git' : 'zip';
  const copies = guestCopiesDir(file);
  await mkdir(copies, { recursive: true });
  const stage = join(copies, `.tmp-${process.pid}-${randomUUID()}`);
  try {
    const prepared = Buffer.isBuffer(input) ? await extractZipBuffer(input, stage)
      : await cloneGitRepository(input.url, stage, { gitBinary, ref: options.ref, commit: options.commit,
        gitIdentityId: options.gitIdentityId, gitAccounts: options.gitAccounts });
    if (!prepared.ok) return prepared;
    const root = await unwrapGuestRoot(stage);
    const inspected = await inspectGuestPackage(root, { openchamberVersion });
    if (!inspected.ok) return inspected;
    const { guest } = inspected;
    const { id } = guest;
    if (isReservedBuiltInId(id)) return fail('reserved-id');
    if (sync && sync.id !== id) return fail('id-mismatch');
    const capabilities = enterpriseBlockedCapabilities(guest, { source, gitUrl: origin?.url });
    if (capabilities.length) return { ...fail('enterprise-mode'), capabilities };
    const portable: ExtensionSource | null = Buffer.isBuffer(input)
      ? { type: 'zip', digest: extensionDigest(input), archive: input.toString('base64') }
      : await gitExtensionSource(root, input.url, options.ref, gitBinary);
    async function publish(): Promise<Result> {
      const dest = join(copies, id);
      const store = await readExtensionStore(file);
      const actual = await realpath(dest).catch(async () => join(await realpath(copies).catch(() => copies), id));
      const exists = store.paths.some(entry => [dest, actual].includes(resolve(entry)));
      if (exists) {
        if (!replace) return fail('already-installed', id);
        const result = await uninstall(id, file, true, { preserveStorageId: true });
        if (!result.ok) return result;
      }
      if (sync) {
        if (await lstat(dest).catch((error: NodeJS.ErrnoException) => {
          if (error.code === 'ENOENT') return null;
          throw error;
        })) return fail('checkout-exists');
      } else await remove(dest);
      await rename(root, dest);
      let keep = false;
      try {
        const result = await persist(guest, await realpath(dest), source, file, options, origin, portable);
        keep = result.ok;
        return result.ok && exists ? { ...result, replaced: true } : result;
      } finally { if (!keep) await remove(dest); }
    }
    return await (sync ? publish() : withGuestCheckoutLock(file, publish));
  } catch { return fail(origin ? 'clone-failed' : 'extract-failed'); }
  finally { await remove(stage); }
}
export const installGuestFromZipBuffer: typeof API.installGuestFromZipBuffer = (buffer, file, options = {}) => copied(file, options, buffer);
export const installGuestFromGitSource: typeof API.installGuestFromGitSource = (url, file, options = {}) => copied(file, options, {
  url, ...(options.ref && { ref: options.ref }), ...(options.gitIdentityId && { gitIdentityId: options.gitIdentityId }),
});
export const installGuestFromPath: typeof API.installGuestFromPath = async (path, file, { openchamberVersion, replace, folders } = {}) => {
  if (!isAbsolute(path)) return fail('invalid-path');
  const info = await stat(path).catch(() => null);
  if (!info) return fail('not-found');
  const options = { openchamberVersion, replace, folders };
  if (info.isFile() && path.toLowerCase().endsWith('.zip')) {
    const data = info.size > archiveLimit ? null : await readFile(path).catch(() => null);
    return data ? copied(file, options, data) : fail('not-found');
  }
  const root = await resolveGuestPackageRoot(path);
  if (!root || await isGuestSwapArtifactPath(file, root)) return fail('not-found');
  const inspected = await inspectGuestPackage(root, { openchamberVersion });
  if (!inspected.ok) return inspected;
  const capabilities = enterpriseBlockedCapabilities(inspected.guest, { source: 'path' });
  if (capabilities.length) return { ...fail('enterprise-mode'), capabilities };
  return withGuestCheckoutLock(file, () => persist(inspected.guest, root, 'path', file, options));
};
export const installGuestFromUrl: typeof API.installGuestFromUrl = async (url, file,
  { openchamberVersion, replace, folders, gitBinary, gitIdentityId, gitAccounts } = {}) => {
  const options = { openchamberVersion, replace, folders };
  if (isHttpsZipUrl(url)) {
    const data = await downloadZip(url).catch(() => null);
    return data ? copied(file, options, data) : fail('extract-failed');
  }
  const source = parseGitInstallUrl(url);
  return source ? installGuestFromGitSource(source.url, file, { ...options, ref: source.ref, gitBinary, gitIdentityId, gitAccounts })
    : fail('invalid-url');
};
export const installGuest: typeof API.installGuest = async ({ path, url, gitIdentityId, replace }, file,
  { openchamberVersion, folders, gitBinary, gitAccounts } = {}) => {
  const options = { openchamberVersion, folders, replace: Boolean(replace) };
  if (url) return installGuestFromUrl(url, file, { ...options, gitBinary, gitAccounts, gitIdentityId });
  if (path === undefined) throw Object.assign(new TypeError('The "path" argument must be of type string. Received undefined'),
    { code: 'ERR_INVALID_ARG_TYPE' });
  return installGuestFromPath(path, file, options);
};
