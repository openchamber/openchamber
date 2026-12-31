import { binding } from '../../native.js';
import { hasExactKeys, isPlainObject } from '../shared/guards.js';
import { isProviderId } from '../source-control/provider-id.js';
import { isGitString } from './input-guards.js';
import type { GitProcess } from '../git-process/index.js';
import type { JsonValue } from '../shared/json-values.js';
import type { ExecutionPlan, Completion } from './network-execution-contracts.js';
import type { StoredNetworkSnapshot } from './network-storage-contracts.js';
import type {
  RegistryControls, RegistryCompletion, RegistryPublicPlan, RegistrySnapshot,
} from '../../../contracts/lib/git/network-operation-registry.js';
export type * from '../../../contracts/lib/git/network-operation-registry.js';
type API = typeof import('../../../contracts/lib/git/network-operation-registry.js');
type Registry = ReturnType<API['createNetworkOperationRegistry']>;
type Entry = {
  publicPlan: RegistryPublicPlan;
  internalPlan?: ExecutionPlan;
  createdAt: number;
  finishedAt?: number;
  state: string;
  recovered?: boolean;
  transport?: JsonValue;
  actors: Map<string, JsonValue>;
  completedSteps: string[];
  completion?: Omit<RegistryCompletion, 'state'>;
  cancellationRequested: boolean;
  integrationStarted?: boolean;
  transferStarted: Set<string>;
  children: Set<GitProcess>;
  listeners: Set<() => void>;
};
export const TERMINAL_STATES = new Set(['succeeded', 'partial', 'conflicted', 'failed', 'cancelled', 'outcome-unknown']);
export const OPERATION_STEPS = new Set(['validated', 'authenticated', 'transferred', 'updated-local-repository', 'checked-out', 'cleaned-up']);
export const ERROR_CODES = new Set([
  'INVALID_REQUEST', 'NOT_FOUND', 'STALE_REPOSITORY', 'STALE_BINDING', 'STALE_CONFIG', 'REMOTE_CHANGED',
  'AUTHENTICATION_REQUIRED', 'AUTHENTICATION_FAILED', 'TRANSPORT_FAILED', 'CONFLICT', 'CANCELLED', 'TIMEOUT',
  'OUTCOME_UNKNOWN', 'RUNTIME_UNSUPPORTED', 'UNKNOWN', 'GIT_LFS_CLIENT_MISSING', 'CHECKOUT_TOO_LARGE', 'SUBMODULE_SOURCE_LOCAL', 'LFS_SOURCE_LOCAL',
]);
export const FAILURE_ERROR_CODES = new Set([
  'INVALID_REQUEST', 'AUTHENTICATION_REQUIRED', 'AUTHENTICATION_FAILED', 'TRANSPORT_FAILED',
  'RUNTIME_UNSUPPORTED', 'GIT_LFS_CLIENT_MISSING', 'CHECKOUT_TOO_LARGE', 'UNKNOWN',
]);
export const STATE_ERROR_CODES: API['STATE_ERROR_CODES'] = Object.freeze({
  partial: FAILURE_ERROR_CODES,
  conflicted: new Set(['STALE_REPOSITORY', 'STALE_BINDING', 'STALE_CONFIG', 'REMOTE_CHANGED', 'CONFLICT']),
  failed: FAILURE_ERROR_CODES, cancelled: new Set(['CANCELLED', 'TIMEOUT']), 'outcome-unknown': new Set(['OUTCOME_UNKNOWN']),
});
export const HYDRATION_STATUSES = new Set([
  'succeeded', 'authorization-required', 'invalid', 'client-missing', 'failed', 'cancelled', 'not-needed',
]);
export const expectedHydrationStatus = binding<API['expectedHydrationStatus']>('git.hydrationStatus');
export const isRelativeCheckoutPath = binding<API['isRelativeCheckoutPath']>('git.checkoutPath');
const component = (part: string) => !!part && part !== '.' && part !== '..';
export const isSafeDisplayEndpoint: API['isSafeDisplayEndpoint'] = (value): value is string => {
  if (!isGitString(value) || !value || value.length > 4096 || value.trim() !== value || /[\0\r\n]/.test(value)) return false;
  if (!value.includes('://')) {
    const path = /^(?:[A-Za-z0-9._-]+@)?[A-Za-z0-9](?:[A-Za-z0-9._-]*[A-Za-z0-9])?:([^\s:\\]+)$/.exec(value)?.[1];
    return !!path && !/[?#]/.test(value) && !path.startsWith('-') && path.split('/').every(component);
  }
  try {
    const url = new URL(value);
    const path = decodeURIComponent(url.pathname);
    return ['https:', 'ssh:'].includes(url.protocol) && !url.username && !url.password && !url.search && !url.hash &&
      !!url.hostname && !!url.pathname && url.pathname !== '/' && /^[\x20-\x5b\x5d-\x7e\u0080-\uffff]*$/.test(path) &&
      path.split('/').slice(1).every(component);
  } catch { return false; }
};
const freeze = binding<(<T>(value: T, recurse: API['cloneAndFreeze']) => T)>('git.frozen');
export function cloneAndFreeze<T>(value: T): T { return freeze(value, cloneAndFreeze); }
const vocabulary = { ERROR_CODES, TERMINAL_STATES, STATE_ERROR_CODES, HYDRATION_STATUSES, isSafeDisplayEndpoint };
const valid = binding<(value: Completion | RegistryCompletion | void, keys: typeof vocabulary) => value is RegistryCompletion>('git.validCompletion');
const actor = binding<(value: JsonValue, check: typeof isProviderId) => JsonValue>('git.registryActor');
const transport = binding<(entry: Entry, value: JsonValue, role?: string) => JsonValue>('git.registryTransport');
const interruption = binding<(entry: Entry, reason: 'cancel' | 'expired' | 'thrown' | 'invalid' | 'durability') => RegistryCompletion>('git.registryInterruption');
const marker = binding<(role: string, operation?: string) => string>('git.registryMarker');
const prune = binding<(entries: Map<string, Entry>, starts: Map<string, Promise<RegistrySnapshot>>, terminal: Set<string>,
  capacity: boolean, durable: boolean, cutoff: number, expiry: number, expire: (id: string, entry: Entry) => void) => number>('git.registryCleanup');
const failure = (code: string, message: string) => Object.assign(new Error(message), { code });
const invalid = (message: string) => failure('INVALID_GIT_NETWORK_OPERATION', message);
const terminal = () => failure('GIT_NETWORK_OPERATION_TERMINAL', 'Git network operation is already terminal');
const missing = () => failure('GIT_NETWORK_OPERATION_NOT_FOUND', 'Git network operation was not found');
function requireId(id: string) {
  if (!isGitString(id) || !id) throw invalid('operationId is required');
  return id;
}
function snapshot(entry: Entry): RegistrySnapshot {
  return cloneAndFreeze({ ...entry.publicPlan, transport: entry.transport ?? entry.publicPlan.transport,
    state: entry.state, completedSteps: entry.completedSteps, ...entry.completion });
}
function completionData({ error, stepResults, hydration }: RegistryCompletion) {
  const data: Omit<RegistryCompletion, 'state'> = {};
  if (error !== undefined) data.error = error;
  if (stepResults !== undefined) data.stepResults = stepResults;
  if (hydration !== undefined) data.hydration = hydration;
  return cloneAndFreeze(data);
}
function notify<T>(callbacks: Set<T>, invoke: (item: T) => void) {
  for (const item of callbacks) {
    try { invoke(item); } catch { continue; }
  }
  callbacks.clear();
}
export const createNetworkOperationRegistry: API['createNetworkOperationRegistry'] = ({
  maxEntries = 256, terminalRetentionMs = 3600000, plannedRetentionMs = 900000, now = Date.now, cancelChild = (child: GitProcess) => child.kill(), store,
} = {}) => {
  if (!Number.isInteger(maxEntries) || maxEntries < 1 || !Number.isFinite(terminalRetentionMs) || terminalRetentionMs < 0 ||
      !Number.isFinite(plannedRetentionMs) || plannedRetentionMs < 1 || !(now instanceof Function) || !(cancelChild instanceof Function) ||
      (store !== undefined && ![store.claim, store.update, store.recover, store.read].every(fn => fn instanceof Function))) {
    throw new TypeError('Git network operation registry options are invalid');
  }
  const entries = new Map<string, Entry>();
  const starts = new Map<string, Promise<RegistrySnapshot>>();
  function create(publicPlan: RegistryPublicPlan): Entry {
    return { publicPlan: cloneAndFreeze(publicPlan), createdAt: now(), state: 'planned', actors: new Map(), completedSteps: [],
      cancellationRequested: false, transferStarted: new Set(), children: new Set(), listeners: new Set() };
  }
  function restore(value: StoredNetworkSnapshot) {
    const { state, completedSteps, error: _error, stepResults: _steps, hydration: _hydration, ...plan } = value;
    const entry = create(plan);
    entry.state = state;
    entry.completedSteps = [...completedSteps];
    entry.recovered = true;
    entry.integrationStarted = false;
    entry.finishedAt = now();
    entry.transport = value.transport;
    entry.completion = completionData(value);
    entries.set(value.operationId, entry);
    return entry;
  }
  let recovery: Promise<void> | undefined;
  function ready() {
    if (store) recovery ??= Promise.resolve(store.recover()).then(rows => {
      for (const row of rows) if (!entries.has(row.operationId)) restore(row);
    });
    return recovery;
  }
  function expire(id: string, entry: Entry) {
    try { void Promise.resolve(finish(id, interruption(entry, 'expired'))).catch(() => undefined); }
    catch { return; }
  }
  const cleanup = (capacity = false) => prune(entries, starts, TERMINAL_STATES, capacity, !!store,
    capacity ? 0 : now() - terminalRetentionMs, capacity ? 0 : now() - plannedRetentionMs, expire);
  function lookup(id: string) {
    cleanup();
    const entry = entries.get(requireId(id));
    if (!entry) throw missing();
    return entry;
  }
  async function save(entry: Entry, value: RegistrySnapshot) {
    if (!store) return value;
    return store.update(entry.publicPlan.operationId, { snapshot: value,
      remotePublicationStarted: entry.transferStarted.has('publication') || entry.transferStarted.has('push'),
      localIntegrationStarted: entry.integrationStarted });
  }
  function commit(entry: Entry, state: string, data: Entry['completion']) {
    entry.state = state;
    entry.finishedAt = now();
    entry.children.clear();
    if (data) entry.completion = data;
    return snapshot(entry);
  }
  async function blocked(entry: Entry) {
    const result = interruption(entry, 'durability');
    const value = commit(entry, result.state, completionData(result));
    await save(entry, value).catch(() => undefined);
    return value;
  }
  const finish: Registry['finish'] = (id, result) => {
    const code = 'INVALID_GIT_NETWORK_OPERATION_COMPLETION';
    if (!valid(result, vocabulary)) throw failure(code, 'Git network operation completion is invalid');
    const entry = lookup(id);
    if ((entry.publicPlan.target?.operation === 'sync') !== (result.stepResults !== undefined)) {
      throw failure(code, 'Git sync operation step results are invalid');
    }
    if (TERMINAL_STATES.has(entry.state)) {
      if (result.state !== entry.state) throw terminal();
      return snapshot(entry);
    }
    notify(entry.children, cancelChild);
    const data = completionData(result);
    const apply = () => commit(entry, result.state, data);
    if (!store) return apply();
    return save(entry, cloneAndFreeze({ ...snapshot(entry), state: result.state, ...data })).then(apply, () => blocked(entry));
  };
  function register({ internalPlan, publicPlan }: Parameters<Registry['register']>[0]) {
    const id = requireId(internalPlan.operationId);
    if (publicPlan.operationId !== id) throw invalid('Git network operation plan IDs do not match');
    cleanup();
    if (entries.has(id)) throw failure('GIT_NETWORK_OPERATION_EXISTS', 'Git network operation already exists');
    while (entries.size >= maxEntries) {
      if (!cleanup(true)) throw failure('GIT_NETWORK_OPERATION_CAPACITY', 'Git network operation capacity reached');
    }
    const entry = create(publicPlan);
    entry.internalPlan = cloneAndFreeze(internalPlan);
    entries.set(id, entry);
    return snapshot(entry);
  }
  function claim(plans: Parameters<Registry['register']>[0]) {
    if (!isPlainObject(plans) || !hasExactKeys(plans, ['internalPlan', 'publicPlan']) ||
      !isPlainObject(plans.internalPlan) || !isPlainObject(plans.publicPlan)) throw invalid('Git network operation plans are invalid');
    return register(plans);
  }
  function cancel(id: string) {
    const entry = lookup(id);
    if (TERMINAL_STATES.has(entry.state) || entry.cancellationRequested) return snapshot(entry);
    entry.cancellationRequested = true;
    notify(entry.listeners, listener => listener());
    notify(entry.children, cancelChild);
    return entry.state === 'planned' ? finish(id, interruption(entry, 'cancel')) : snapshot(entry);
  }
  async function progressFailure(entry: Entry, phase: string): Promise<never> {
    await blocked(entry);
    throw failure('GIT_NETWORK_OPERATION_DURABILITY_FAILED', `Git ${phase} could not be saved`);
  }
  function controls(id: string, entry: Entry): RegistryControls {
    const roleKey = (role: string) => marker(role, entry.internalPlan?.target?.operation);
    return Object.freeze<RegistryControls>({
      isCancellationRequested: () => entry.cancellationRequested,
      attachChild(child, { allowAfterCancellation = false } = {}) {
        const owner = lookup(id);
        if (owner.state !== 'running' || !(child?.kill instanceof Function)) {
          throw failure('INVALID_GIT_NETWORK_OPERATION_CHILD', 'Git network operation child is invalid');
        }
        owner.children.add(child);
        if (owner.cancellationRequested && !allowAfterCancellation) {
          notify(new Set([child]), cancelChild);
          owner.children.delete(child);
        }
        return owner.cancellationRequested;
      },
      detachChild(child) { lookup(id).children.delete(child); },
      onCancellationRequested(listener) {
        if (!(listener instanceof Function)) throw invalid('Cancellation listener is invalid');
        if (entry.cancellationRequested) listener();
        else entry.listeners.add(listener);
        return () => entry.listeners.delete(listener);
      },
      markTransferStarted(role = 'operation') {
        const key = roleKey(role);
        if (entry.transferStarted.has(key)) return store ? Promise.resolve() : undefined;
        entry.transferStarted.add(key);
        return store ? save(entry, snapshot(entry)).catch(() => progressFailure(entry, 'transfer state')) : undefined;
      },
      hasTransferStarted: (role = 'operation') => entry.transferStarted.has(roleKey(role)),
      markIntegrationStarted() {
        if (entry.integrationStarted) return store ? Promise.resolve() : undefined;
        entry.integrationStarted = true;
        return store ? save(entry, snapshot(entry)).catch(() => progressFailure(entry, 'integration state')) : undefined;
      },
      markStepCompleted(step) {
        const owner = lookup(id);
        if (TERMINAL_STATES.has(owner.state)) throw terminal();
        if (!OPERATION_STEPS.has(step)) throw failure('INVALID_GIT_NETWORK_OPERATION_STEP', 'Git network operation step is invalid');
        if (owner.completedSteps.includes(step)) return store ? Promise.resolve(snapshot(owner)) : snapshot(owner);
        const apply = () => { owner.completedSteps.push(step); return snapshot(owner); };
        if (!store) return apply();
        return save(owner, cloneAndFreeze({ ...snapshot(owner), completedSteps: [...owner.completedSteps, step] })).then(apply, () => {
          owner.completedSteps.push(step);
          return progressFailure(owner, 'operation progress');
        });
      },
      updateTransportMetadata(metadata, role) {
        const owner = lookup(id);
        if (owner.state !== 'running') throw failure('GIT_NETWORK_OPERATION_TERMINAL', 'Git network operation is not authenticating');
        const parsed = actor(metadata, isProviderId);
        if (!parsed) throw invalid('Git transport metadata is invalid');
        if (role !== undefined && role !== 'fetch' && role !== 'push') throw invalid('Git transport role is invalid');
        const key = role ?? 'operation';
        const previous = owner.actors.get(key);
        if (previous && JSON.stringify(previous) !== JSON.stringify(parsed)) throw invalid('Git transport metadata is already set');
        owner.actors.set(key, cloneAndFreeze(parsed));
        owner.transport = cloneAndFreeze(transport(owner, parsed, role));
      },
    });
  }
  const run: Registry['start'] = async (id, execute) => {
    if (store) await ready();
    const entry = lookup(id);
    if (entry.state !== 'planned' || entry.recovered || entry.cancellationRequested || !(execute instanceof Function)) {
      throw failure('GIT_NETWORK_OPERATION_NOT_STARTABLE', 'Git network operation cannot start');
    }
    if (store) {
      try { await save(entry, cloneAndFreeze({ ...snapshot(entry), state: 'running' })); }
      catch { return blocked(entry); }
    }
    entry.state = 'running';
    const hooks = controls(id, entry);
    const complete = async (result: RegistryCompletion) => {
      if (!TERMINAL_STATES.has(entry.state)) await finish(id, result);
      return snapshot(entry);
    };
    return Promise.resolve().then(() => execute(entry.internalPlan!, hooks)).then(result => {
      if (TERMINAL_STATES.has(entry.state)) return snapshot(entry);
      if (valid(result, vocabulary)) return complete(result);
      if (result === undefined && !entry.cancellationRequested) return complete({ state: 'succeeded' });
      return complete(interruption(entry, 'invalid'));
    }, () => complete(interruption(entry, 'thrown')));
  };
  return {
    register(plans) {
      if (!store) return claim(plans);
      return Promise.resolve(ready()).then(async () => {
        const value = claim(plans);
        try { await store.claim(value); return value; }
        catch (error) { entries.delete(value.operationId); throw error; }
      });
    },
    start(id, execute) {
      const current = starts.get(requireId(id));
      if (current) return current;
      const pending = run(id, execute);
      starts.set(id, pending);
      void pending.catch(() => undefined);
      return pending;
    },
    cancel: id => store ? Promise.resolve(ready()).then(() => cancel(id)) : cancel(id),
    finish,
    get(id) {
      if (!store) return snapshot(lookup(id));
      return Promise.resolve(ready()).then(async () => {
        cleanup();
        const local = entries.get(requireId(id));
        if (local) return snapshot(local);
        const row = await store.read(id);
        if (!row) throw missing();
        return snapshot(restore(row));
      });
    },
    getInternalPlan: id => lookup(id).internalPlan,
    isCancellationRequested: id => lookup(id).cancellationRequested,
    cleanup() {
      const count = cleanup();
      return store ? Promise.resolve(ready()).then(() => count) : count;
    },
  };
};
