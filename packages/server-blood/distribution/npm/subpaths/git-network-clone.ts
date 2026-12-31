import { birthtimeHoldsStill } from './lib/git/directory-birthtime.js';
import { awaitMutation, awaitPhase, operationError, phaseError, transferDeadline } from './lib/git/network-phase.js';
import { createGitRedactor } from './lib/git/redaction.js';
import { hydrationCompletion, type Hydrator } from './git-network-hydrate.js';
import { directoryIdentity, type Files } from './git-network-files.js';
import { cancellationResult, failureOf, needed, terminal, type Transport } from './git-network-transport.js';
import type { Processes } from './git-network-process.js';
import type { ClonePlan, Completion, ExecutionControls, LeasedTransportContext, NetworkOperationsOptions } from './lib/git/network-execution-contracts.js';
const unavailable = () => operationError('RUNTIME_UNSUPPORTED', 'Git identity application is unavailable', 501);
export function networkClone({ resolveGitIdentity, applyGitIdentity, bindClonedRepository }: NetworkOperationsOptions,
  { command, timeoutMs }: Processes, { io, paths, checkout, quarantineAndClean }: Files, access: Transport, { hydrate }: Hydrator) {
  return async (plan: ClonePlan, controls: ExecutionControls, deadline: number): Promise<Completion> => {
    const { destination, temporaryDirectory: temp, operationId, gitIdentityId } = plan;
    const parent = paths.dirname(destination);
    let stable = false;
    let sourceId: string | undefined;
    let published = false;
    let lease: LeasedTransportContext | undefined;
    let rollback: (() => ReturnType<typeof quarantineAndClean>) | undefined;
    async function verify() {
      const actual = await awaitPhase(() => io.stat(temp), controls, deadline);
      if (directoryIdentity(actual, stable) !== sourceId) throw operationError('CONFLICT', 'Clone temporary directory ownership changed', 409);
    }
    async function identity(context: LeasedTransportContext) {
      if (!gitIdentityId) return;
      if (resolveGitIdentity) {
        const profile = await awaitPhase(() => resolveGitIdentity(gitIdentityId), controls, deadline);
        if (!profile?.userName || !profile.userEmail) throw unavailable();
        const location = { ...plan, directory: temp };
        await command(location, controls, ['config', '--local', 'user.name', profile.userName], context, deadline);
        await command(location, controls, ['config', '--local', 'user.email', profile.userEmail], context, deadline);
      } else if (applyGitIdentity) await awaitMutation(() => applyGitIdentity(temp, gitIdentityId), controls, deadline);
      else throw unavailable();
    }
    async function copy(): Promise<Completion> {
      await awaitMutation(() => io.mkdir(parent, { recursive: true }), controls, deadline);
      await awaitMutation(() => io.mkdir(temp), controls, deadline, async () => {
        stable = await birthtimeHoldsStill(io, paths, temp);
        sourceId = directoryIdentity(await io.stat(temp), stable);
      });
      await controls.markStepCompleted('validated');
      if (controls.isCancellationRequested()) return cancellationResult(plan, controls, {});
      lease = await access.transport(plan, controls, deadline);
      if (plan.transportMode === 'managed') await controls.markStepCompleted('authenticated');
      const approvedEndpoint = needed(plan.rawEndpoint);
      await command({ ...plan, directory: parent }, controls, ['clone', '--no-checkout', '--', approvedEndpoint, temp],
        { ...lease, env: { ...lease.env, GIT_LFS_SKIP_SMUDGE: '1' } }, deadline, { transfer: true });
      await controls.markStepCompleted('transferred');
      await verify();
      if (controls.isCancellationRequested()) return cancellationResult(plan, controls, {});
      await identity(lease);
      if (controls.isCancellationRequested()) return cancellationResult(plan, controls, {});
      if (await access.safeRevoke(lease, operationId)) throw operationError('UNKNOWN', 'Clone credential cleanup failed', 500);
      lease = undefined;
      await access.localGit(temp, ['checkout', '--force'], controls, deadline, { disableLfsFilters: true });
      const { hydration } = await hydrate({ ...plan, directory: temp, parentEndpoint: approvedEndpoint, parentRemoteName: 'origin' }, controls, deadline);
      if (hydration.status === 'cancelled') {
        const error = [...hydration.submodules, ...hydration.lfs].find(part => part.error?.code === 'RUNTIME_UNSUPPORTED')?.error;
        return { state: 'cancelled', error: error ?? { code: controls.isCancellationRequested() ? 'CANCELLED' : 'TIMEOUT',
          message: 'Checkout hydration was cancelled' }, hydration };
      }
      deadline = transferDeadline(deadline, timeoutMs);
      const tree = checkout(destination, controls, deadline, stable);
      let destinationId: string | undefined;
      await awaitMutation(() => io.mkdir(destination), controls, deadline, async () => {
        const expected = directoryIdentity(await io.stat(destination), stable);
        destinationId = expected;
        rollback = () => quarantineAndClean(destination, operationId, moved => tree.matches(moved, expected));
      });
      await verify();
      await tree.copy(temp);
      if (directoryIdentity(await awaitPhase(() => io.lstat(destination), controls, deadline), stable) !== destinationId) {
        throw operationError('CONFLICT', 'Clone destination ownership changed', 409);
      }
      published = true;
      await controls.markStepCompleted('checked-out');
      try {
        const blocked = phaseError(controls, deadline);
        if (blocked) throw blocked;
        const auxiliaryGrants = plan.auxiliaryGrants.filter(grant => (grant.kind === 'submodule' ? hydration.submodules : hydration.lfs)
          .some(item => item.endpoint?.fingerprint === grant.endpoint.fingerprint));
        await needed(bindClonedRepository)({ directory: destination, approvedEndpoint, transportMode: plan.transportMode, credentialId: plan.credentialId,
          unverifiedConfirmed: plan.unverifiedConfirmed, providerAccount: plan.providerAccount, auxiliaryGrants });
        await controls.markStepCompleted('updated-local-repository');
        return hydrationCompletion(hydration, true);
      } catch {
        return { ...terminal('partial', 'UNKNOWN', 'Checkout retained. Open Git setup to finish repository binding; do not clone again.'), hydration };
      }
    }
    const result = await copy().catch(cause => {
      const error = failureOf(cause);
      if (error.code === 'EEXIST') return terminal('conflicted', 'CONFLICT', 'Clone destination already exists');
      if (error.cancelled || error.timedOut || controls.isCancellationRequested()) return cancellationResult(plan, controls, error);
      const code = error.code === 'CONFLICT' || error.code === 'RUNTIME_UNSUPPORTED' ? error.code : 'TRANSPORT_FAILED';
      const redactor = createGitRedactor({ secrets: [...lease?.secrets ?? [], destination, temp] });
      return terminal(code === 'CONFLICT' ? 'conflicted' : 'failed', code, redactor.error(cause));
    });
    let failed = await access.safeRevoke(lease, operationId);
    let complete = true;
    if (!published && rollback) {
      const cleanup = await rollback();
      failed ||= cleanup.failed;
      complete = cleanup.removed;
    }
    if (sourceId) {
      const cleanup = await quarantineAndClean(temp, operationId, async moved => {
        const stats = await io.lstat(moved);
        return stats.isDirectory() && directoryIdentity(stats, stable) === sourceId;
      });
      failed ||= cleanup.failed || !cleanup.removed;
      if (!failed && complete) await controls.markStepCompleted('cleaned-up');
    }
    if (!failed) return result;
    const problem = terminal(published ? 'partial' : 'failed', 'UNKNOWN',
      published ? 'Checkout retained. Open Git setup and check clone cleanup; do not clone again.' : 'Clone cleanup failed');
    if (result.hydration) problem.hydration = result.hydration;
    return problem;
  };
}
