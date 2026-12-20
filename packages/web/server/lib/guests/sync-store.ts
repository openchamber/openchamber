import { isDeepStrictEqual } from 'node:util';
import path from 'node:path';
import { requestedGuestCapabilities } from '@openchamber/sdk';
import { z } from 'zod';

import { inspectGuestPackage, isGuestPanelId } from './catalog.js';
import { recoverGuestCheckouts, repairPendingGuestPins } from './checkout-swap.js';
import type { GuestPackage } from './contracts.js';
import { enterpriseBlockedCapabilities } from './enterprise.js';
import { effectiveGrants, guestGrantScope } from './grant-scope.js';
import { installGuestFromGitSource, installGuestFromZipBuffer } from './install.js';
import {
  readExtensionStore, syncApprovalSchema, updateExtensionStore, withCapabilityGrants, withGuestCheckoutLock, withPinnedGuestSource, type ExtensionStore,
} from './persist.js';
import { stopGuestService } from './service.js';
import { extensionDigest, extensionSourceId, extensionSourceSchema, gitExtensionSource, guestPackageDigest } from './sync-source.js';

export const extensionSyncItemSchema = z.object({
  id: z.string().refine(isGuestPanelId),
  source: extensionSourceSchema,
  disabled: z.boolean(),
  approval: syncApprovalSchema.nullable(),
});
type ExtensionSyncItem = z.infer<typeof extensionSyncItemSchema>;
type Snapshot = { root: string; item: ExtensionSyncItem };
type ImportResult = { result: 'applied' } | { result: 'changed' } | { result: 'deferred'; reason: string };
type ImportOptions = { persistPath: string; openchamberVersion?: string | undefined; gitBinary?: string | undefined };

export const portableApproval = (approval: ExtensionSyncItem['approval']) => {
  const paths = [...approval?.scope.filesystem ?? [], ...approval?.scope.service?.exec ?? []];
  return paths.some((entry) => path.posix.isAbsolute(entry) || path.win32.isAbsolute(entry)) ? null : approval;
};

const entries = (store: ExtensionStore, includePending = false): Snapshot[] => store.paths.flatMap((root) => {
  const saved = store.portableSources?.[root];
  if (!saved || store.sources[root] !== saved.source.type || (!includePending && store.pendingSyncRemovals?.[saved.id] === true)) return [];
  if (saved.pinPending) throw new Error('The extension Git checkout pin could not be resolved');
  const approval = store.syncApprovals && Object.hasOwn(store.syncApprovals, saved.id) ? store.syncApprovals[saved.id] ?? null : null;
  return [{ root, item: { ...saved, disabled: store.disabledGuests[saved.id] === true, approval: portableApproval(approval) } }];
});

const unpinnedGitPaths = (store: ExtensionStore) => store.paths.filter((root) => (
  store.gitOrigins[root] && (!store.portableSources?.[root] || store.portableSources[root]?.pinPending === true)
));

export const readPortableExtensions = async (persistPath: string, gitBinary?: string) => {
  let store = await readExtensionStore(persistPath);
  if (unpinnedGitPaths(store).length > 0) {
    await withGuestCheckoutLock(persistPath, async () => {
      await recoverGuestCheckouts(persistPath);
      if (Object.values(store.portableSources ?? {}).some((entry) => entry.pinPending)) await repairPendingGuestPins(persistPath, gitBinary);
      await updateExtensionStore(persistPath, async (current) => {
        let next = current;
        for (const root of unpinnedGitPaths(current)) {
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
    store = await readExtensionStore(persistPath);
  }
  const items = entries(store).map(({ item }) => item);
  if (new Set(items.map(({ source }) => extensionSourceId(source))).size !== items.length) {
    throw new Error('The same extension source is registered more than once');
  }
  return items;
};

type SyncLifecycle = (guest: { guestId: string; guestName: string }, active: boolean) => Promise<void>;
const lifecycleListeners = new Map<string, SyncLifecycle>();

export const onSyncedGuestChanged = (persistPath: string, listener: SyncLifecycle) => {
  lifecycleListeners.set(persistPath, listener);
};

const deferred = (reason: string): ImportResult => ({ result: 'deferred', reason });
const applied = (): ImportResult => ({ result: 'applied' });

const syncState = async (store: ExtensionStore, item: ExtensionSyncItem, guest: GuestPackage, root: string) => {
  const { id, approval } = item;
  const scope = guestGrantScope(guest);
  const requested = requestedGuestCapabilities(guest).sort();
  const approved = approval && isDeepStrictEqual([...approval.granted].sort(), requested)
    && isDeepStrictEqual(scope, approval.scope) && await guestPackageDigest(root).catch(() => null) === approval.digest;
  const previous = store.syncApprovals && Object.hasOwn(store.syncApprovals, id) ? store.syncApprovals[id] ?? null : null;
  const changesApproval = approval !== null || portableApproval(previous) !== null;
  const next = changesApproval ? withCapabilityGrants(store, id, approved ? approval.granted : [], approved ? scope : null) : { ...store };
  if (changesApproval) {
    next.syncApprovals = { ...store.syncApprovals };
    next.importedApprovals = { ...store.importedApprovals };
    if (approval) next.syncApprovals[id] = approval;
    else delete next.syncApprovals[id];
    if (approved) next.importedApprovals[id] = true;
    else delete next.importedApprovals[id];
  }
  next.disabledGuests = { ...store.disabledGuests };
  if (item.disabled) next.disabledGuests[id] = true;
  else delete next.disabledGuests[id];
  next.pendingSyncRemovals = { ...store.pendingSyncRemovals };
  delete next.pendingSyncRemovals[id];
  const granted = Object.hasOwn(next.capabilityGrants, id) ? next.capabilityGrants[id] ?? [] : [];
  const effective = effectiveGrants(granted, next.capabilityScopes[id], scope);
  return { store: next, active: !item.disabled && requested.every((capability) => effective.includes(capability)) };
};

export const importSyncedExtension = async (
  { persistPath, openchamberVersion, gitBinary }: ImportOptions,
  key: string, item: ExtensionSyncItem | null, matchesRevision: (current: ExtensionSyncItem | null) => boolean,
): Promise<ImportResult> => {
  let change: { guestId: string; guestName: string; active: boolean } | undefined;
  const result = await withGuestCheckoutLock<ImportResult>(persistPath, async () => {
    let outcome: ImportResult = { result: 'changed' };
    let install = false;
    await updateExtensionStore(persistPath, async (store) => {
      const current = entries(store, true).find((entry) => extensionSourceId(entry.item.source) === key);
      const visible = current && store.pendingSyncRemovals?.[current.item.id] !== true ? current.item : null;
      if (!matchesRevision(visible)) return null;
      if (!current || (!visible && !item)) {
        install = item !== null;
        if (!item) outcome = applied();
        return null;
      }
      if (!item) {
        const id = current.item.id;
        change = { guestId: id, guestName: id, active: false };
        outcome = applied();
        return {
          ...store, disabledGuests: { ...store.disabledGuests, [id]: true },
          pendingSyncRemovals: { ...store.pendingSyncRemovals, [id]: true },
        };
      }
      if (current.item.id !== item.id) {
        outcome = deferred('This source is installed with a different extension ID');
        return null;
      }
      const inspected = await inspectGuestPackage(current.root, { openchamberVersion });
      if (!inspected.ok || inspected.guest.id !== item.id) {
        outcome = deferred('The installed extension is unavailable');
        return null;
      }
      if (enterpriseBlockedCapabilities(inspected.guest, {
        source: item.source.type, gitUrl: item.source.type === 'git' ? item.source.url : undefined,
      }).length > 0) {
        outcome = deferred('Extension install blocked by enterprise policy');
        return null;
      }
      if (!isDeepStrictEqual(current.item.source, item.source)) {
        outcome = deferred('The local extension is on a different revision than the account');
        return null;
      }
      const next = await syncState(store, item, inspected.guest, current.root);
      change = { guestId: item.id, guestName: inspected.guest.name, active: next.active };
      outcome = applied();
      return next.store;
    });
    if (!install || !item) return outcome;

    const sync = {
      id: item.id,
      async update(store: ExtensionStore, guest: GuestPackage, root: string) {
        const previous = entries(store).find((entry) => entry.root !== root && extensionSourceId(entry.item.source) === key);
        if (!matchesRevision(previous?.item ?? null)) return null;
        const next = await syncState(store, item, guest, root);
        change = { guestId: item.id, guestName: guest.name, active: next.active };
        return next.store;
      },
    };
    const { source } = item;
    const installed = source.type === 'zip'
      ? await installGuestFromZipBuffer(Buffer.from(source.archive, 'base64'), persistPath, { openchamberVersion, sync })
      : await installGuestFromGitSource(source.url, persistPath, { openchamberVersion, gitBinary, ref: source.ref ?? undefined, commit: source.commit, sync });
    if (installed.ok) return applied();
    if (installed.code === 'changed') return { result: 'changed' };
    if (installed.code === 'enterprise-mode') return deferred('Extension install blocked by enterprise policy');
    return deferred(`Extension install failed: ${installed.code}`);
  });
  if (result.result === 'applied' && change) {
    if (!change.active) await stopGuestService(change.guestId);
    await lifecycleListeners.get(persistPath)?.(change, change.active);
  }
  return result;
};

export const validExtensionSyncItem = (key: string, item: ExtensionSyncItem) => (
  extensionSourceId(item.source) === key && portableApproval(item.approval) === item.approval
  && (item.source.type === 'git' || extensionDigest(Buffer.from(item.source.archive, 'base64')) === item.source.digest)
);
