import path from 'node:path';

import { AccountCoreError, acceptObject, isReservedKey, type Compression } from '@openchamber/account-core';

import type { ApplyOp, FirstSyncChoice, ItemBody, KeyAccess, Listing, SyncAdapter, SyncPolicy, SyncTransport } from './contracts.js';
import { SyncTransportError } from './contracts.js';
import { decodeStoredItem, encodeStoredItem, hashItem } from './item-codec.js';
import { createObjectCodec, KeyRefreshError, UnknownGenerationError } from './object-codec.js';
import { batchCommits, deleteSetToken, newCommitId, prepareOutgoing, tripsDeleteGuard, type Outgoing } from './push.js';
import { reconcileItem, type Decision, type LocalView } from './reconcile.js';
import { isRetirement, pullRemote, type RemoteObject } from './remote.js';
import { writeRetired } from './retire.js';
import { createSyncStateStore, emptyNamespaceState, type EngineState, type ItemState, type NamespaceState } from './state-store.js';
import { createStatusBoard, type NamespaceStatus, type SyncStatusSnapshot } from './status.js';

export type Checkpoint = 'scanned' | 'pulled' | 'apply-journaled' | 'applied' | 'pull-saved' | 'commit-journaled' | 'committed' | 'push-saved';

export const SECRET_NAMESPACES = new Set(['secrets', 'ssh-keys']);
const MAX_CONFLICT_RETRIES = 5;
const MAX_APPLY_PASSES = 3;
const FULL_READ_EVERY = 10;
const HELD_REASON = 'The store holding this item could not be read';

export type SyncEngineOptions = {
  dataDir: string;
  keys: KeyAccess;
  transport: SyncTransport;
  compression: Compression;
  adapters: SyncAdapter[];
  policy: () => SyncPolicy;
  kindEnabled: (namespace: string) => boolean;
  now?: () => number;
  sleep?: (ms: number) => Promise<void>;
  checkpoint?: ((point: Checkpoint, namespace: string) => Promise<void> | void) | undefined;
  onStatus?: ((status: SyncStatusSnapshot) => void) | undefined;
};

type RoundOutcome = 'done' | 'retry';
export type RoundMode = 'full' | 'pull-only';

type ApplyPlan = { remote: RemoteObject; item: ItemBody | null; then: 'synced' | 'dirty' };

const pendingDelete = (state: NamespaceState, key: string) => {
  const item = state.items[key];
  return !!item && item.localHash === null && !!item.remote && !item.remote.deleted;
};

const blankItem = (oid: string, scope: string): ItemState => ({
  oid, scope, remote: null, pendingRemote: null, baseHash: null, localHash: null, fingerprint: null, revision: null,
  status: 'synced', reason: null, conflictLocalHash: null, localT: 0,
});

export type SyncEngine = ReturnType<typeof createSyncEngine>;

export const createSyncEngine = (options: SyncEngineOptions) => {
  const defaultsRetried = new Set<string>();
  const restoredReplicas = new Set<string>();
  const now = options.now ?? Date.now;
  const sleep = options.sleep ?? ((ms: number) => new Promise<void>((resolve) => { setTimeout(resolve, ms); }));
  const checkpoint = async (point: Checkpoint, namespace: string) => { await options.checkpoint?.(point, namespace); };
  const store = createSyncStateStore(options.dataDir, options.keys.keyspace);
  const codec = createObjectCodec(options.keys, options.compression);
  const adapters = new Map(options.adapters.map((adapter) => [adapter.namespace, adapter]));
  const board = createStatusBoard(options.adapters.map((adapter) => adapter.namespace), now, options.onStatus);
  let queue: Promise<void> = Promise.resolve();
  let rounds = 0;
  const localSkips = new Map<string, NonNullable<Listing['skipped']>>();

  const loadEngine = async (): Promise<EngineState> => {
    const existing = await store.readEngine();
    if (existing) {
      if (existing.incarnation !== options.keys.incarnation) throw new IncarnationChangedError();
      return existing;
    }
    const created: EngineState = { deviceId: options.keys.deviceId, incarnation: options.keys.incarnation, hashKey: store.newHashKey(), firstSync: {}, paused: false };
    await store.writeEngine(created);
    return created;
  };

  const gateOf = (adapter: SyncAdapter): NamespaceStatus['state'] | null => {
    const policy = options.policy();
    if (!policy.accountSync || (SECRET_NAMESPACES.has(adapter.namespace) && !policy.accountSyncSecrets)) return 'blocked-by-policy';
    if (!options.kindEnabled(adapter.namespace)) return 'disabled';
    const availability = adapter.available();
    if (!availability.ok) return availability.reason === 'policy' ? 'blocked-by-policy' : 'disabled';
    return null;
  };

  const touchedBases = new Map<string, Set<string>>();
  const writeItemBase = async (adapter: SyncAdapter, key: string, hashKey: string, state: ItemState, item: ItemBody | null) => {
    const touched = touchedBases.get(adapter.namespace) ?? new Set<string>();
    touchedBases.set(adapter.namespace, touched);
    touched.add(state.oid);
    if (item && adapter.keepBase === 'body' && !adapter.replicas?.matches(key)) {
      await store.writeBase(adapter.namespace, state.oid, hashItem(hashKey, item), encodeStoredItem(item));
    }
  };
  const saveNamespace = async (adapter: SyncAdapter, state: NamespaceState) => {
    await store.writeNamespace(adapter.namespace, state);
    const touched = touchedBases.get(adapter.namespace);
    touchedBases.delete(adapter.namespace);
    if (!touched || touched.size === 0) return;
    const keep = new Map(Object.entries(state.items).map(([key, item]) => [
      item.oid, adapter.keepBase === 'body' && !adapter.replicas?.matches(key) ? item.baseHash : null,
    ]));
    await store.pruneBases(adapter.namespace, touched, keep);
  };

  const round = async (adapter: SyncAdapter, mode: RoundMode): Promise<RoundOutcome> => {
    const namespace = adapter.namespace;
    const gate = gateOf(adapter);
    if (gate) {
      board.set(namespace, { state: gate });
      return 'done';
    }
    const engine = await loadEngine();
    const stored = await store.readNamespace(namespace);
    const state: NamespaceState = stored ?? emptyNamespaceState();
    if (state.retired) {
      const revived = await pullRemote(options.transport, codec, namespace, state, () => options.keys.currentGeneration());
      if (revived.retired === false) {
        await saveNamespace(adapter, emptyNamespaceState());
        return 'retry';
      }
      state.cursor = revived.cursor;
      await saveNamespace(adapter, state);
      board.set(namespace, { state: 'retired' });
      return 'done';
    }
    const journal = await store.readJournal(namespace);
    const fullRead = journal !== null || rounds % FULL_READ_EVERY === 0;
    board.set(namespace, { state: 'syncing' });

    if (state.pausedDeletes === undefined) {
      const unsent = Object.keys(state.items).filter((key) => pendingDelete(state, key) && (state.items[key]?.status === 'dirty' || state.items[key]?.status === 'deferred'));
      const live = Object.values(state.items).filter((item) => item.remote && !item.remote.deleted).length;
      state.pausedDeletes = tripsDeleteGuard(unsent.length, live) && state.confirmedDeletes !== deleteSetToken(unsent) ? unsent : [];
      for (const key of unsent) {
        const item = state.items[key];
        if (!item || item.baseHash === null || !adapter.recordedDeletes?.matches(key)) continue;
        item.localHash = item.baseHash;
        if (item.status === 'dirty') item.status = 'synced';
      }
      await saveNamespace(adapter, state);
    }
    const listing = await adapter.list();
    localSkips.set(namespace, listing.skipped ?? []);
    const scopeComplete = new Map(listing.scopes.map((scope) => [scope.id, scope.complete]));
    const incompleteKeys = new Set(listing.incompleteKeys);
    const deletedKeys = new Set(listing.deletedKeys);
    const listedKeys = new Set(listing.items.map((entry) => entry.key));
    const replicas = adapter.replicas;
    const matchesReplica = (key: string) => replicas?.matches(key) === true;
    const complete = (key: string, scope: string) => adapter.recordedDeletes?.matches(key)
      ? deletedKeys.has(key)
      : !incompleteKeys.has(key) && scopeComplete.get(scope) === true;
    const isHeld = (key: string) => {
      const item = state.items[key];
      const pendingRecorded = adapter.recordedDeletes?.matches(key) === true && pendingDelete(state, key);
      return !matchesReplica(key) && !listedKeys.has(key) && !!item && (item.localHash !== null || item.baseHash !== null || pendingRecorded) && !complete(key, item.scope);
    };
    const locals = new Map<string, LocalView>();
    const reads = new Map<string, { item: ItemBody; revision: string }>();
    const scanned = new Map<string, { fingerprint: string; revision: string | null }>();
    const readLocal = async (key: string): Promise<{ item: ItemBody; revision: string } | null> => {
      const cached = reads.get(key);
      if (cached) return cached;
      const local = locals.get(key);
      if (!local || local.hash === null) return null;
      const read = await adapter.read(key);
      reads.set(key, read);
      return read;
    };
    const scanKey = async (key: string, scope: string, fingerprint: string, forceRead: boolean) => {
      const existing = state.items[key];
      if (!forceRead && existing && existing.fingerprint === fingerprint && existing.localHash !== null) {
        locals.set(key, { key, scope, hash: existing.localHash, t: existing.localT });
        scanned.set(key, { fingerprint, revision: existing.revision });
        return;
      }
      reads.delete(key);
      const read = await adapter.read(key);
      reads.set(key, read);
      const hash = hashItem(engine.hashKey, read.item);
      locals.set(key, { key, scope, hash, t: existing && existing.localHash === hash ? existing.localT : now() });
      scanned.set(key, { fingerprint, revision: read.revision });
    };
    const scanReplica = async (key: string) => {
      const copy = await replicas?.read(key);
      if (copy) reads.set(key, copy);
      else reads.delete(key);
      locals.set(key, { key, scope: adapter.scopeOf(key), hash: copy ? hashItem(engine.hashKey, copy.item) : null, t: now() });
    };
    for (const entry of listing.items) {
      if (!isReservedKey(entry.key)) await scanKey(entry.key, entry.scope, entry.fingerprint, fullRead);
    }
    for (const [key, item] of Object.entries(state.items)) {
      if (locals.has(key) || matchesReplica(key) || isReservedKey(key) || item.localHash === null) continue;
      if (complete(key, item.scope)) locals.set(key, { key, scope: item.scope, hash: null, t: now() });
    }
    await checkpoint('scanned', namespace);

    const cutoverBefore = state.cutover?.generation ?? 0;
    const generationBefore = options.keys.currentGeneration();
    const replay = replicas && stored && !restoredReplicas.has(namespace) ? matchesReplica : undefined;
    const pulled = await pullRemote(options.transport, codec, namespace, state, () => options.keys.currentGeneration(), replay);
    if (options.keys.currentGeneration() !== generationBefore) return 'retry';
    await checkpoint('pulled', namespace);
    const pendingRemovals = new Set<string>();
    if (pulled.retired) {
      state.retired = true;
      state.cursor = pulled.cursor;
      await saveNamespace(adapter, state);
      board.set(namespace, { state: 'retired' });
      return 'done';
    }
    for (const [key, item] of Object.entries(state.items)) {
      if (pulled.objects.has(key) || !item.pendingRemote || (item.status !== 'deferred' && item.status !== 'needs-update')) continue;
      const envelope = await store.readPending(namespace, item.oid);
      if (!envelope) continue;
      const opened = await codec.open(namespace, item.oid, envelope);
      const verdict = acceptObject(
        { oid: item.oid, derivedOid: opened.derivedOid, q: opened.header.q, digest: opened.digest, generation: opened.generation },
        { currentGeneration: options.keys.currentGeneration(), known: null, cutover: state.cutover ? { v: 1, ...state.cutover } : null },
      );
      const cutoverMissing = !state.cutover || state.cutover.generation < options.keys.currentGeneration();
      if (!verdict.accept && verdict.reason === 'not-in-cutover' && cutoverMissing) continue;
      if (!verdict.accept || opened.digest !== item.pendingRemote.digest || opened.header.q !== item.pendingRemote.q) {
        state.rejected.push({ oid: item.oid, reason: verdict.accept ? 'bad-ciphertext' : verdict.reason, at: now() });
        item.status = item.localHash === item.baseHash ? 'synced' : 'dirty';
        item.reason = null;
        pendingRemovals.add(item.oid);
        continue;
      }
      pulled.objects.set(key, {
        key, oid: item.oid, envelope, item: opened.item, record: item.pendingRemote, schemaVersion: opened.header.s, fromPending: true, retirement: isRetirement(opened.header),
      });
    }
    if (pulled.snapshotOids) {
      for (const [key, item] of Object.entries(state.items)) {
        const replaceable = item.status === 'synced' || item.status === 'dirty';
        if (!matchesReplica(key) && replaceable && item.remote && !item.remote.deleted && !pulled.snapshotOids.has(item.oid)) item.status = 'orphaned';
      }
    }
    for (const key of pulled.objects.keys()) {
      if (matchesReplica(key)) {
        await scanReplica(key);
        continue;
      }
      const local = locals.get(key);
      if (local && local.hash !== null && !reads.has(key)) await scanKey(key, local.scope, scanned.get(key)?.fingerprint ?? '', true);
    }

    let choice: FirstSyncChoice | null = engine.firstSync[namespace]?.choice ?? engine.firstSync['*']?.choice ?? null;
    let takeAccountOverDefaults = false;
    if (stored === null) {
      const hasLocal = [...locals.values()].some((local) => local.hash !== null);
      const hasRemote = [...pulled.objects.values()].some((remote) => remote.item !== null && !isReservedKey(remote.key));
      if (hasLocal && hasRemote) {
        const isDefault = adapter.isFirstSyncDefault;
        takeAccountOverDefaults = !choice && !defaultsRetried.has(namespace) && isDefault !== undefined && [...reads.values()].every(({ item }) => isDefault(item));
        if (!choice && (!adapter.snapshot || takeAccountOverDefaults)) choice = 'account';
        if (!choice) {
          board.set(namespace, { state: 'needs-choice' });
          return 'done';
        }
        await adapter.snapshot?.(path.join(store.backupDir(now()), namespace));
      }
    }

    const outgoing = new Set<string>();
    const applied = new Set<string>();
    const ensureItem = async (key: string, scope: string): Promise<ItemState> => {
      const existing = state.items[key];
      if (existing) return existing;
      const created = blankItem(await codec.oidFor(namespace, key), scope);
      state.items[key] = created;
      return created;
    };
    const imports = new Map(journal?.imports);
    const decide = async (key: string): Promise<Decision> => {
      const remote = pulled.objects.get(key) ?? null;
      if (deletedKeys.has(key) && !locals.get(key)?.hash && remote?.item && imports.get(key) === hashItem(engine.hashKey, remote.item)) return { type: 'upload' };
      const local = locals.get(key) ?? null;
      const stateItem = state.items[key];
      return reconcileItem({
        adapter, state: matchesReplica(key) && stateItem ? { ...stateItem, baseHash: local?.hash ?? null } : stateItem, local, remote,
        remoteHash: remote?.item ? hashItem(engine.hashKey, remote.item) : null,
        firstSyncChoice: stored === null ? choice : null,
        deviceId: options.keys.deviceId,
        readBase: async () => {
          const item = state.items[key];
          const bytes = item?.baseHash ? await store.readBase(namespace, item.oid, item.baseHash) : null;
          const base = bytes ? decodeStoredItem(bytes) : null;
          return base && item && hashItem(engine.hashKey, base) === item.baseHash ? base : null;
        },
        readLocal: async () => (await readLocal(key))?.item ?? null,
      });
    };

    let pendingKeys = new Set([...locals.keys(), ...pulled.objects.keys()].filter((key) => !isReservedKey(key)));
    for (const [key, item] of Object.entries(state.items)) {
      if (!matchesReplica(key) && (item.status === 'dirty' || item.status === 'orphaned')) pendingKeys.add(key);
    }
    for (let pass = 0; pass < MAX_APPLY_PASSES && pendingKeys.size > 0; pass++) {
      const ops: ApplyOp[] = [];
      const plans = new Map<string, ApplyPlan>();
      for (const key of pendingKeys) {
        const decision = await decide(key);
        const remote = pulled.objects.get(key) ?? null;
        const local = locals.get(key);
        const item = await ensureItem(key, local?.scope ?? state.items[key]?.scope ?? adapter.scopeOf(key));
        if (local?.hash !== undefined) {
          item.localHash = local.hash;
          item.localT = local.t;
        }
        if (remote && isHeld(key)) {
          item.pendingRemote = remote.record;
          item.status = 'deferred';
          item.reason = HELD_REASON;
          await store.writePending(namespace, item.oid, remote.envelope);
          pendingRemovals.delete(item.oid);
        } else if (decision.type === 'none') {
          if (item.status === 'dirty' || item.status === 'orphaned') outgoing.add(key);
        } else if (decision.type === 'upload') {
          if (remote) item.remote = remote.record;
          outgoing.add(key);
        } else if (decision.type === 'record' && remote) {
          item.remote = remote.record;
          item.pendingRemote = null;
          item.baseHash = item.localHash;
          item.status = 'synced';
          item.reason = null;
          await writeItemBase(adapter, key, engine.hashKey, item, remote.item);
          pendingRemovals.add(item.oid);
        } else if (decision.type === 'conflict' && remote) {
          item.remote = remote.record;
          item.pendingRemote = remote.record;
          item.status = 'conflict';
          item.reason = decision.reason;
          item.conflictLocalHash = item.localHash;
          await store.writePending(namespace, item.oid, remote.envelope);
          pendingRemovals.delete(item.oid);
        } else if (decision.type === 'hold' && remote) {
          item.remote = remote.record;
          item.pendingRemote = remote.record;
          item.status = decision.status;
          item.reason = decision.reason;
          await store.writePending(namespace, item.oid, remote.envelope);
          pendingRemovals.delete(item.oid);
        } else if (decision.type === 'apply' && remote) {
          if (decision.item === null && item.localHash === null) {
            item.remote = remote.record;
            item.pendingRemote = null;
            item.baseHash = null;
            item.status = 'synced';
            await writeItemBase(adapter, key, engine.hashKey, item, null);
            continue;
          }
          const revision = (await readLocal(key))?.revision ?? null;
          if (decision.item) ops.push({ type: 'put', key, scope: item.scope, item: decision.item, expectedRevision: revision });
          else if (revision !== null) ops.push({ type: 'delete', key, scope: item.scope, expectedRevision: revision });
          plans.set(key, { remote, item: decision.item, then: decision.then });
        }
      }
      if (ops.length === 0) break;
      for (const op of ops) {
        const imported = plans.get(op.key)?.remote.item;
        if (imported && op.expectedRevision === null && !deletedKeys.has(op.key)) imports.set(op.key, hashItem(engine.hashKey, imported));
      }
      await store.writeJournal(namespace, { round: newCommitId(), phase: 'apply', keys: ops.map((op) => op.key), startedAt: now(), imports: [...imports] });
      await checkpoint('apply-journaled', namespace);
      const results = await adapter.apply(ops);
      const reimported = results.flatMap(({ key, result }): [string, string][] => {
        const item = plans.get(key)?.remote.item;
        const hash = item && result === 'applied' && imports.has(key) ? hashItem(engine.hashKey, item) : null;
        return hash && imports.get(key) !== hash ? [[key, hash]] : [];
      });
      if (reimported.length) {
        for (const [key, hash] of reimported) imports.set(key, hash);
        await store.writeJournal(namespace, { round: newCommitId(), phase: 'apply', keys: ops.map((op) => op.key), startedAt: now(), imports: [...imports] });
      }
      await checkpoint('applied', namespace);
      if (takeAccountOverDefaults && results.some(({ result }) => result === 'changed')) {
        defaultsRetried.add(namespace);
        return 'retry';
      }
      defaultsRetried.delete(namespace);
      const changed = new Set<string>();
      for (const result of results) {
        const plan = plans.get(result.key);
        const item = state.items[result.key];
        if (!plan || !item) continue;
        if (result.result === 'applied') {
          applied.add(result.key);
          const hash = plan.item ? hashItem(engine.hashKey, plan.item) : null;
          item.remote = plan.remote.record;
          item.pendingRemote = null;
          item.baseHash = plan.then === 'dirty' ? (plan.remote.item ? hashItem(engine.hashKey, plan.remote.item) : null) : hash;
          item.localHash = hash;
          item.localT = now();
          item.fingerprint = null;
          item.revision = result.revision;
          item.status = plan.then === 'dirty' ? 'dirty' : 'synced';
          item.reason = null;
          item.conflictLocalHash = null;
          reads.delete(result.key);
          if (plan.item) reads.set(result.key, { item: plan.item, revision: result.revision ?? '' });
          await writeItemBase(adapter, result.key, engine.hashKey, item, plan.then === 'dirty' ? plan.remote.item : plan.item);
          pendingRemovals.add(item.oid);
          if (plan.then === 'dirty') outgoing.add(result.key);
        } else if (result.result === 'changed') {
          changed.add(result.key);
        } else {
          item.pendingRemote = plan.remote.record;
          item.status = 'deferred';
          item.reason = result.reason;
          await store.writePending(namespace, item.oid, plan.remote.envelope);
          pendingRemovals.delete(item.oid);
        }
      }
      for (const key of changed) {
        const local = locals.get(key);
        if (matchesReplica(key)) await scanReplica(key);
        else await scanKey(key, local?.scope ?? state.items[key]?.scope ?? adapter.scopeOf(key), '', true);
      }
      pendingKeys = changed;
      if (pass === MAX_APPLY_PASSES - 1) {
        for (const key of changed) {
          const item = state.items[key];
          const remote = pulled.objects.get(key);
          if (!item || !remote) continue;
          item.pendingRemote = remote.record;
          item.status = 'deferred';
          item.reason = 'The local copy kept changing';
          await store.writePending(namespace, item.oid, remote.envelope);
          pendingRemovals.delete(item.oid);
        }
      }
    }

    for (const [key, scan] of scanned) {
      const item = state.items[key];
      if (!item || applied.has(key)) continue;
      item.fingerprint = scan.fingerprint || null;
      item.revision = scan.revision;
    }
    if (mode === 'full') {
      for (const key of reencryptCandidates(state, cutoverBefore, options.keys.currentGeneration())) if (!matchesReplica(key)) outgoing.add(key);
    }
    for (const key of outgoing) {
      const item = state.items[key];
      if (item && item.status !== 'needs-update' && item.status !== 'conflict') item.status = 'dirty';
    }
    state.cursor = pulled.cursor;
    state.rejected = [...state.rejected, ...pulled.rejected.map((entry) => ({ ...entry, at: now() }))].slice(-100);
    await saveNamespace(adapter, state);
    for (const oid of pendingRemovals) await store.removePending(namespace, oid);
    await store.clearJournal(namespace);
    await adapter.recordedDeletes?.forget([...deletedKeys].filter((key) => {
      const item = state.items[key];
      return !item?.remote || item.remote.deleted || (item.localHash === null && item.baseHash === null && item.status !== 'dirty');
    }));
    restoredReplicas.add(namespace);
    await checkpoint('pull-saved', namespace);

    if (mode === 'pull-only') {
      board.set(namespace, summarize(namespace, state));
      return 'done';
    }
    return push(adapter, engine, state, [...outgoing].filter((key) => !isHeld(key)), readLocal);
  };

  const push = async (
    adapter: SyncAdapter,
    engine: EngineState,
    state: NamespaceState,
    keys: string[],
    readLocal: (key: string) => Promise<{ item: ItemBody; revision: string } | null>,
  ): Promise<RoundOutcome> => {
    const namespace = adapter.namespace;
    const candidates: Outgoing[] = [];
    for (const key of keys) {
      const item = state.items[key];
      if (!item || item.status !== 'dirty' || adapter.replicas?.matches(key)) continue;
      const local = item.localHash === null ? null : await readLocal(key);
      const hash = local ? hashItem(engine.hashKey, local.item) : null;
      if (hash === null && (!item.remote || item.remote.deleted)) {
        item.status = 'synced';
        continue;
      }
      candidates.push({ key, item: local?.item ?? null, hash, t: item.localT || now() });
    }
    const deletes = candidates.filter((candidate) => candidate.item === null).map((candidate) => candidate.key);
    const live = Object.values(state.items).filter((item) => item.remote && !item.remote.deleted).length;
    const token = deleteSetToken(deletes);
    const pausedBefore = (state.pausedDeletes ?? []).filter((key) => pendingDelete(state, key));
    const paused = deletes.some((key) => pausedBefore.includes(key));
    if ((paused || tripsDeleteGuard(deletes.length, live)) && state.confirmedDeletes !== token) {
      state.pausedDeletes = [...new Set([...pausedBefore, ...deletes])];
      await saveNamespace(adapter, state);
      board.set(namespace, { state: 'needs-confirmation', pendingDeletes: { token, keys: deletes } });
      return 'done';
    }
    state.pausedDeletes = pausedBefore;
    if (candidates.length === 0) {
      await saveNamespace(adapter, state);
      board.set(namespace, summarize(namespace, state));
      return 'done';
    }
    const prepared = await prepareOutgoing(adapter, codec, options.transport, options.keys.deviceId, candidates, state.items);
    for (const skipped of prepared.skipped) {
      const item = state.items[skipped.key];
      if (item) {
        item.status = 'skipped';
        item.reason = skipped.reason;
      }
    }
    for (const batch of batchCommits(prepared.prepared)) {
      await store.writeJournal(namespace, { round: newCommitId(), phase: 'commit', keys: batch.map((entry) => entry.key), startedAt: now() });
      await checkpoint('commit-journaled', namespace);
      let version: number;
      try {
        ({ version } = await options.transport.commit(namespace, {
          baseVersion: state.cursor, incarnation: options.keys.incarnation, generation: options.keys.currentGeneration(), commitId: newCommitId(), items: batch.map((entry) => entry.commit),
        }));
      } catch (error) {
        await saveNamespace(adapter, state);
        if (error instanceof SyncTransportError && error.code === 'version_conflict') return 'retry';
        if (error instanceof SyncTransportError && (error.code === 'generation_stale' || error.code === 'rotation_required')) {
          await options.keys.refresh();
          return 'retry';
        }
        throw error;
      }
      await checkpoint('committed', namespace);
      for (const entry of batch) {
        const item = state.items[entry.key];
        if (!item) continue;
        const local = entry.hash === null ? null : await readLocal(entry.key);
        item.remote = { version, q: entry.q, digest: entry.commit.digest, deleted: entry.commit.deleted, t: entry.t, device: options.keys.deviceId, generation: entry.generation };
        item.pendingRemote = null;
        item.baseHash = entry.hash;
        item.status = 'synced';
        item.reason = null;
        item.conflictLocalHash = null;
        await writeItemBase(adapter, entry.key, engine.hashKey, item, local?.item ?? null);
      }
      state.cursor = version;
      if (state.confirmedDeletes) state.confirmedDeletes = null;
      await saveNamespace(adapter, state);
      await store.clearJournal(namespace);
      await checkpoint('push-saved', namespace);
    }
    board.set(namespace, summarize(namespace, state));
    return 'done';
  };

  const summarize = (namespace: string, state: NamespaceState): Partial<NamespaceStatus> => {
    const items = Object.entries(state.items);
    const titleOf = adapters.get(namespace)?.titleOf;
    const titled = (key: string) => ({ key, title: titleOf ? titleOf(key) : key });
    const conflicts = items.filter(([, item]) => item.status === 'conflict').map(([key]) => titled(key));
    const needsUpdate = items.some(([, item]) => item.status === 'needs-update');
    const pending = items.filter(([, item]) => item.status === 'dirty' || item.status === 'orphaned').length;
    return {
      state: conflicts.length > 0 ? 'conflict' : needsUpdate ? 'needs-update' : pending > 0 ? 'dirty' : 'idle',
      lastSyncedAt: now(),
      pending,
      conflicts,
      deferred: items.filter(([, item]) => item.status === 'deferred').map(([key, item]) => ({ ...titled(key), reason: item.reason ?? '' })),
      skipped: [
        ...items.filter(([, item]) => item.status === 'skipped').map(([key]) => ({ ...titled(key), reason: 'too-large' as const })),
        ...(localSkips.get(namespace) ?? []),
      ],
      rejected: state.rejected.map((entry) => ({ oid: entry.oid, reason: entry.reason })),
      error: null,
    };
  };

  const runNamespace = async (adapter: SyncAdapter, mode: RoundMode): Promise<void> => {
    rounds += 1;
    try {
      for (let attempt = 0; attempt < MAX_CONFLICT_RETRIES; attempt++) {
        if (await round(adapter, mode) === 'done') return;
        await sleep(Math.round(100 * 2 ** attempt * (0.5 + Math.random())));
      }
      board.set(adapter.namespace, { state: 'error', error: { code: 'version_conflict', message: 'Another device kept committing', at: now() } });
    } catch (error) {
      const code = error instanceof SyncTransportError ? (error.code === 'incarnation_changed' ? 'incarnation-changed' : error.code)
        : error instanceof KeyRefreshError && error.cause instanceof AccountCoreError ? error.cause.code
          : error instanceof UnknownGenerationError || error instanceof KeyRefreshError ? 'keys-behind'
          : error instanceof IncarnationChangedError ? 'incarnation-changed' : 'failed';
      board.set(adapter.namespace, { state: 'error', error: { code, message: error instanceof Error ? error.message : String(error), at: now() } });
    }
  };

  const enqueue = <Result>(task: () => Promise<Result>): Promise<Result> => {
    const run = queue.then(task, task);
    queue = run.then(() => undefined, () => undefined);
    return run;
  };

  return {
    status: () => board.snapshot(),
    drain: (): Promise<void> => enqueue(async () => undefined),
    syncNamespace: (namespace: string, mode: RoundMode = 'full') => enqueue(async () => {
      const adapter = adapters.get(namespace);
      if (adapter) await runNamespace(adapter, mode);
    }),
    syncAll: (mode: RoundMode = 'full') => enqueue(async () => {
      for (const adapter of adapters.values()) await runNamespace(adapter, mode);
    }),
    chooseFirstSync: (choice: FirstSyncChoice) => enqueue(async () => {
      const engine = await loadEngine();
      const at = now();
      engine.firstSync['*'] = { choice, at };
      for (const namespace of board.namespacesIn('needs-choice')) engine.firstSync[namespace] = { choice, at };
      await store.writeEngine(engine);
    }),
    readConflict: async (namespace: string, key: string): Promise<{ base: ItemBody | null; local: ItemBody | null; remote: ItemBody | null; token: string } | null> => {
      const adapter = adapters.get(namespace);
      const state = await store.readNamespace(namespace);
      const item = state?.items[key];
      if (!adapter || !item || item.status !== 'conflict') return null;
      const engine = await loadEngine();
      const baseBytes = item.baseHash ? await store.readBase(namespace, item.oid, item.baseHash) : null;
      const base = baseBytes ? decodeStoredItem(baseBytes) : null;
      const pending = await store.readPending(namespace, item.oid);
      const remote = pending ? (await codec.open(namespace, item.oid, pending)).item : null;
      const local = item.localHash === null ? null : (await adapter.read(key)).item;
      return { base: base && hashItem(engine.hashKey, base) === item.baseHash ? base : null, local, remote, token: item.pendingRemote?.digest ?? '' };
    },
    resolveConflictWith: (namespace: string, key: string, token: string, write: (local: ItemBody | null) => Promise<boolean>) => enqueue(async () => {
      const adapter = adapters.get(namespace);
      const state = await store.readNamespace(namespace);
      const item = state?.items[key];
      if (!adapter || !state || !item || item.status !== 'conflict' || (item.pendingRemote?.digest ?? '') !== token) return 'gone' as const;
      const local = item.localHash === null ? null : (await adapter.read(key)).item;
      if (!await write(local)) return 'changed' as const;
      item.status = 'dirty';
      item.reason = null;
      item.conflictLocalHash = null;
      await store.writeNamespace(namespace, state);
      return 'resolved' as const;
    }),
    resolveConflict: (namespace: string, key: string, token: string) => enqueue(async () => {
      const state = await store.readNamespace(namespace);
      const item = state?.items[key];
      if (!state || !item || item.status !== 'conflict' || (item.pendingRemote?.digest ?? '') !== token) return false;
      item.status = 'dirty';
      item.reason = null;
      item.conflictLocalHash = null;
      await store.writeNamespace(namespace, state);
      return true;
    }),
    setRetired: (namespace: string, retired: boolean) => enqueue(async () => {
      const adapter = adapters.get(namespace);
      if (!adapter) return false;
      await writeRetired({
        adapter, codec, transport: options.transport, deviceId: options.keys.deviceId, incarnation: options.keys.incarnation,
        generation: () => options.keys.currentGeneration(), retired, now,
      });
      const state = retired ? { ...(await store.readNamespace(namespace) ?? emptyNamespaceState()), retired: true } : emptyNamespaceState();
      await saveNamespace(adapter, state);
      board.set(namespace, retired ? { state: 'retired' } : { state: 'idle' });
      if (!retired) await runNamespace(adapter, 'full');
      return true;
    }),
    confirmDeletes: (namespace: string, token: string) => enqueue(async () => {
      const state = await store.readNamespace(namespace);
      if (!state) return;
      state.confirmedDeletes = token;
      await store.writeNamespace(namespace, state);
    }),
  };
};

const REENCRYPT_PER_ROUND = 200;

const reencryptCandidates = (state: NamespaceState, cutoverBefore: number, generation: number): string[] => {
  const picked: string[] = [];
  const manifest = state.cutover && state.cutover.generation > cutoverBefore ? state.cutover : null;
  for (const [key, item] of Object.entries(state.items)) {
    const remote = item.remote;
    if (isReservedKey(key) || item.status !== 'synced' || !remote || remote.deleted || item.localHash === null || item.localHash !== item.baseHash) continue;
    if (remote.generation === undefined || remote.generation >= generation) continue;
    const listed = manifest?.objects[item.oid];
    const missing = manifest !== null && (!listed || listed[0] !== remote.q || listed[1] !== remote.digest);
    if (missing || picked.length < REENCRYPT_PER_ROUND) picked.push(key);
  }
  return picked;
};

export class IncarnationChangedError extends Error {
  constructor() {
    super('The account storage was reset; this device keeps its data and has to join again');
    this.name = 'IncarnationChangedError';
  }
}
