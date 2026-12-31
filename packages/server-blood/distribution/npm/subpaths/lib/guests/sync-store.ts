import { posix, win32 } from 'node:path';
import { isDeepStrictEqual } from 'node:util';
import { requestedGuestCapabilities } from '@openchamber/sdk';
import { z } from 'zod';
import { binding } from '../../native.js';
import { inspectGuestPackage, isGuestPanelId } from './catalog.js';
import { recoverGuestCheckouts, repairPendingGuestPins } from './checkout-swap.js';
import { enterpriseBlockedCapabilities } from './enterprise.js';
import { effectiveGrants, guestGrantScope } from './grant-scope.js';
import { installGuestFromGitSource, installGuestFromZipBuffer } from './install.js';
import { readExtensionStore, syncApprovalSchema, updateExtensionStore, withCapabilityGrants, withGuestCheckoutLock,
  withPinnedGuestSource, type ExtensionStore } from './persist.js';
import { stopGuestService } from './service.js';
import { extensionDigest, extensionSourceId, extensionSourceSchema, gitExtensionSource, guestPackageDigest } from './sync-source.js';
import type { GuestPackage } from './contracts.js';
import type * as API from '../../../contracts/lib/guests/sync-store.js';

export const extensionSyncItemSchema = z.object({
  id: z.string().refine(isGuestPanelId), source: extensionSourceSchema, disabled: z.boolean(), approval: syncApprovalSchema.nullable(),
});
type Item = z.infer<typeof extensionSyncItemSchema>;
type Result = Awaited<ReturnType<typeof API.importSyncedExtension>>;
type Store = ExtensionStore;
type Listener = Parameters<typeof API.onSyncedGuestChanged>[1];
const listeners = new Map<string, Listener>();
export const onSyncedGuestChanged: typeof API.onSyncedGuestChanged = (path, listener) => { listeners.set(path, listener); };
export const portableApproval: typeof API.portableApproval = approval => {
  const paths = [...approval?.scope.filesystem ?? [], ...approval?.scope.service?.exec ?? []];
  return paths.some(path => posix.isAbsolute(path) || win32.isAbsolute(path)) ? null : approval;
};
export const validExtensionSyncItem: typeof API.validExtensionSyncItem = (key, { source, approval }) =>
  extensionSourceId(source) === key && portableApproval(approval) === approval &&
  (source.type === 'git' || extensionDigest(Buffer.from(source.archive, 'base64')) === source.digest);
const previous = (store: Store, id: string) => portableApproval(store.syncApprovals && Object.hasOwn(store.syncApprovals, id)
  ? store.syncApprovals[id] ?? null : null);
const rows = binding<(store: Store, pending: boolean, get: typeof previous) =>
  Array<{ root: string; item: Item }> | null>('spaces.syncRows');
const mark = binding<(store: Store, id: string, item: Item | null, change: boolean, approved: boolean) => Store>('spaces.syncMark');
function entries(store: Store, pending = false) {
  const all = rows(store, pending, previous);
  if (!all) throw new Error('The extension Git checkout pin could not be resolved');
  return all;
}
const unresolved = (store: Store) => store.paths.filter(path => store.gitOrigins[path] &&
  (!store.portableSources?.[path] || store.portableSources[path]?.pinPending === true));
export const readPortableExtensions: typeof API.readPortableExtensions = async (file, gitBinary) => {
  let store = await readExtensionStore(file);
  if (unresolved(store).length) {
    await withGuestCheckoutLock(file, async () => {
      await recoverGuestCheckouts(file);
      if (Object.values(store.portableSources ?? {}).some(item => item.pinPending)) await repairPendingGuestPins(file, gitBinary);
      await updateExtensionStore(file, async current => {
        let next = current;
        for (const root of unresolved(current)) {
          const origin = current.gitOrigins[root];
          if (!origin || current.portableSources?.[root]?.pinPending) continue;
          const inspected = await inspectGuestPackage(root, { skipEngineCheck: true });
          if (!inspected.ok) continue;
          const source = await gitExtensionSource(root, origin.url, origin.ref, gitBinary);
          if (source) next = await withPinnedGuestSource(next, root, inspected.guest.id, source);
        }
        return next === current ? null : next;
      });
    });
    store = await readExtensionStore(file);
  }
  const items = entries(store).map(row => row.item);
  if (new Set(items.map(item => extensionSourceId(item.source))).size !== items.length) {
    throw new Error('The same extension source is registered more than once');
  }
  return items;
};
const deferred = (reason: string): Result => ({ result: 'deferred', reason });
const blocked = 'Extension install blocked by enterprise policy';
export const importSyncedExtension: typeof API.importSyncedExtension = async ({
  persistPath: file, openchamberVersion, gitBinary,
}, key, item, matches) => {
  let change: { guestId: string; guestName: string; active: boolean } | undefined;
  async function apply(store: Store, selected: Item, guest: GuestPackage, root: string) {
    const { id, approval } = selected;
    const requested = requestedGuestCapabilities(guest).sort();
    const scope = guestGrantScope(guest);
    const approved = approval !== null && isDeepStrictEqual([...approval.granted].sort(), requested)
      && isDeepStrictEqual(approval.scope, scope) && await guestPackageDigest(root).catch(() => null) === approval.digest;
    const update = approval !== null || previous(store, id) !== null;
    const grants = update ? withCapabilityGrants(store, id, approved ? approval.granted : [], approved ? scope : null) : { ...store };
    const next = mark(grants, id, selected, update, approved);
    const granted = Object.hasOwn(next.capabilityGrants, id) ? next.capabilityGrants[id] ?? [] : [];
    const effective = effectiveGrants(granted, next.capabilityScopes[id], scope);
    change = { guestId: id, guestName: guest.name, active: !selected.disabled && requested.every(name => effective.includes(name)) };
    return next;
  }
  async function install(selected: Item): Promise<Result> {
    const { source, id } = selected;
    const sync = { id, async update(store: Store, guest: GuestPackage, root: string) {
      const current = entries(store).find(row => row.root !== root && extensionSourceId(row.item.source) === key);
      return matches(current?.item ?? null) ? apply(store, selected, guest, root) : null;
    } };
    const result = source.type === 'zip'
      ? await installGuestFromZipBuffer(Buffer.from(source.archive, 'base64'), file, { openchamberVersion, sync })
      : await installGuestFromGitSource(source.url, file, { openchamberVersion, gitBinary, ref: source.ref ?? undefined,
        commit: source.commit, sync });
    if (result.ok) return { result: 'applied' };
    if (result.code === 'changed') return { result: 'changed' };
    return deferred(result.code === 'enterprise-mode' ? blocked : `Extension install failed: ${result.code}`);
  }
  const result = await withGuestCheckoutLock<Result>(file, async () => {
    let outcome: Result = { result: 'changed' };
    let missing = false;
    await updateExtensionStore(file, async store => {
      const current = entries(store, true).find(row => extensionSourceId(row.item.source) === key);
      const visible = current && !store.pendingSyncRemovals?.[current.item.id] ? current.item : null;
      if (!matches(visible)) return null;
      if (!current || (!visible && !item)) {
        missing = true;
        if (!item) outcome = { result: 'applied' };
        return null;
      }
      if (!item) {
        const { id } = current.item;
        change = { guestId: id, guestName: id, active: false };
        outcome = { result: 'applied' };
        return mark({ ...store }, id, null, false, false);
      }
      function reject(reason: string) { outcome = deferred(reason); return null; }
      if (current.item.id !== item.id) return reject('This source is installed with a different extension ID');
      const inspected = await inspectGuestPackage(current.root, { openchamberVersion });
      if (!inspected.ok || inspected.guest.id !== item.id) return reject('The installed extension is unavailable');
      const { source } = item;
      if (enterpriseBlockedCapabilities(inspected.guest, { source: source.type,
        gitUrl: source.type === 'git' ? source.url : undefined }).length) return reject(blocked);
      if (!isDeepStrictEqual(source, current.item.source)) return reject('The local extension is on a different revision than the account');
      outcome = { result: 'applied' };
      return apply(store, item, inspected.guest, current.root);
    });
    return missing && item ? install(item) : outcome;
  });
  if (result.result === 'applied' && change) {
    if (!change.active) await stopGuestService(change.guestId);
    await listeners.get(file)?.(change, change.active);
  }
  return result;
};
