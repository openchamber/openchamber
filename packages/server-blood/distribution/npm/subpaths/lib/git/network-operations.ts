import { randomUUID } from 'node:crypto';
import { networkProcesses } from '../../git-network-process.js';
import { authorityCode, cancellationResult, failureOf, networkTransport, stale } from '../../git-network-transport.js';
import { auditedRegistry, auxiliaryAccess, isActions, isClone, isContributor, isHydration, isSync } from '../../git-network-audit.js';
import { digest, networkFiles } from '../../git-network-files.js';
import { networkTransfer } from '../../git-network-transfer.js';
import { networkClone } from '../../git-network-clone.js';
import { networkDiscovery } from '../../git-network-discovery.js';
import { networkHydration } from '../../git-network-hydrate.js';
import { lfsPublication } from '../../git-network-publish.js';
import { createNetworkOperationPlanner } from './network-operation-plan.js';
import { createCheckoutObjectTransfer, isCheckoutObjectsPlan } from './checkout-objects.js';
import { resolveHydrationSource } from './hydration-source.js';
import { awaitPhase, operationError } from './network-phase.js';
import { checkoutAuxiliaryOf, hydrationFailure } from './hydration-results.js';
import { redactGitText } from './redaction.js';
import type { JsonValue } from '../shared/json-values.js';
import type { AuditPlans, ExistingPlan, ExecutionPlan, HydrationInput, HydrationPlan } from './network-execution-contracts.js';
export { createTrustedDirectoriesConfig } from '../../git-network-process.js';
type Factory = typeof import('../../../contracts/lib/git/network-operations.js').createNetworkOperations;
const unavailable = () => operationError('INVALID_GIT_IDENTITY', 'Selected Git identity is unavailable', 400);
const isExisting = (plan: ExecutionPlan): plan is ExistingPlan => 'endpointKind' in plan && 'remote' in plan.target;
const newId = () => `git_${randomUUID()}`;
export const createNetworkOperations: Factory = (options = {}) => {
  const { validateGitTransportContext, credentialResolver, runtimeIdentity, validateGitIdentity } = options;
  if (!(validateGitTransportContext instanceof Function) || !(credentialResolver?.resolve instanceof Function)) {
    throw new TypeError('Git network operation dependencies are invalid');
  }
  const io = networkProcesses(options);
  const until = () => Date.now() + io.timeoutMs;
  const access = networkTransport(options, io);
  const files = networkFiles(options, io);
  const discovery = networkDiscovery(access, files, io.timeoutMs);
  const auxiliary = auxiliaryAccess(options, io, access);
  const hydration = networkHydration(options, io, files, access, auxiliary, discovery);
  const transfer = networkTransfer(io, access, lfsPublication(options, io, files, access, auxiliary), hydration.integrate);
  const clone = networkClone(options, io, files, access, hydration);
  const objects = createCheckoutObjectTransfer({ validateGitTransportContext, transport: access.transport, commandResult: io.command,
    authorityCode, cancellationResult, safeRevoke: access.safeRevoke, platform: access.platform });
  const registry = auditedRegistry(options, io, (plan, controls, deadline = until()) => {
    if (isCheckoutObjectsPlan(plan)) return objects.execute(plan, controls, deadline);
    if (isHydration(plan)) return hydration.execute(plan, controls, deadline);
    if (isActions(plan)) return files.actions(plan, controls, deadline);
    if (isContributor(plan)) return transfer.contributor(plan, controls, deadline);
    if (isClone(plan)) return clone(plan, controls, deadline);
    if (isSync(plan)) return transfer.sync(plan, controls, deadline);
    if (isExisting(plan)) return transfer.existing(plan, controls, deadline);
    throw new TypeError('Existing Git execution plan is missing');
  });
  const planner = createNetworkOperationPlanner({ ...options, resolveRef: io.resolveRef, resolveSymbolicRef: io.resolveSymbolicRef,
    resolveRemoteFetchMapping: io.resolveRemoteFetchMapping, checkBranchName: io.checkBranchName, inspectCheckoutHydration: discovery.inspect });
  async function planWithDeadline(request: JsonValue, deadline: number) {
    const planned = await awaitPhase(() => planner.planNetworkOperation(request), undefined, deadline);
    const plans = await auxiliary.prepare(planned, deadline);
    if (isClone(plans.internalPlan) && plans.internalPlan.gitIdentityId) {
      const id = plans.internalPlan.gitIdentityId;
      if (!validateGitIdentity) throw unavailable();
      try { await awaitPhase(() => validateGitIdentity(id), undefined, deadline); }
      catch (cause) {
        const error = failureOf(cause);
        if (error.timedOut || error.code === 'TIMEOUT') throw cause;
        throw unavailable();
      }
    }
    return registry.register(plans);
  }
  const start = async (plans: AuditPlans, deadline?: number) => {
    await registry.register(plans);
    return registry.execute(plans.publicPlan.operationId, deadline ?? until());
  };
  const base = (operation: string) => ({ operationId: newId(), runtimeIdentity, transport: null, target: { operation }, completedSteps: [], state: 'planned' });
  async function hydrate(input: HydrationInput) {
    const deadline = until();
    const publicPlan = Object.freeze(base('checkout-hydration'));
    let inspection;
    let failure;
    try { inspection = await discovery.inspect({ ...input, deadline }); }
    catch (cause) { failure = hydrationFailure(cause); }
    const internalPlan: HydrationPlan = { ...publicPlan, ...input, expectedHeadSha: inspection?.headSha ?? '',
      plannedRequirements: inspection?.requirements ?? [], plannedTransfers: inspection?.transfers ?? [], plannedSourceRequired: inspection?.sourceRequired ?? false };
    if (failure) internalPlan.preparedHydrationFailure = failure;
    const plans = await auxiliary.prepare({ publicPlan, internalPlan }, deadline);
    const result = await start(plans, deadline);
    if (!result.hydration && result.error) throw Object.assign(new Error(result.error.message), { code: result.error.code });
    return result.hydration;
  }
  const api: ReturnType<Factory> = {
    plan: request => planWithDeadline(request, until()),
    issueContributorDestination: planner.issueContributorDestination,
    async transferContributorHead({ directory, source, credentialId, sourceRequest, destinationRef }) {
      const { repositoryId, bindingRevision, accountId, instance, primaryRemote } = source.context;
      const remote = { name: source.requestedRemoteName, endpoint: { displayUrl: redactGitText(source.endpoint), fingerprint: digest(source.endpoint) } };
      const publicPlan = Object.freeze({ ...base('contributor-fetch'), transport: { mode: 'managed', verification: { status: 'verified', method: 'credential' } },
        target: { operation: 'contributor-fetch', remote, sourceRef: source.headRef, destinationRef } });
      return start({ publicPlan, internalPlan: { ...publicPlan, directory, rawEndpoint: source.endpoint, transportMode: 'managed',
        credentialId, expectedSha: source.headSha, sourceRequest, sourceAuthority: { repositoryId, bindingRevision, accountId, instance,
          primaryRemote, sourceProjectId: source.sourceProject.id } } });
    },
    async decideCheckoutTrust({ directory, repositoryId, digest, decision, inspect, headSha, nullRef }) {
      if ((await inspect()).digest !== digest) throw stale('Checkout actions changed; nothing was run');
      if (decision === 'skip') return Object.freeze({ state: 'skipped', digest });
      if (decision !== 'run') throw operationError('INVALID_REQUEST', 'Checkout trust decision is invalid', 400);
      const publicPlan = { ...base('checkout-actions'), transport: { mode: 'system', verification: { status: 'unverified', reason: 'local-checkout-actions' } } };
      return start({ publicPlan, internalPlan: { ...publicPlan, directory, auditRepositoryId: repositoryId, actionDigest: digest, inspect, headSha, nullRef } });
    },
    async transferCheckoutObjects(input) {
      const deadline = until();
      const publicPlan = Object.freeze(base('checkout-hydration'));
      const internalPlan = await awaitPhase(() => objects.plan(input, publicPlan.operationId, publicPlan.target), undefined, deadline);
      return start({ publicPlan, internalPlan }, deadline);
    },
    execute: registry.execute,
    async cloneRepository({ remoteUrl, destinationPath, gitIdentityId, unverifiedConfirmed }) {
      const deadline = until();
      const request = { operation: 'clone', remoteUrl, destinationPath, transportMode: 'system', unverifiedConfirmed, gitIdentityId };
      const planned = await planWithDeadline(request, deadline).catch(cause => {
        if (/destination.*already exists/i.test(cause?.message)) throw operationError('CONFLICT', 'Clone destination already exists', 409);
        throw cause;
      });
      const result = await registry.execute(planned.operationId, deadline);
      return result.state === 'succeeded' ? { ...result, output: '' } : result;
    },
    async hydrateBoundCheckout({ directory, parentRemoteName, parentEndpoint, repositoryAuthority }) {
      const deadline = until();
      const endpoint = parentEndpoint || !parentRemoteName || !repositoryAuthority ? parentEndpoint : await resolveHydrationSource({
        directory, parentRemoteName, repositoryAuthority, validateGitTransportContext,
        readConfiguredUrl: () => access.localGit(directory, ['remote', 'get-url', parentRemoteName], undefined, deadline, { allowedCodes: [0, 2, 128] }),
        inspect: configured => discovery.inspect({ directory, parentEndpoint: configured, parentRemoteName, deadline }),
      });
      return hydrate({ directory, parentRemoteName, parentEndpoint: endpoint, repositoryAuthority });
    },
    async inspectCheckoutHydration({ directory, parentRemoteName, parentEndpoint }) {
      const { headSha, requirements } = await discovery.inspect({ directory, parentRemoteName, parentEndpoint });
      return { headSha, requirements };
    },
    async inspectCheckoutAuxiliary({ kind, path, ...input }) { return checkoutAuxiliaryOf(await discovery.inspect(input), kind, path); },
    get: registry.get,
    cancel: registry.cancel,
  };
  return Object.freeze(api);
};
