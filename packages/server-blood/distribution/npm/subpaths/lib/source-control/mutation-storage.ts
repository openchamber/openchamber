import { createHash } from 'node:crypto';
import fs from 'node:fs/promises';
import { binding } from '../../native.js';
import { forgeStore } from '../../forge-store.js';
import type { JsonValue } from '../shared/json-values.js';
import { withSourceControlFileLock } from './file-lock.js';
import { allowsTopLevelProjects } from './project-path.js';
import { sourceControlProviderDescriptors } from './provider-descriptors.js';
import type { MutationRecord } from '../../../contracts/lib/source-control/mutation-storage.js';
export type * from '../../../contracts/lib/source-control/mutation-storage.js';
type Create = typeof import('../../../contracts/lib/source-control/mutation-storage.js').createMutationStore;
type Store = ReturnType<Create>;
type Mode = Exclude<keyof Store, 'withExecutionLock'>;
type Results = { [K in Mode]: Awaited<ReturnType<Store[K]>> };
const order = (a: MutationRecord, b: MutationRecord) => a.startedAt - b.startedAt || a.key.localeCompare(b.key);
const oldest = (a: MutationRecord, b: MutationRecord) => a.updatedAt - b.updatedAt || order(a, b);
const topLevel = (provider: string) => allowsTopLevelProjects(sourceControlProviderDescriptors.get(provider));
export const SOURCE_CONTROL_MUTATION_KINDS = binding<() => readonly string[]>('forges.mutationKinds')();
type Hooks = { limit: number; ttl: number; now: () => number; order: typeof order; oldest: typeof oldest;
  topLevel: typeof topLevel; kinds: readonly string[] };
const validate = binding<(mode: string, hooks: Hooks, ...input: unknown[]) => MutationRecord | string | undefined>('forges.mutationValidate');
const apply = binding<<M extends Mode>(mode: M, hooks: Hooks, snapshot: JsonValue, ...input: unknown[]) =>
  { save: boolean; value: Results[M] }>('forges.mutationApply');
export const createMutationStore: Create = ({ filePath, fsImpl = fs, lockWaitMs = 2000, now = Date.now,
  maxRecords = 500, terminalTtlMs = 604800000 }) => {
  const hooks = { limit: maxRecords, ttl: terminalTtlMs, now, order, oldest, topLevel, kinds: SOURCE_CONTROL_MUTATION_KINDS };
  validate('options', hooks, filePath, Object.prototype.toString.call(now) === '[object Function]');
  const store = forgeStore(filePath, fsImpl, lockWaitMs);
  function run<M extends Mode>(mode: M, ...args: Parameters<Store[M]>) {
    return store.transaction<Results[M]>(async () => {
      const input = mode === 'list' ? undefined : validate(mode, hooks, ...args);
      const state = await store.read(() => ({ version: 1, records: {} }));
      const reply = apply(mode, hooks, state, input, ...args.slice(1));
      if (reply.save) await store.save(state);
      return reply.value;
    });
  }
  return {
    claim: record => run('claim', record),
    complete: (key, digest, completion) => run('complete', key, digest, completion),
    read: key => run('read', key),
    list: () => run('list'),
    withExecutionLock(key, operation) {
      validate('read', hooks, key);
      const digest = createHash('sha256').update(key).digest('hex');
      return withSourceControlFileLock(`${filePath}.execution-${digest}.lock`, operation, { fsImpl, waitMs: lockWaitMs });
    },
  };
};
