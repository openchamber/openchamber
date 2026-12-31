import { binding } from './native.js';
import { account, enabled, failure, fields, resourceFailure, send, unsupported, type Implementation, type Mount } from './forge-http.js';
import { assertMutationContextObject } from './lib/source-control/binding-input.js';
import { classifyMutationError } from './lib/source-control/mutation-classification.js';
import { mutationReceipt } from './lib/source-control/mutation-executor.js';
import { MUTATION_ROUTES } from './lib/source-control/mutation-routes.js';
import { isProviderUserId } from './lib/source-control/provider-id.js';
import type { AccountIdentity, ProviderMutationContext } from './lib/source-control/provider-contract.js';
import type { MutationRecord } from './lib/source-control/mutation-storage.js';
import type { SourceControlJson } from '@openchamber/sdk';

type Mutations = NonNullable<Implementation['mutations']>;
type Resolution = Awaited<ReturnType<Mutations['resolveTarget']>>;
const check = binding<(existing: MutationRecord, kind: string, actor: AccountIdentity, context: ProviderMutationContext) => void>('forges.checkReplay');
async function execute(mount: Mount, impl: Implementation, mutations: Mutations, route: string, body: SourceControlJson) {
  const { mutationExecutor: executor, validateMutationContext: validate, onMutationStarting, onMutationSucceeded } = mount.options;
  if (!validate || !executor?.read || !executor.execute) throw Object.assign(new Error('Canonical source control mutations are unavailable'),
    { code: 'SOURCE_CONTROL_MUTATIONS_UNAVAILABLE', status: 501 });
  const context = await validate(body);
  assertMutationContextObject(body);
  const { instance, accountId, repositoryId, idempotencyKey: key } = context;
  const { id: provider, label } = mount.descriptor;
  const actor = { provider, instance, accountId };
  const session = await account(impl, instance, accountId);
  const { credentialRevision, providerUserId: providerAccountId } = session;
  if (accountId !== session.accountId || credentialRevision === null || !Number.isSafeInteger(credentialRevision) || credentialRevision < 1 ||
    !isProviderUserId(provider, instance, providerAccountId)) {
    throw Object.assign(new Error(`${label} account is unavailable`), { code: 'SOURCE_CONTROL_ACCOUNT_UNAVAILABLE', status: 401 });
  }
  const existing = await executor.read(key);
  const prepared = mutations.prepare({ route, input: body, context, actor, credential: { accountId, credentialRevision } });
  const { kind, input } = prepared;
  const notice = { context, kind, input };
  const resolve = () => mutations.resolveTarget(existing ? { session, ...notice, replayOf: existing } : { session, ...notice });
  let resolved: Resolution | undefined = existing ? undefined : await resolve();
  const target = existing?.target ?? resolved?.target;
  if (!target) throw new TypeError('Missing source control mutation target');
  let settle;
  try { settle = onMutationStarting?.({ ...notice, target }); } catch { settle = null; }
  let execution;
  try {
    if (existing) check(existing, kind, actor, context);
    execution = await executor.execute({
      record: { key, inputDigest: prepared.digest(target), kind, actor, target }, providerAccountId,
      perform() {
        if (existing || !resolved) throw Object.assign(new Error('Source control mutation idempotency key was already used with different input'),
          { code: 'SOURCE_CONTROL_MUTATION_CONFLICT', status: 409 });
        return mutations.perform({ session, route, kind, input, resolved });
      },
      async reconcile() {
        resolved ??= await resolve();
        return mutations.reconcile({ session, route, kind, input, resolved });
      },
      classifyError: mutations.classifyError ?? classifyMutationError,
    });
    mount.cache.invalidate({ instance, accountId, repositoryId });
    try { await onMutationSucceeded?.({ ...notice, record: execution.record, replayed: execution.replayed }); }
    catch (error) { console.warn('[source-control] post-mutation follow failed:', fields(error).code ?? 'FOLLOW_FAILED'); }
  } finally { settle?.(); }
  if (mutations.afterSuccess) {
    try { await mutations.afterSuccess({ session, target: execution.record.target }); }
    catch { void 0; }
  }
  const receipt = mutationReceipt(execution.record, execution.replayed, providerAccountId);
  if (receipt.target.number !== undefined || !receipt.result || !Number.isSafeInteger(receipt.result.number)) return receipt;
  const { number, ...result } = receipt.result;
  return { ...receipt, target: { ...receipt.target, number }, result };
}
export function mountMutations(mount: Mount) {
  const { descriptor, target, base, load } = mount;
  for (const [route, capability] of MUTATION_ROUTES) {
    const available = enabled(descriptor.capabilities, capability);
    target.post<SourceControlJson>(base + route, async (req, res) => {
      if (!available) return unsupported(res);
      let impl;
      try {
        impl = await load();
        if (!impl.mutations?.routes?.includes(route)) return unsupported(res);
        return res.json(await execute(mount, impl, impl.mutations, route, req.body ?? {}));
      } catch (error) {
        if (!impl?.mutations?.presentError) {
          const answer = send(res, failure(error, 'mutation'));
          if (answer) return answer;
        }
        if (!impl) return res.status(500).json({ error: fields(error).message || `${descriptor.label} resource request failed` });
        return resourceFailure(mount, res, impl, error, true);
      }
    });
  }
}
