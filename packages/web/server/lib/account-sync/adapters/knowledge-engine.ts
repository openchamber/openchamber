import { fromBase64Url } from '@openchamber/account-core';
import { z } from 'zod';

import type { Listing, SyncAdapter } from '../contracts.js';
import { createSyncEngine, type RoundMode, type SyncEngine, type SyncEngineOptions } from '../engine.js';
import { decodeStoredItem, hashItem } from '../item-codec.js';
import { createObjectCodec } from '../object-codec.js';
import { createSyncStateStore } from '../state-store.js';
import type { SyncStatusSnapshot } from '../status.js';
import { createPlanConflictRevisions, planEditRevision } from './plan-conflict-revisions.js';

const knowledge = new Set(['memory', 'notes', 'todos', 'plans', 'tasks']);
const heldOrphan = 'The project scope could not be read';
const heldPrefix = 'held-v1:';
const heldScan = z.object({
  localHash: z.string().nullable(), localT: z.number(), fingerprint: z.string().nullable(), revision: z.string().nullable(),
});
type HeldBase = { oid: string; hash: string; hashKey: string; fingerprint: string; scope: string };
type Scan = { listing: Listing; keys: Set<string>; complete: Set<string> };

export const createKnowledgeSyncEngine = (options: SyncEngineOptions): SyncEngine => {
  const { adapters, keys, transport } = options;
  const codec = createObjectCodec(keys, options.compression);
  const store = createSyncStateStore(options.dataDir, keys.keyspace);
  const conflictRevisions = createPlanConflictRevisions(store.root);
  const listings = new Map<string, Listing>();
  const heldBases = new Map<string, HeldBase>();
  const resolving = new Map<string, { before: string; edit: number | null; hashKey: string }>();
  const stagedPlans = new Map<string, Uint8Array>();
  let firstScan: Scan | null = null;
  let activeScan: Scan | null = null;
  let planHashKey: string | null = null;
  const scan = async (adapter: SyncAdapter): Promise<Scan> => {
    const listing = await adapter.list();
    listings.set(adapter.namespace, listing);
    return {
      listing,
      keys: new Set(listing.items.map(({ key }) => key)),
      complete: new Set(listing.scopes.filter(({ complete }) => complete).map(({ id }) => id)),
    };
  };
  const held = (key: string, scope: string, scanned: Scan) => !scanned.keys.has(key) && !scanned.complete.has(scope);
  const withLocalSkips = (snapshot: SyncStatusSnapshot): SyncStatusSnapshot => {
    const namespaces = { ...snapshot.namespaces };
    for (const [name, listing] of listings) {
      const namespace = namespaces[name];
      if (!listing.skipped?.length || !namespace || !options.kindEnabled(name) || !options.policy().accountSync) continue;
      const local = new Set(listing.skipped.map(({ key }) => key));
      namespaces[name] = { ...namespace, skipped: [...namespace.skipped.filter(({ key }) => !local.has(key)), ...listing.skipped] };
    }
    return { ...snapshot, namespaces };
  };
  const engine = createSyncEngine({
    ...options,
    onStatus: options.onStatus ? (snapshot) => options.onStatus?.(withLocalSkips(snapshot)) : undefined,
    adapters: adapters.map((adapter) => knowledge.has(adapter.namespace) ? {
      ...adapter,
      async list() {
        const scanned = firstScan ?? await scan(adapter);
        firstScan = null;
        activeScan = scanned;
        const placeholders = [...heldBases].flatMap(([key, base]) => held(key, base.scope, scanned)
          ? [{ key, scope: base.scope, fingerprint: base.fingerprint }] : []);
        return { ...scanned.listing, items: [...scanned.listing.items, ...placeholders] };
      },
      async read(key) {
        const base = heldBases.get(key);
        if (base && activeScan && held(key, base.scope, activeScan)) {
          const bytes = await store.readBase(adapter.namespace, base.oid, base.hash);
          const item = bytes && decodeStoredItem(bytes);
          if (!item || hashItem(base.hashKey, item) !== base.hash) throw new Error('The saved base of a held item is unavailable');
          return { item, revision: `held:${base.hash}` };
        }
        return adapter.read(key);
      },
      async apply(ops) {
        if (!activeScan) return adapter.apply(ops);
        const scanned = activeScan;
        const available = ops.filter((op) => !held(op.key, op.scope, scanned));
        const applied = await adapter.apply(available);
        for (const op of ops) {
          if (held(op.key, op.scope, scanned)) applied.push({ key: op.key, result: 'deferred', reason: heldOrphan });
        }
        return applied;
      },
      merge(input) {
        const merged = adapter.merge?.(input) ?? { type: 'take-remote' as const };
        if (adapter.namespace === 'plans' && merged.type === 'conflict' && planHashKey && input.local.item) {
          conflictRevisions.write(input.key, { hash: hashItem(planHashKey, input.local.item), edit: planEditRevision(input.local.item) });
        }
        return merged;
      },
    } : adapter),
    transport: {
      ...transport,
      async uploadBlob(namespace, bytes, sha256) {
        const result = await transport.uploadBlob(namespace, bytes, sha256);
        if (namespace === 'plans' && resolving.size) stagedPlans.set(result.blobId, bytes);
        return result;
      },
      async commit(namespace, request) {
        const adapter = adapters.find((entry) => entry.namespace === namespace);
        const resolved: string[] = [];
        if (adapter && activeScan) {
          const scanned = activeScan;
          const unavailable = new Set([...heldBases].filter(([key, base]) => held(key, base.scope, scanned)).map(([, base]) => base.oid));
          for (const entry of request.items) {
            if (unavailable.has(entry.oid)) throw new Error('Upload held until personal storage can be read');
            const resolution = namespace === 'plans' ? resolving.get(entry.oid) : null;
            if (!entry.deleted && !resolution) continue;
            const envelope = entry.body ? fromBase64Url(entry.body) : stagedPlans.get(entry.blobId ?? '');
            if (!envelope) throw new Error('The saved plan resolution could not be verified');
            const { header, item } = await codec.open(namespace, entry.oid, envelope);
            if (entry.deleted && (resolution || !activeScan.complete.has(adapter.scopeOf(header.k)))) {
              throw new Error('Deletion held until personal storage can be read');
            }
            if (resolution && item) {
              if (hashItem(resolution.hashKey, item) === resolution.before || planEditRevision(item) === resolution.edit) {
                throw new Error('The saved plan resolution changed before upload');
              }
              resolved.push(header.k);
            }
          }
        }
        const receipt = await transport.commit(namespace, request);
        for (const key of resolved) conflictRevisions.remove(key);
        return receipt;
      },
    },
  });
  let queue = Promise.resolve();
  const serialized = <T>(run: () => Promise<T>) => {
    const result = queue.then(run);
    queue = result.then(() => undefined, () => undefined);
    return result;
  };
  const prepare = async (adapter: SyncAdapter) => {
    const { namespace } = adapter;
    if (!knowledge.has(namespace) || !options.kindEnabled(namespace) || !options.policy().accountSync || !adapter.available().ok) return;
    const state = await store.readNamespace(namespace);
    if (!state || state.retired) return;
    const localEngine = await store.readEngine();
    if (!localEngine || localEngine.incarnation !== keys.incarnation) return;
    if (namespace === 'plans') planHashKey = localEngine.hashKey;
    const scanned = await scan(adapter);
    firstScan = scanned;
    let updated = false;
    for (const [key, record] of Object.entries(state.items)) {
      const lastReal = record.fingerprint?.startsWith(heldPrefix)
        ? heldScan.parse(JSON.parse(record.fingerprint.slice(heldPrefix.length))) : null;
      if (held(key, record.scope, scanned)) {
        const observed = lastReal ?? heldScan.parse(record);
        const fingerprint = `${heldPrefix}${JSON.stringify(observed)}`;
        if (record.baseHash) {
          heldBases.set(key, { oid: record.oid, hash: record.baseHash, hashKey: localEngine.hashKey, fingerprint, scope: record.scope });
        } else if (record.fingerprint !== fingerprint) {
          record.fingerprint = fingerprint;
          updated = true;
        }
        if (record.status === 'dirty' || record.status === 'orphaned') {
          record.reason = record.status === 'orphaned' ? heldOrphan : null;
          record.status = 'synced';
          updated = true;
        }
        continue;
      }
      if (lastReal) {
        Object.assign(record, lastReal);
        updated = true;
      }
      if (record.status === 'synced' && record.reason === heldOrphan) {
        record.status = 'orphaned';
        record.reason = null;
        updated = true;
      }
      const before = namespace === 'plans' ? record.conflictLocalHash : null;
      if (!before) continue;
      const local = await adapter.read(key).catch(() => null);
      if (!local) continue;
      const edit = planEditRevision(local.item);
      const unchanged = hashItem(localEngine.hashKey, local.item) === before;
      const captured = conflictRevisions.read(key);
      if (captured?.hash !== before) {
        if (unchanged) conflictRevisions.write(key, { hash: before, edit });
        continue;
      }
      resolving.set(record.oid, { before, edit: captured.edit, hashKey: localEngine.hashKey });
      if (record.status === 'dirty' && (unchanged || edit === captured.edit)) record.status = 'conflict';
      else if (record.status === 'conflict' && !unchanged && edit !== captured.edit) record.status = 'dirty';
      else continue;
      updated = true;
    }
    if (updated) await store.writeNamespace(namespace, state);
  };
  const round = (namespace?: string, mode: RoundMode = 'full') => serialized(async () => {
    for (const adapter of adapters) {
      if (namespace && adapter.namespace !== namespace) continue;
      try {
        await prepare(adapter).catch(() => undefined);
        await engine.syncNamespace(adapter.namespace, mode);
      } finally {
        firstScan = activeScan = null;
        heldBases.clear();
        resolving.clear();
        stagedPlans.clear();
        planHashKey = null;
      }
    }
  });
  return {
    ...engine,
    status: () => withLocalSkips(engine.status()),
    syncNamespace: (namespace, mode) => round(namespace, mode),
    syncAll: (mode) => round(undefined, mode),
    readConflict: (namespace, key) => serialized(() => engine.readConflict(namespace, key)),
    chooseFirstSync: (choice) => serialized(() => engine.chooseFirstSync(choice)),
    confirmDeletes: (namespace, token) => serialized(() => engine.confirmDeletes(namespace, token)),
  };
};
