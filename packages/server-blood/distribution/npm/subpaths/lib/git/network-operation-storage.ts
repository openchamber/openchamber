import { randomUUID } from 'node:crypto';
import fs from 'node:fs/promises';
import { hostname } from 'node:os';
import { isAbsolute } from 'node:path';
import { z } from 'zod';
import { binding } from '../../native.js';
import { assertSnapshot, foreignNames, invalid, metadata, operationId, validate } from '../../git-store-schema.js';
import { isRecord } from '../shared/guards.js';
import type { JsonValue } from '../shared/json-values.js';
import { privateGitFile } from '../../git-private-file.js';
import { TERMINAL_STATES } from './network-operation-registry.js';
import type { NetworkOperationOwner, StoredNetworkRecord as Entry, StoredNetworkSnapshot as Snapshot } from './network-storage-contracts.js';
type Store = typeof import('../../../contracts/lib/git/network-operation-storage.js').createGitNetworkOperationStore;
type Entries = Record<string, Entry>;
const scrub = binding<(value: JsonValue) => JsonValue>('git.storeScrub');
const recoverRecord = binding<(record: Entry, now: number, retention: number) => Entry>('git.storeRecover');
const allowed = binding<(current: Snapshot, next: Snapshot) => boolean>('git.storeTransition');
const prune = binding<(entries: Entries, now: number, capacity: number, claim?: string) => boolean>('git.storePrune');
const conflict = () => Object.assign(new Error('Git network operation ID already exists'), { code: 'GIT_NETWORK_OPERATION_EXISTS', status: 409 });
const full = () => Object.assign(new Error('Git network operation storage capacity reached'), { code: 'GIT_NETWORK_OPERATION_CAPACITY', status: 503 });
const document = z.strictObject({ version: z.literal(1), records: z.record(operationId, z.json()) });
const change = z.strictObject({ snapshot: z.json(), remotePublicationStarted: z.boolean().optional(), localIntegrationStarted: z.boolean().optional() });
const safeSnapshot = (input: JsonValue) => {
  const result = scrub(input);
  assertSnapshot(result);
  return result;
};
export const createGitNetworkOperationStore: Store = ({
  filePath = '', fsImpl: io = fs, now = Date.now, maxRecords = 256, terminalRetentionMs: retention = 3600000,
  maxBytes = 2097152, lockWaitMs = 2000,
} = {}) => {
  if (!isAbsolute(filePath || '') || !(now instanceof Function) || !Number.isSafeInteger(maxRecords) || maxRecords < 1 ||
    !Number.isSafeInteger(retention) || retention < 0 || !Number.isSafeInteger(maxBytes) || maxBytes < 1024) {
    throw new TypeError('Git network operation store options are invalid');
  }
  const owner = Object.freeze({ pid: process.pid, host: hostname(), instance: randomUUID() });
  let reported = new Set<string>();
  const file = privateGitFile(filePath, io, lockWaitMs, invalid, maxBytes);
  const { locked } = file;
  function alive(other?: NetworkOperationOwner) {
    if (!other) return false;
    if (owner.instance === other.instance) return true;
    if (owner.host !== other.host || owner.pid === other.pid) return false;
    try { process.kill(other.pid, 0); return true; }
    catch (error) { return isRecord(error) && error.code === 'EPERM'; }
  }
  async function load(): Promise<Entries> {
    const entries: Entries = Object.create(null);
    return file.load(entries, data => {
      const { records } = document.parse(JSON.parse(data));
      if (Object.keys(records).length > maxRecords) throw invalid();
      const foreign = new Map<string, string>();
      for (const [key, record] of Object.entries(records)) {
        validate(record, key, true);
        entries[key] = record;
        const names = foreignNames(record.snapshot);
        if (names) foreign.set(key, names);
      }
      for (const [key, names] of foreign) {
        if (!reported.has(key)) console.warn(`[git] operation record ${key} is kept verbatim; this build does not know its ${names}`);
      }
      reported = new Set(foreign.keys());
      return entries;
    }, error => 'code' in error && error.code === 'GIT_NETWORK_OPERATION_STORAGE_INVALID' ? error : invalid(error));
  }
  async function save(records: Entries) {
    for (const [key, entry] of Object.entries(records)) validate(entry, key, true);
    const data = `${JSON.stringify({ version: 1, records }, null, 2)}\n`;
    if (Buffer.byteLength(data) > maxBytes) throw full();
    await file.save(data);
  }
  function build(snapshot: Snapshot, at: number, current?: Entry, publish = false, integrate = false) {
    const { state, operationId, runtimeIdentity, completedSteps } = snapshot;
    const finishedAt = TERMINAL_STATES.has(state) ? at : null;
    const record = {
      operationId, runtimeIdentity, ...metadata(snapshot), snapshot, state, completedSteps, createdAt: current?.createdAt ?? at,
      startedAt: current?.startedAt ?? (state === 'running' ? at : null), finishedAt,
      expiresAt: finishedAt !== null && state !== 'outcome-unknown' ? at + retention : null,
      remotePublicationStarted: current?.remotePublicationStarted || publish,
      localIntegrationStarted: current?.localIntegrationStarted || integrate,
      ...current ? current.owner && { owner: current.owner } : { owner },
    };
    validate(record, operationId);
    return record;
  }
  const store: ReturnType<Store> = {
    claim: input => locked(async () => {
      const at = now();
      const entry = build(safeSnapshot(input), at);
      if (entry.state !== 'planned') throw invalid();
      const records = await load();
      prune(records, at, maxRecords, entry.operationId);
      if (records[entry.operationId]) throw conflict();
      if (Object.keys(records).length >= maxRecords) throw full();
      records[entry.operationId] = entry;
      await save(records);
      return entry.snapshot;
    }),
    update: (key, input) => locked(async () => {
      const parsed = change.safeParse(input);
      if (!operationId.safeParse(key).success || !parsed.success) throw invalid();
      const records = await load();
      const current = records[key];
      if (!current) throw Object.assign(new Error('Git network operation was not found'), { code: 'GIT_NETWORK_OPERATION_NOT_FOUND' });
      const { snapshot, remotePublicationStarted, localIntegrationStarted } = parsed.data;
      if (TERMINAL_STATES.has(current.state)) {
        if (JSON.stringify(current.snapshot) !== JSON.stringify(scrub(snapshot))) throw conflict();
        return current.snapshot;
      }
      const next = build(safeSnapshot(snapshot), now(), current, remotePublicationStarted, localIntegrationStarted);
      if (!allowed(current.snapshot, next.snapshot)) throw conflict();
      records[key] = next;
      await save(records);
      return next.snapshot;
    }),
    recover: () => locked(async () => {
      const records = await load();
      const at = now();
      let dirty = false;
      for (const entry of Object.values(records)) {
        if (TERMINAL_STATES.has(entry.state) || alive(entry.owner)) continue;
        recoverRecord(entry, at, retention);
        dirty = true;
      }
      if (prune(records, at, Infinity) || dirty) await save(records);
      return Object.values(records).map(entry => entry.snapshot);
    }),
    read: key => locked(async () => {
      if (!operationId.safeParse(key).success) throw invalid();
      const records = await load();
      if (prune(records, now(), Infinity)) await save(records);
      return records[key]?.snapshot ?? null;
    }),
  };
  return Object.freeze(store);
};
