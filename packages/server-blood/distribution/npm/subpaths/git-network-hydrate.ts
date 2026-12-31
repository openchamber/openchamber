import { directoryIdentity, type Files } from './git-network-files.js';
import { sameAuthority, type Auxiliary } from './git-network-audit.js';
import { display, relative, type Discovery } from './git-network-discovery.js';
import { authorityCode, cancellationResult, failureOf, needed, terminal, type Transport } from './git-network-transport.js';
import type { Processes } from './git-network-process.js';
import { awaitPhase, awaitMutation, operationError, phaseError, transferDeadline } from './lib/git/network-phase.js';
import { LFS_CLIENT_MISSING_ERROR } from './lib/git/lfs-discovery.js';
import { SUBMODULE_DISCOVERY_LIMITS as limits } from './lib/git/submodule-discovery.js';
import { expectedHydrationStatus, isSafeDisplayEndpoint } from './lib/git/network-operation-registry.js';
import { hydrationError, hydrationFailure, resolveHydrationSubmodule, withHydrationCleanup } from './lib/git/hydration-results.js';
import { cloneSubmoduleCheckout } from './lib/git/submodule-checkout-clone.js';
import type { CheckoutHydration, Completion, ExecutionControls, ExistingPlan, HydrationPart, HydrationPlan,
  NetworkOperationsOptions } from './lib/git/network-execution-contracts.js';
const bound = (plan: HydrationPlan): plan is HydrationPlan & ExistingPlan => Boolean(plan.target.repositoryId);
const noSource = (path: string, lfs: boolean) => ({ path, status: 'invalid', error: {
  code: lfs ? 'LFS_SOURCE_LOCAL' : 'SUBMODULE_SOURCE_LOCAL',
  message: `${lfs ? 'Git LFS files' : 'Submodules'} weren't fetched: OpenChamber fetches them only through a network remote, and this worktree has none to use. The repository's remote is a folder on this computer, it has no remote, or its branch tracks none. Work in the repository folder itself, or start the worktree from a branch whose upstream is a network remote.`,
} });
const excessive = (message: string) => operationError('SUBMODULE_DISCOVERY_LIMIT_EXCEEDED', message, 409);
export function hydrationCompletion(hydration: CheckoutHydration, clone = false): Completion {
  const { status, submodules, lfs } = hydration;
  if (status === 'not-needed' || status === 'succeeded') return { state: 'succeeded', hydration };
  const parts = [...submodules, ...lfs];
  if (status === 'cancelled') {
    const timeout = parts.some(part => part.error?.code === 'TIMEOUT');
    return { ...terminal('cancelled', timeout ? 'TIMEOUT' : 'CANCELLED', timeout ? 'Checkout hydration timed out' : 'Checkout hydration was cancelled'), hydration };
  }
  const state = clone ? 'partial' : 'failed';
  const specific = parts.find(part => part.error?.code === 'RUNTIME_UNSUPPORTED' || part.error?.code === 'CHECKOUT_TOO_LARGE')?.error;
  if (specific && (clone || status === 'invalid' && specific.code === 'CHECKOUT_TOO_LARGE')) return { state, error: specific, hydration };
  if (status === 'client-missing') return { state, error: LFS_CLIENT_MISSING_ERROR, hydration };
  if (status === 'authorization-required') return { ...terminal(state, 'AUTHENTICATION_REQUIRED', 'Checkout hydration requires an explicit endpoint grant'), hydration };
  if (status === 'invalid') return { ...terminal(state, 'INVALID_REQUEST', 'Checkout hydration configuration is invalid'), hydration };
  return { state, error: specific ?? { code: 'TRANSPORT_FAILED', message: 'Checkout hydration failed' }, hydration };
}
export type Hydrator = ReturnType<typeof networkHydration>;
export function networkHydration({ onCheckoutHydrated }: NetworkOperationsOptions, { timeoutMs, command }: Processes, files: Files,
  access: Transport, auxiliary: Auxiliary, discovery: Discovery) {
  const { io: fsImpl, paths: pathImpl, quarantineAndClean } = files;
  const { localGit, safeRevoke } = access;
  async function hydrate(plan: HydrationPlan, controls: ExecutionControls, deadline: number): Promise<{ hydration: CheckoutHydration; deadline: number }> {
    const submodules: HydrationPart[] = [];
    const lfs: HydrationPart[] = [];
    const diagnostics: HydrationPart[] = [];
    const lookup = discovery.references(plan.directory, controls);
    let count = 0;
    const child = (directory: string) => ({ ...plan, directory, authorityDirectory: plan.directory });
    const extend = () => deadline = transferDeadline(deadline, timeoutMs);
    async function visit(directory: string, url: string | undefined, remote: string | undefined, prefix: string, depth: number, found = false): Promise<void> {
      if (depth > limits.maxRecursionDepth) throw excessive('Submodule recursion exceeds its depth limit');
      const tree = await discovery.manifest(directory, depth, prefix, controls, extend());
      for (const item of plan.hydrateSubmodules === false ? [] : tree.modules) {
        const blocked = phaseError(controls, extend());
        if (blocked) throw blocked;
        if (++count > limits.maxPublicRecords) throw excessive('Submodule result limit exceeded');
        const path = relative(prefix, item.path);
        if (!url || !remote) {
          submodules.push(noSource(path, false));
          continue;
        }
        let endpoint;
        const index = submodules.length;
        try {
          const rawEndpoint = resolveHydrationSubmodule(item, url, prefix).endpoint;
          endpoint = display(rawEndpoint);
          const location = await discovery.location(directory, item.path);
          const childDirectory = location.path;
          const head = location.ownsRepository ? await discovery.head(childDirectory, controls, deadline) : '';
          if (head && head !== item.gitlink) throw operationError('INVALID_SUBMODULE_GITLINK', 'Existing submodule checkout does not match its gitlink', 409);
          if (!head) await cloneSubmoduleCheckout({
            operationId: plan.operationId, directory, childDirectory, childExists: location.exists, gitlink: item.gitlink, rawEndpoint,
            controls, deadline, fsImpl, pathImpl, localGit,
            openTransport: from => auxiliary.open(child(from), 'submodule', rawEndpoint, controls, deadline, found),
            transferGit: (transfer, args, context, until, options) => auxiliary.auxiliaryTransfer(transfer, plan, controls, args, context, until, options),
            ensureParentDirectories: () => discovery.parents(directory, item.path, controls, deadline),
            findReferenceStore: () => lookup(directory, item.name, path, deadline),
            sameAuxiliaryAuthority: sameAuthority, safeRevoke, quarantineAndClean, directoryIdentity, operationError,
            rethrow: error => { throw error; }, errorFields: failureOf, occupied: needed, phaseError, awaitPhase, awaitMutation,
          });
          submodules.push({ path, status: 'succeeded', endpoint });
          await visit(childDirectory, rawEndpoint, 'origin', path, depth + 1, found || !head);
        } catch (cause) {
          const failure = hydrationError(cause);
          const part: HydrationPart = { path, ...failure };
          if (endpoint) part.endpoint = endpoint;
          if (submodules.length === index || failure.status !== 'cancelled') submodules[index] = part;
          const diagnostic = hydrationFailure(cause).submodules[0];
          if (diagnostic && diagnostic.path !== path) diagnostics.push(diagnostic);
          if (failure.status === 'cancelled') throw cause;
        }
      }
      const scan = await discovery.scan(directory, tree, controls, extend());
      const path = prefix || '.';
      if (scan && (!url || !remote)) {
        lfs.push(noSource(path, true));
        return;
      }
      const info = scan ? await discovery.discover(directory, scan, needed(remote), needed(url), controls, deadline) : null;
      if (!info) {
        lfs.push({ path, status: 'not-needed' });
        return;
      }
      const { rawEndpoint, derived, cleanFilter } = info;
      const endpoint = display(rawEndpoint);
      if (info.missing) {
        lfs.push({ path, status: 'client-missing', endpoint: isSafeDisplayEndpoint(endpoint.displayUrl) ? endpoint : undefined, error: LFS_CLIENT_MISSING_ERROR });
        return;
      }
      try {
        const transfer = await auxiliary.open(child(directory), 'lfs', rawEndpoint, controls, extend(), found, derived);
        await withHydrationCleanup(async () => {
          if (transfer.authority.transportMode === 'managed') await controls.markStepCompleted('authenticated');
          const sshRemote = transfer.authority.transportMode === 'system' ? derived : undefined;
          const context = { ...transfer.context, env: { ...transfer.context.env, GIT_LFS_SKIP_SMUDGE: '1' } };
          await auxiliary.fetchLfsObjects({ transfer, hydrationPlan: plan, controls, remoteName: needed(remote), sshRemote, context, deadline });
          await controls.markStepCompleted('transferred');
          const args = ['-c', `lfs.url=${rawEndpoint}`];
          if (cleanFilter) args.push('-c', `filter.lfs.clean=${cleanFilter}`);
          await command(transfer.auxiliaryPlan, controls, [...args, 'lfs', 'checkout'], context, deadline);
        }, async () => {
          if (await safeRevoke(transfer.context, plan.operationId)) throw operationError('UNKNOWN', 'Git LFS credential cleanup failed', 500);
        });
        lfs.push({ path, status: 'succeeded', endpoint });
      } catch (cause) {
        const failure = hydrationError(cause);
        lfs.push({ path, ...failure, endpoint });
        if (failure.status === 'cancelled') throw cause;
      }
    }
    let failure;
    try { await visit(plan.directory, plan.parentEndpoint, plan.parentRemoteName, '', 0); }
    catch (cause) { failure = hydrationFailure(cause); }
    submodules.push(...diagnostics.slice(0, Math.max(0, limits.maxPublicRecords - submodules.length)));
    if (failure && ![...submodules, ...lfs].some(part => part.status === failure.status)) {
      submodules.push(...failure.submodules);
      lfs.push(...failure.lfs);
    }
    return { hydration: Object.freeze({ status: expectedHydrationStatus([...submodules, ...lfs]), submodules, lfs }), deadline };
  }
  async function execute(plan: HydrationPlan, controls: ExecutionControls, deadline: number): Promise<Completion> {
    if (plan.preparedHydrationFailure) {
      const hydration = plan.preparedHydrationFailure;
      const error = needed([...hydration.submodules, ...hydration.lfs][0]).error;
      return { state: hydration.status === 'cancelled' ? 'cancelled' : 'failed', error, hydration };
    }
    if (Array.isArray(plan.plannedTransfers)) {
      try {
        if (bound(plan)) await access.revalidate(plan, controls, deadline);
        const current = await discovery.inspect({ directory: plan.directory, parentEndpoint: plan.parentEndpoint,
          parentRemoteName: plan.parentRemoteName, controls, deadline });
        if (current.headSha !== plan.expectedHeadSha || current.sourceRequired !== plan.plannedSourceRequired ||
          JSON.stringify(current.requirements) !== JSON.stringify(plan.plannedRequirements) ||
          JSON.stringify(current.transfers) !== JSON.stringify(plan.plannedTransfers)) {
          return terminal('conflicted', 'STALE_CONFIG', 'Checkout hydration requirements changed; plan again');
        }
        await controls.markStepCompleted('validated');
      } catch (cause) {
        const error = failureOf(cause);
        if (error.cancelled || error.timedOut || controls.isCancellationRequested()) return cancellationResult(plan, controls, cause);
        const code = error.code && ['STALE_REPOSITORY', 'STALE_BINDING', 'STALE_CONFIG', 'REMOTE_CHANGED'].includes(error.code) ? error.code : authorityCode(cause);
        return code === 'AUTHENTICATION_REQUIRED' ? terminal('failed', code, 'Checkout hydration needs the repository access fixed') :
          terminal('conflicted', code, 'Checkout hydration authority changed; plan again');
      }
    }
    const result = hydrationCompletion((await hydrate(plan, controls, deadline)).hydration);
    if (result.state === 'succeeded') {
      await controls.markStepCompleted('checked-out');
      if (plan.target.repositoryId) await onCheckoutHydrated?.(plan.directory);
    }
    return result;
  }
  async function integrate(plan: ExistingPlan, controls: ExecutionControls, deadline: number) {
    const { operationId, directory, target } = plan;
    const { repositoryId, configRevision, bindingRevision } = target;
    const result = await hydrate({ operationId, directory, target, parentEndpoint: plan.rawEndpoint, parentRemoteName: target.remote.name,
      hydrateSubmodules: false, repositoryAuthority: { directory, repositoryId, bindingRevision, configRevision } },
    { ...controls, updateTransportMetadata: () => undefined }, deadline);
    return { completion: hydrationCompletion(result.hydration), deadline: result.deadline };
  }
  return { execute, integrate, hydrate };
}
