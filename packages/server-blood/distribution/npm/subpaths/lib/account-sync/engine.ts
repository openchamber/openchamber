import { join } from 'node:path';
import { setTimeout as wait } from 'node:timers/promises';
import { acceptObject, AccountCoreError, isReservedKey } from '@openchamber/account-core';
import { binding } from '../../native.js';
import { SECRET_NAMESPACES } from '../../sync-secret-names.js';
import { createKeyedSerializer } from '../shared/keyed-serializer.js';
import { SyncTransportError } from './contracts.js';
import { createSyncStateStore, emptyNamespaceState } from './state-store.js';
import { createStatusBoard } from './status.js';
import { createObjectCodec, UnknownGenerationError, KeyRefreshError } from './object-codec.js';
import { decodeStoredItem, encodeStoredItem, hashItem } from './item-codec.js';
import { pullRemote, isRetirement } from './remote.js';
import { reconcileItem } from './reconcile.js';
import { batchCommits, newCommitId, prepareOutgoing, tripsDeleteGuard, deleteSetToken } from './push.js';
import { writeRetired } from './retire.js';
import type { Checkpoint, RoundMode, SyncEngineOptions, createSyncEngine as Create } from '../../../contracts/lib/account-sync/engine.js';
import type { ItemState, NamespaceState, EngineState } from '../../../contracts/lib/account-sync/state-store.js';
import type { SyncAdapter, ApplyOp, ItemBody, Listing, FirstSyncChoice } from '../../../contracts/lib/account-sync/contracts.js';
import type { LocalView, Decision } from '../../../contracts/lib/account-sync/reconcile.js';
import type { RemoteObject } from '../../../contracts/lib/account-sync/remote.js';
import type { NamespaceStatus } from '../../../contracts/lib/account-sync/status.js';
import type { Outgoing } from '../../../contracts/lib/account-sync/push.js';
export type * from '../../../contracts/lib/account-sync/engine.js';
export { SECRET_NAMESPACES };

type Plan = { remote: RemoteObject; item: ItemBody | null; then: 'dirty' | 'synced' };
type Read = Awaited<ReturnType<SyncAdapter['read']>>;
const gate = binding<(adapter: SyncAdapter, options: SyncEngineOptions, secrets: Set<string>) => NamespaceStatus['state'] | null>('account.engineGate');
const blank = binding<(oid: string, scope: string) => ItemState>('account.engineBlank');
const completeness = binding<(row: ItemState, key: string, recorded: SyncAdapter['recordedDeletes'], deleted: Set<string>,
  incomplete: Set<string>, scopes: Map<string, boolean>) => 'held' | 'complete' | 'absent'>('account.engineComplete');
const step = binding<(row: ItemState, local: LocalView | undefined, remote: RemoteObject | null, decision: Decision,
  held: boolean) => 'pending' | 'upload' | 'record' | 'apply' | 'clear' | 'skip'>('account.engineStep');
const applied = binding<(row: ItemState, plan: Plan, hash: string | null, at: number, revision: string | null,
  digest: (item: ItemBody) => string) => ItemBody | null>('account.engineApplied');
const deletes = binding<(state: NamespaceState, keys: string[], guard: typeof tripsDeleteGuard, token: typeof deleteSetToken,
  recorded: SyncAdapter['recordedDeletes']) => string | null>('account.engineDeletes');
const rotate = binding<(row: ItemState, generation: number, count: number, manifest?: NonNullable<NamespaceState['cutover']>['objects']) => boolean>('account.engineRotate');
const summary = binding<(rows: [string, ItemState][], title: SyncAdapter['titleOf'], skips: Listing['skipped']) => Partial<NamespaceStatus>>('account.engineSummary');
export class IncarnationChangedError extends Error {
  constructor() {
    super('The account storage was reset; this device keeps its data and has to join again');
    this.name = 'IncarnationChangedError';
  }
}

export const createSyncEngine: typeof Create = options => {
  const { keys, transport, now = Date.now, sleep = wait } = options;
  const generation = () => keys.currentGeneration();
  const store = createSyncStateStore(options.dataDir, keys.keyspace);
  const codec = createObjectCodec(keys, options.compression);
  const adapters = new Map(options.adapters.map(adapter => [adapter.namespace, adapter]));
  const board = createStatusBoard(options.adapters.map(adapter => adapter.namespace), now, options.onStatus);
  const serialize = createKeyedSerializer();
  const queue = <T>(task: () => Promise<T>) => serialize('sync', task);
  const retryDefaults = new Set<string>();
  const restored = new Set<string>();
  const touched = new Map<string, Set<string>>();
  let rounds = 0;
  async function load() {
    const stored = await store.readEngine();
    if (stored && stored.incarnation !== keys.incarnation) throw new IncarnationChangedError();
    if (stored) return stored;
    const engine: EngineState = { deviceId: keys.deviceId, incarnation: keys.incarnation, hashKey: store.newHashKey(), firstSync: {}, paused: false };
    await store.writeEngine(engine);
    return engine;
  }
  const keeps = (adapter: SyncAdapter, key: string) => adapter.keepBase === 'body' && !adapter.replicas?.matches(key);
  async function save(adapter: SyncAdapter, state: NamespaceState) {
    const name = adapter.namespace;
    await store.writeNamespace(name, state);
    const written = touched.get(name);
    touched.delete(name);
    if (written?.size) await store.pruneBases(name, written, new Map(Object.entries(state.items).map(([key, row]) =>
      [row.oid, keeps(adapter, key) ? row.baseHash : null])));
  }
  async function base(name: string, row: ItemState | undefined, hashKey: string) {
    if (!row?.baseHash) return null;
    const bytes = await store.readBase(name, row.oid, row.baseHash);
    const item = bytes && decodeStoredItem(bytes);
    return item && hashItem(hashKey, item) === row.baseHash ? item : null;
  }
  async function round(adapter: SyncAdapter, mode: RoundMode): Promise<'done' | 'retry'> {
    const { namespace: name, replicas, recordedDeletes } = adapter;
    const checkpoint = async (point: Checkpoint) => { await options.checkpoint?.(point, name); };
    const done = (patch: Partial<NamespaceStatus>) => { board.set(name, patch); return 'done' as const; };
    const blocked = gate(adapter, options, SECRET_NAMESPACES);
    if (blocked) return done({ state: blocked });
    const engine = await load();
    const stored = await store.readNamespace(name);
    const state = stored ?? emptyNamespaceState();
    const { items } = state;
    const replica = (key: string) => replicas?.matches(key) === true;
    const digest = (body: ItemBody) => hashItem(engine.hashKey, body);
    const hash = (body: ItemBody | null) => body ? digest(body) : null;
    async function write(key: string, row: ItemState, body: ItemBody | null) {
      const written = touched.get(name) ?? new Set<string>();
      touched.set(name, written.add(row.oid));
      if (body && keeps(adapter, key)) await store.writeBase(name, row.oid, digest(body), encodeStoredItem(body));
    }
    if (state.retired) {
      const next = await pullRemote(transport, codec, name, state, generation);
      if (next.retired === false) { await save(adapter, emptyNamespaceState()); return 'retry'; }
      state.cursor = next.cursor;
      await save(adapter, state);
      return done({ state: 'retired' });
    }
    const journal = await store.readJournal(name);
    board.set(name, { state: 'syncing' });
    if (state.pausedDeletes === undefined) {
      deletes(state, [], tripsDeleteGuard, deleteSetToken, recordedDeletes);
      await save(adapter, state);
    }
    const listing = await adapter.list();
    const scopes = new Map(listing.scopes.map(scope => [scope.id, scope.complete]));
    const listed = new Set(listing.items.map(entry => entry.key));
    const deleted = new Set(listing.deletedKeys);
    const incomplete = new Set(listing.incompleteKeys);
    const presence = (key: string, row: ItemState) => completeness(row, key, recordedDeletes, deleted, incomplete, scopes);
    const held = (key: string) => !replica(key) && !listed.has(key) && !!items[key] && presence(key, items[key]) === 'held';
    const locals = new Map<string, LocalView>();
    const reads = new Map<string, Read>();
    const scanned = new Map<string, Pick<ItemState, 'fingerprint' | 'revision'>>();
    async function read(key: string) {
      const cached = reads.get(key);
      if (cached) return cached;
      if (locals.get(key)?.hash == null) return null;
      const value = await adapter.read(key);
      reads.set(key, value);
      return value;
    }
    async function scan(key: string, scope: string, fingerprint: string, force: boolean) {
      const row = items[key];
      if (!force && row && row.fingerprint === fingerprint && row.localHash !== null) {
        locals.set(key, { key, scope, hash: row.localHash, t: row.localT });
        scanned.set(key, { fingerprint, revision: row.revision });
        return;
      }
      const value = await adapter.read(key);
      reads.set(key, value);
      const current = digest(value.item);
      locals.set(key, { key, scope, hash: current, t: row?.localHash === current ? row.localT : now() });
      scanned.set(key, { fingerprint, revision: value.revision });
    }
    async function refresh(key: string, changed: boolean) {
      const local = locals.get(key);
      if (replica(key)) {
        const copy = await replicas?.read(key);
        if (copy) reads.set(key, copy);
        else reads.delete(key);
        locals.set(key, { key, scope: adapter.scopeOf(key), hash: copy ? digest(copy.item) : null, t: now() });
      } else if (changed || (local && local.hash !== null && !reads.has(key))) {
        await scan(key, local?.scope ?? items[key]?.scope ?? adapter.scopeOf(key), changed ? '' : scanned.get(key)?.fingerprint ?? '', true);
      }
    }
    for (const { key, scope, fingerprint } of listing.items) {
      if (!isReservedKey(key)) await scan(key, scope, fingerprint, journal !== null || rounds % 10 === 0);
    }
    for (const [key, row] of Object.entries(items)) {
      if (locals.has(key) || replica(key) || isReservedKey(key) || row.localHash === null) continue;
      if (presence(key, row) === 'complete') locals.set(key, { key, scope: row.scope, hash: null, t: now() });
    }
    await checkpoint('scanned');
    const before = state.cutover?.generation ?? 0;
    const initial = generation();
    const pulled = await pullRemote(transport, codec, name, state, generation, replicas && stored && !restored.has(name) ? replica : undefined);
    if (generation() !== initial) return 'retry';
    await checkpoint('pulled');
    if (pulled.retired) {
      state.retired = true;
      state.cursor = pulled.cursor;
      await save(adapter, state);
      return done({ state: 'retired' });
    }
    const remove = new Set<string>();
    const { objects, snapshotOids } = pulled;
    for (const [key, row] of Object.entries(items)) {
      const { oid, pendingRemote } = row;
      if (objects.has(key) || !pendingRemote || !['deferred', 'needs-update'].includes(row.status)) continue;
      const envelope = await store.readPending(name, oid);
      if (!envelope) continue;
      const opened = await codec.open(name, oid, envelope);
      const verdict = acceptObject({ oid, derivedOid: opened.derivedOid, q: opened.header.q, digest: opened.digest, generation: opened.generation },
        { currentGeneration: generation(), known: null, cutover: state.cutover && { v: 1, ...state.cutover } });
      if (!verdict.accept && verdict.reason === 'not-in-cutover' && (!state.cutover || state.cutover.generation < generation())) continue;
      if (!verdict.accept || opened.digest !== pendingRemote.digest || opened.header.q !== pendingRemote.q) {
        state.rejected.push({ oid, reason: verdict.accept ? 'bad-ciphertext' : verdict.reason, at: now() });
        row.status = row.localHash === row.baseHash ? 'synced' : 'dirty';
        row.reason = null;
        remove.add(oid);
      } else objects.set(key, { key, oid, envelope, item: opened.item, record: pendingRemote,
        schemaVersion: opened.header.s, fromPending: true, retirement: isRetirement(opened.header) });
    }
    if (snapshotOids) for (const [key, row] of Object.entries(items)) {
      if (!replica(key) && ['synced', 'dirty'].includes(row.status) && row.remote && !row.remote.deleted && !snapshotOids.has(row.oid)) row.status = 'orphaned';
    }
    for (const key of objects.keys()) await refresh(key, false);
    let choice: FirstSyncChoice | null = engine.firstSync[name]?.choice ?? engine.firstSync['*']?.choice ?? null;
    let defaults = false;
    if (!stored && [...locals.values()].some(local => local.hash !== null) && [...objects.values()].some(remote => remote.item && !isReservedKey(remote.key))) {
      const check = adapter.isFirstSyncDefault;
      defaults = !choice && !retryDefaults.has(name) && !!check && [...reads.values()].every(value => check(value.item));
      if (!choice && (!adapter.snapshot || defaults)) choice = 'account';
      if (!choice) return done({ state: 'needs-choice' });
      await adapter.snapshot?.(join(store.backupDir(now()), name));
    }
    const outgoing = new Set<string>();
    const updated = new Set<string>();
    const imports = new Map(journal?.imports);
    async function decide(key: string, remote: RemoteObject | null): Promise<Decision> {
      const local = locals.get(key) ?? null;
      const row = items[key];
      const remoteHash = hash(remote?.item ?? null);
      if (deleted.has(key) && !local?.hash && remoteHash && imports.get(key) === remoteHash) return { type: 'upload' };
      return reconcileItem({
        adapter, state: replica(key) && row ? { ...row, baseHash: local?.hash ?? null } : row,
        local, remote, remoteHash, firstSyncChoice: stored ? null : choice, deviceId: keys.deviceId,
        readBase: () => base(name, row, engine.hashKey), readLocal: async () => (await read(key))?.item ?? null,
      });
    }
    async function defer(row: ItemState, remote: RemoteObject, reason?: string) {
      if (reason !== undefined) Object.assign(row, { pendingRemote: remote.record, status: 'deferred', reason });
      await store.writePending(name, row.oid, remote.envelope);
      remove.delete(row.oid);
    }
    let pending = new Set([...locals.keys(), ...objects.keys()].filter(key => !isReservedKey(key)));
    for (const [key, row] of Object.entries(items)) if (!replica(key) && ['dirty', 'orphaned'].includes(row.status)) pending.add(key);
    for (let pass = 0; pass < 3 && pending.size; pass++) {
      const ops: ApplyOp[] = [];
      const plans = new Map<string, Plan>();
      for (const key of pending) {
        const remote = objects.get(key) ?? null;
        const decision = await decide(key, remote);
        const local = locals.get(key);
        const row = items[key] ??= blank(await codec.oidFor(name, key), local?.scope ?? adapter.scopeOf(key));
        const action = step(row, local, remote, decision, !!remote && held(key));
        if (action === 'upload') outgoing.add(key);
        if (!remote) continue;
        if (action === 'pending') await defer(row, remote);
        if (action === 'clear' || action === 'record') {
          await write(key, row, action === 'clear' ? null : remote.item);
          if (action === 'record') remove.add(row.oid);
        }
        if (action !== 'apply' || decision.type !== 'apply') continue;
        const expectedRevision = (await read(key))?.revision ?? null;
        const { item, then } = decision;
        if (item) ops.push({ type: 'put', key, scope: row.scope, expectedRevision, item });
        else if (expectedRevision !== null) ops.push({ type: 'delete', key, scope: row.scope, expectedRevision });
        plans.set(key, { remote, item, then });
        if (item && remote.item && expectedRevision === null && !deleted.has(key)) imports.set(key, digest(remote.item));
      }
      if (!ops.length) break;
      const log = () => store.writeJournal(name, { round: newCommitId(), phase: 'apply', keys: ops.map(op => op.key), startedAt: now(), imports: [...imports] });
      await log();
      await checkpoint('apply-journaled');
      const results = await adapter.apply(ops);
      let changedImport = false;
      for (const { key, result } of results) {
        const body = plans.get(key)?.remote.item;
        if (!body || result !== 'applied' || !imports.has(key)) continue;
        const current = digest(body);
        if (imports.get(key) !== current) { imports.set(key, current); changedImport = true; }
      }
      if (changedImport) await log();
      await checkpoint('applied');
      if (defaults && results.some(op => op.result === 'changed')) { retryDefaults.add(name); return 'retry'; }
      retryDefaults.delete(name);
      pending = new Set();
      for (const result of results) {
        const { key } = result;
        const plan = plans.get(key);
        const row = items[key];
        if (!plan || !row) continue;
        if (result.result === 'changed') pending.add(key);
        else if (result.result !== 'applied') await defer(row, plan.remote, result.reason);
        else {
          updated.add(key);
          const body = applied(row, plan, hash(plan.item), now(), result.revision, digest);
          if (plan.item) reads.set(key, { item: plan.item, revision: result.revision ?? '' });
          else reads.delete(key);
          await write(key, row, body);
          remove.add(row.oid);
          if (plan.then === 'dirty') outgoing.add(key);
        }
      }
      for (const key of pending) await refresh(key, true);
      if (pass === 2) for (const key of pending) {
        const remote = objects.get(key);
        if (remote && items[key]) await defer(items[key], remote, 'The local copy kept changing');
      }
    }
    for (const [key, scan] of scanned) {
      if (items[key] && !updated.has(key)) Object.assign(items[key], { fingerprint: scan.fingerprint || null, revision: scan.revision });
    }
    if (mode === 'full') {
      const manifest = state.cutover && state.cutover.generation > before ? state.cutover.objects : undefined;
      let count = 0;
      const current = generation();
      for (const [key, row] of Object.entries(items)) if (!isReservedKey(key) && rotate(row, current, count, manifest)) {
        count++;
        if (!replica(key)) outgoing.add(key);
      }
    }
    for (const key of outgoing) {
      const row = items[key];
      if (row && !['needs-update', 'conflict'].includes(row.status)) row.status = 'dirty';
    }
    state.cursor = pulled.cursor;
    state.rejected = [...state.rejected, ...pulled.rejected.map(entry => ({ ...entry, at: now() }))].slice(-100);
    await save(adapter, state);
    for (const oid of remove) await store.removePending(name, oid);
    await store.clearJournal(name);
    await recordedDeletes?.forget([...deleted].filter(key => {
      const row = items[key];
      return !row?.remote || row.remote.deleted || (row.localHash === null && row.baseHash === null && row.status !== 'dirty');
    }));
    restored.add(name);
    await checkpoint('pull-saved');
    const finish = () => done({ ...summary(Object.entries(items), adapters.get(name)?.titleOf, listing.skipped ?? []),
      lastSyncedAt: now(), rejected: state.rejected.map(({ oid, reason }) => ({ oid, reason })), error: null });
    if (mode === 'pull-only') return finish();
    const candidates: Outgoing[] = [];
    for (const key of outgoing) {
      const row = items[key];
      if (held(key) || row?.status !== 'dirty' || replica(key)) continue;
      const item = row.localHash === null ? null : (await read(key))?.item ?? null;
      if (!item && (!row.remote || row.remote.deleted)) row.status = 'synced';
      else candidates.push({ key, item, hash: hash(item), t: row.localT || now() });
    }
    const removed = candidates.filter(entry => !entry.item).map(entry => entry.key);
    const token = deletes(state, removed, tripsDeleteGuard, deleteSetToken, recordedDeletes);
    if (token || !candidates.length) {
      await save(adapter, state);
      return token ? done({ state: 'needs-confirmation', pendingDeletes: { token, keys: removed } }) : finish();
    }
    const { prepared, skipped } = await prepareOutgoing(adapter, codec, transport, keys.deviceId, candidates, items);
    for (const { key, reason } of skipped) if (items[key]) Object.assign(items[key], { status: 'skipped', reason });
    for (const batch of batchCommits(prepared)) {
      await store.writeJournal(name, { round: newCommitId(), phase: 'commit', keys: batch.map(entry => entry.key), startedAt: now() });
      await checkpoint('commit-journaled');
      let version;
      try {
        ({ version } = await transport.commit(name, { baseVersion: state.cursor, incarnation: keys.incarnation,
          generation: generation(), commitId: newCommitId(), items: batch.map(entry => entry.commit) }));
      } catch (error) {
        await save(adapter, state);
        if (error instanceof SyncTransportError) {
          if (error.code === 'version_conflict') return 'retry';
          if (['generation_stale', 'rotation_required'].includes(error.code)) { await keys.refresh(); return 'retry'; }
        }
        throw error;
      }
      await checkpoint('committed');
      for (const entry of batch) {
        const row = items[entry.key];
        if (!row) continue;
        const local = entry.hash === null ? null : await read(entry.key);
        row.remote = { version, q: entry.q, digest: entry.commit.digest, deleted: entry.commit.deleted,
          t: entry.t, device: keys.deviceId, generation: entry.generation };
        Object.assign(row, { pendingRemote: null, baseHash: entry.hash, status: 'synced', reason: null, conflictLocalHash: null });
        await write(entry.key, row, local?.item ?? null);
      }
      state.cursor = version;
      if (state.confirmedDeletes) state.confirmedDeletes = null;
      await save(adapter, state);
      await store.clearJournal(name);
      await checkpoint('push-saved');
    }
    return finish();
  }
  async function run(adapter: SyncAdapter, mode: RoundMode) {
    const fail = (code: string, message: string) => board.set(adapter.namespace, { state: 'error', error: { code, message, at: now() } });
    rounds++;
    try {
      for (let attempt = 0; attempt < 5; attempt++) {
        if (await round(adapter, mode) === 'done') return;
        await sleep(Math.round(100 * 2 ** attempt * (0.5 + Math.random())));
      }
      fail('version_conflict', 'Another device kept committing');
    } catch (error) {
      let code = 'failed';
      if (error instanceof SyncTransportError) code = error.code === 'incarnation_changed' ? 'incarnation-changed' : error.code;
      else if (error instanceof KeyRefreshError && error.cause instanceof AccountCoreError) code = error.cause.code;
      else if (error instanceof UnknownGenerationError || error instanceof KeyRefreshError) code = 'keys-behind';
      else if (error instanceof IncarnationChangedError) code = 'incarnation-changed';
      fail(code, error instanceof Error ? error.message : String(error));
    }
  }
  async function resolve(name: string, key: string, token: string, write?: (body: ItemBody | null) => Promise<boolean>): Promise<'gone' | 'changed' | 'resolved'> {
    const adapter = adapters.get(name);
    const state = await store.readNamespace(name);
    const row = state?.items[key];
    if (!state || row?.status !== 'conflict' || (row.pendingRemote?.digest ?? '') !== token) return 'gone';
    if (write) {
      if (!adapter) return 'gone';
      if (!await write(row.localHash === null ? null : (await adapter.read(key)).item)) return 'changed';
    }
    Object.assign(row, { status: 'dirty', reason: null, conflictLocalHash: null });
    await store.writeNamespace(name, state);
    return 'resolved';
  }
  return {
    status: () => board.snapshot(),
    drain: () => queue(async () => undefined),
    syncNamespace: (name, mode = 'full') => queue(async () => {
      const adapter = adapters.get(name);
      if (adapter) await run(adapter, mode);
    }),
    syncAll: (mode = 'full') => queue(async () => { for (const adapter of adapters.values()) await run(adapter, mode); }),
    chooseFirstSync: choice => queue(async () => {
      const engine = await load();
      const at = now();
      for (const name of ['*', ...board.namespacesIn('needs-choice')]) engine.firstSync[name] = { choice, at };
      await store.writeEngine(engine);
    }),
    async readConflict(name, key) {
      const adapter = adapters.get(name);
      const row = (await store.readNamespace(name))?.items[key];
      if (!adapter || row?.status !== 'conflict') return null;
      const original = await base(name, row, (await load()).hashKey);
      const pending = await store.readPending(name, row.oid);
      const remote = pending ? (await codec.open(name, row.oid, pending)).item : null;
      const local = row.localHash === null ? null : (await adapter.read(key)).item;
      return { base: original, local, remote, token: row.pendingRemote?.digest ?? '' };
    },
    resolveConflictWith: (...args) => queue(() => resolve(...args)),
    resolveConflict: (...args) => queue(async () => await resolve(...args) === 'resolved'),
    setRetired: (name, retired) => queue(async () => {
      const adapter = adapters.get(name);
      if (!adapter) return false;
      await writeRetired({ adapter, codec, transport, deviceId: keys.deviceId, incarnation: keys.incarnation, generation, retired, now });
      const state = retired ? { ...await store.readNamespace(name) ?? emptyNamespaceState(), retired } : emptyNamespaceState();
      await save(adapter, state);
      board.set(name, { state: retired ? 'retired' : 'idle' });
      if (!retired) await run(adapter, 'full');
      return true;
    }),
    confirmDeletes: (name, token) => queue(async () => {
      const state = await store.readNamespace(name);
      if (state) { state.confirmedDeletes = token; await store.writeNamespace(name, state); }
    }),
  };
};
