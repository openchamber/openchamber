import { createHash } from 'node:crypto';
import { binding } from '../../native.js';
import type { AuditPlan } from '../../../contracts/lib/source-control/audit-storage.js';
import type { MutationExecution } from '../../../contracts/lib/source-control/mutation-executor.js';
import type { MutationRecord, MutationCompletionInput } from '../../../contracts/lib/source-control/mutation-storage.js';

export type { MutationExecution };
type Contract = typeof import('../../../contracts/lib/source-control/mutation-executor.js');
type Options = Parameters<Contract['createMutationExecutor']>[0];
type Result = { record: MutationRecord; replayed: boolean };
type Canonical = (input: unknown, seen: Set<object>, recurse: Canonical) => string;
const canonical = binding<Canonical>('git.canonical');
const receipt = binding<Contract['mutationReceipt']>('git.receipt');
const verified = binding<(account: unknown) => account is string>('git.verifiedActor');
const target = binding<(record: MutationRecord) => AuditPlan['target']>('git.auditTarget');
const failed = binding<(error: unknown) => MutationCompletionInput['result']>('git.failureResult');
const replay = binding<(record: MutationRecord | null, state: string) => Result>('git.replay');
const terminal = (state: string): state is MutationCompletionInput['state'] =>
  state === 'succeeded' || state === 'failed' || state === 'outcome-unknown';
const plain = (value: unknown) => value === Object(value) &&
  (Object.getPrototypeOf(value) === Object.prototype || Object.getPrototypeOf(value) === null);

export function digestMutationInput(value: unknown) {
  let encoded;
  try { encoded = canonical(value, new Set(), canonical); }
  catch { throw new TypeError('Mutation input contains an unsupported value'); }
  return createHash('sha256').update(encoded).digest('hex');
}
export const mutationReceipt: Contract['mutationReceipt'] = (record, replayed, providerAccountId) => {
  if (!verified(providerAccountId)) throw new TypeError('Mutation receipt requires a verified provider account ID');
  return receipt(record, replayed, providerAccountId);
};

export function createMutationExecutor({ store, auditStore, runtimeIdentity }: Options) {
  if (!store || ![store.claim, store.complete, store.withExecutionLock, store.read].every(fn => fn instanceof Function)) {
    throw new TypeError('Mutation executor requires a store');
  }
  const invalidAudit = 'Mutation executor audit dependencies are invalid';
  if ((auditStore || runtimeIdentity) && (!auditStore || !plain(runtimeIdentity) ||
      ![auditStore.plan, auditStore.start, auditStore.finish, auditStore.read].every(fn => fn instanceof Function))) {
    throw new TypeError(invalidAudit);
  }
  const pending = new Map<string, { digest: string; promise: Promise<Result> }>();
  const auditError = 'Mutation executor requires a verified provider account ID for audit';
  const finish = async (record: MutationRecord, step: string) => {
    const errorCode = record.state === 'failed' ? record.result?.failureCode ?? 'SOURCE_CONTROL_MUTATION_FAILED'
      : record.state === 'outcome-unknown' ? 'SOURCE_CONTROL_MUTATION_OUTCOME_UNKNOWN' : null;
    await auditStore?.finish(`provider:${record.key}`, { state: record.state, errorCode, steps: [step] });
  };
  async function complete(record: MutationRecord, outcome: MutationCompletionInput, step: string) {
    let updated;
    try { updated = await store.complete(record.key, record.inputDigest, outcome); }
    catch (error) {
      if (error && typeof error === 'object' && 'code' in error && error.code != null) {
        if (typeof error.code !== 'string') throw new TypeError('error?.code?.startsWith is not a function');
        if (error.code.startsWith('SOURCE_CONTROL_LOCK_')) {
          if ('message' in error) error.message += ' Provider outcome could not be recorded. Use the same idempotency key for reconciliation; do not submit a new mutation.';
          throw error;
        }
      }
      return replay(record, 'outcome-unknown').record;
    }
    await finish(updated, step);
    return updated;
  }
  async function run({ record: input, perform, providerAccountId, reconcile, classifyError }: MutationExecution): Promise<Result> {
    const { status, record } = await store.claim(input);
    if (status === 'conflict') return replay(null, 'conflict');
    let audit;
    const id = `provider:${record.key}`;
    if (auditStore) {
      if (!verified(providerAccountId)) throw new TypeError(auditError);
      const runtime = (await auditStore.read(id))?.runtime ?? runtimeIdentity;
      if (!runtime) throw new TypeError(invalidAudit);
      audit = await auditStore.plan({ id, initiator: 'user', executorKind: 'provider-api', runtime,
        repositoryId: record.target.repositoryId, providerAccountId, transportReference: null, target: target(record) });
    }
    const request = 'provider-request';
    if (status === 'existing' && record.state !== 'running') {
      if (!terminal(record.state)) return replay(null, 'conflict');
      if (auditStore && audit?.record && ['planned', 'running'].includes(audit.record.state)) {
        await auditStore.start(id);
        await finish(record, request);
      }
      return replay(record, record.state);
    }
    await auditStore?.start(id);
    if (status === 'existing') {
      let action: MutationCompletionInput = { state: 'outcome-unknown' };
      let agreed = false;
      try {
        const answer = reconcile instanceof Function ? await reconcile(record) : undefined;
        if (answer && plain(answer) && terminal(answer.state)) {
          action = { state: answer.state };
          if (answer.result !== undefined) action.result = answer.result;
          agreed = true;
        }
      } catch { action = { state: 'outcome-unknown' }; }
      const updated = await complete(record, action, 'provider-reconciliation');
      return replay(updated, agreed ? updated.state : 'outcome-unknown');
    }
    let result;
    try { result = await perform(record); }
    catch (error) {
      let known = !classifyError;
      if (classifyError) {
        try { known = await classifyError(error) === 'failed'; } catch { known = false; }
      }
      if (!known) {
        await complete(record, { state: 'outcome-unknown' }, request);
        return replay(record, 'outcome-unknown');
      }
      const failure = failed(error);
      await complete(record, failure ? { state: 'failed', result: failure } : { state: 'failed' }, request);
      throw error;
    }
    return { record: await complete(record, { state: 'succeeded', result }, request), replayed: false };
  }
  return {
    read: (key: string) => store.read(key),
    execute(input: MutationExecution) {
      if (auditStore && !verified(input.providerAccountId)) return Promise.reject(new TypeError(auditError));
      const { key, inputDigest } = input.record;
      const active = pending.get(key);
      if (active) {
        if (active.digest !== inputDigest) return Promise.resolve().then(() => replay(null, 'conflict'));
        return active.promise.then(({ record }) => ({ record, replayed: true }));
      }
      const promise = store.withExecutionLock(key, () => run(input));
      pending.set(key, { digest: inputDigest, promise });
      return promise.finally(() => {
        if (pending.get(key)?.promise === promise) pending.delete(key);
      });
    },
  };
}
