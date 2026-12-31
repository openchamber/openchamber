import fs from 'node:fs/promises';
import { binding } from '../../native.js';
import { forgeStore } from '../../forge-store.js';
import type { JsonValue } from '../shared/json-values.js';
import { SOURCE_CONTROL_MUTATION_KINDS } from './mutation-storage.js';
import type { AuditRecord } from '../../../contracts/lib/source-control/audit-storage.js';
export type * from '../../../contracts/lib/source-control/audit-storage.js';
type Api = typeof import('../../../contracts/lib/source-control/audit-storage.js');
type Create = Api['createSourceControlAuditStore'];
type Store = ReturnType<Create>;
type Results = { [K in keyof Store]: Awaited<ReturnType<Store[K]>> };
const order = (a: AuditRecord, b: AuditRecord) => a.plannedAt - b.plannedAt || a.id.localeCompare(b.id);
const oldest = (a: AuditRecord, b: AuditRecord) => Number(a.finishedAt) - Number(b.finishedAt) || a.id.localeCompare(b.id);
type Foreign = { [id: string]: string };
type Hooks = { limit: number; ttl: number; now: () => number; order: typeof order; oldest: typeof oldest;
  kinds: readonly string[]; report: (rows: Foreign) => void };
export const providerTargetKind = binding<Api['providerTargetKind']>('forges.auditKind');
const input = binding<(mode: string, hooks: Hooks, ...args: unknown[]) =>
  { candidate: AuditRecord; time: number } | string | undefined>('forges.auditInput');
const apply = binding<<M extends keyof Store>(mode: M, hooks: Hooks, snapshot: JsonValue, ...args: unknown[]) =>
  { save: boolean; value: Results[M] }>('forges.auditApply');
export const createSourceControlAuditStore: Create = ({ filePath = '', fsImpl = fs, lockWaitMs = 2000, now = Date.now,
  maxRecords = 1000, terminalTtlMs = 2592000000 } = {}) => {
  let reported = new Set<string>();
  const report = (rows: Foreign) => {
    for (const [id, names] of Object.entries(rows)) {
      if (!reported.has(id)) console.warn(`[source-control] audit record ${id} is kept verbatim; this build does not know its ${names}`);
    }
    reported = new Set(Object.keys(rows));
  };
  const hooks = { limit: maxRecords, ttl: terminalTtlMs, now, order, oldest, kinds: SOURCE_CONTROL_MUTATION_KINDS, report };
  input('options', hooks, filePath, now instanceof Function);
  const file = forgeStore(filePath, fsImpl, lockWaitMs);
  function run<M extends keyof Store>(mode: M, ...args: Parameters<Store[M]>) {
    return file.transaction<Results[M]>(async () => {
      const request = input(mode, hooks, ...args);
      const state = await file.read(() => ({ version: 1, records: {} }));
      const result = apply(mode, hooks, state, request, ...args.slice(1));
      if (result.save) await file.save(state);
      return result.value;
    });
  }
  return Object.freeze<Store>({
    plan: record => run('plan', record),
    start: id => run('start', id),
    finish: (id, result) => run('finish', id, result),
    read: id => run('read', id),
    list: () => run('list'),
  });
};
