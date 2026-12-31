import { binding } from './native.js';
import { remoteFor } from './git-plan-input.js';
import { isString } from './lib/shared/guards.js';
import { rejection, type Processes } from './git-network-process.js';
import { cancellationResult, failureOf, interrupted, needed, stale, terminal, type Transport } from './git-network-transport.js';
import { createGitRedactor } from './lib/git/redaction.js';
import { awaitPhase, operationError, phaseError } from './lib/git/network-phase.js';
import type { Completion, ContributorPlan, ExecutionControls, ExistingPlan, LeasedTransportContext, PublicFailure, SyncPlan,
  TransportContext } from './lib/git/network-execution-contracts.js';
type Controls = ExecutionControls;
type Publish = (plan: ExistingPlan, controls: Controls, deadline: number, list: () => Promise<string>) => Promise<boolean>;
type Hydrate = (plan: ExistingPlan, controls: Controls, deadline: number) => Promise<{ completion: Completion; deadline: number }>;
type Issue = { code: string; changed: boolean; lease: boolean; conflict: boolean };
type Step = NonNullable<Completion['stepResults']>[number];
const issue = binding<(code: string | undefined, output: string) => Issue>('git.networkIssue');
const transferArgs = binding<(plan: ExistingPlan | ContributorPlan) => string[]>('git.transferArgs');
const tracking = binding<(branch: string, remote: string, sha?: string | null) => string[] | null>('git.trackingArgs');
const pull = binding<(sha: string, tracking: string | null) => string[]>('git.pullArgs');
const valid = /^[0-9a-f]{40}(?:[0-9a-f]{24})?$/i;
const cleanupError = (role: string) => operationError('UNKNOWN', `Git ${role} credential cleanup failed`, 500);
function guard(controls: Controls, deadline: number) {
  const blocked = phaseError(controls, deadline);
  if (blocked) throw blocked;
}
function detail<T>(cause: T, directory: string, context: TransportContext | undefined, uploaded: boolean) {
  const message = createGitRedactor({ secrets: [...context?.secrets ?? [], directory] }).error(cause);
  return (uploaded ? 'LFS objects were uploaded, but Git ref publication failed. ' : '') + (rejection(message) ?? message);
}
function side(plan: SyncPlan, role: 'push' | 'fetch'): ExistingPlan {
  const part = plan[role];
  const target = part.target;
  const { sourceRef, destinationRef } = target;
  if (!isString(sourceRef) || !isString(destinationRef)) throw stale('Invalid Git sync ref');
  return { ...part, operationId: plan.operationId, transportRole: role, target: { ...target, remote: remoteFor(target.remote), sourceRef, destinationRef } };
}
export function networkTransfer(processIO: Processes, access: Transport, publish: Publish, hydrate: Hydrate) {
  const { command, resolveRef } = processIO;
  const { revalidate, checkHead, transport, safeRevoke, integration, hasMergeState } = access;
  function resolve(directory: string, ref: string, controls: Controls, deadline: number) {
    return awaitPhase(() => resolveRef(directory, ref, { controls, deadline }), controls, deadline);
  }
  async function list(plan: ExistingPlan, controls: Controls, deadline: number, head = false) {
    const lease = await transport(plan, controls, deadline);
    const url = needed(plan.rawEndpoint);
    const args = head ? ['--symref', '--', url, 'HEAD'] : ['--heads', '--tags', '--', url];
    const result = await command(plan, controls, ['ls-remote', ...args], lease, deadline).finally(async () => {
      if (await safeRevoke(lease, plan.operationId)) throw operationError('UNKNOWN', 'Git credential cleanup failed', 500);
    });
    return result.stdout;
  }
  async function track(plan: ExistingPlan, controls: Controls, context: TransportContext, deadline: number, sha?: string | null, ref = plan.target.destinationRef) {
    const args = tracking(needed(ref), plan.target.remote.name, sha);
    if (!args) return null;
    try {
      await command(plan, controls, args, context, deadline);
      return sha ? needed(args[1]) : null;
    } catch (cause) {
      if (interrupted(failureOf(cause))) throw cause;
      return null;
    }
  }
  async function stopped(directory: string, sync: boolean) {
    const name = sync ? 'Sync pull' : 'Pull';
    const active = await hasMergeState(directory).catch(() => false);
    return active ? terminal('conflicted', 'CONFLICT', `${name} was interrupted with an active merge state`) :
      terminal('outcome-unknown', 'OUTCOME_UNKNOWN', `${name} integration was interrupted; the local outcome is unknown`);
  }
  async function existing(plan: ExistingPlan, controls: Controls, deadline: number): Promise<Completion> {
    const { directory, target, operationId } = plan;
    const { operation } = target;
    let lease: LeasedTransportContext | undefined;
    let local: TransportContext | undefined;
    let temporary: string | undefined;
    let merging = false;
    let pushed = false;
    let uploaded = false;
    async function check() {
      await revalidate(plan, controls, deadline);
      if (operation === 'pull') await checkHead(plan, controls, deadline);
    }
    async function execute(): Promise<Completion> {
      await check();
      await controls.markStepCompleted('validated');
      if (controls.isCancellationRequested()) return cancellationResult(plan, controls, {});
      uploaded = await publish(plan, controls, deadline, () => list(plan, controls, deadline));
      if (operation === 'delete-remote-branch') {
        const head = await list(plan, controls, deadline, true);
        if (/^ref: (\S+)\tHEAD$/m.exec(head)?.[1] === target.destinationRef) throw operationError('INVALID_REQUEST', "The remote's default branch can't be deleted", 409);
      }
      lease = await transport(plan, controls, deadline);
      if (plan.transportMode === 'managed') await controls.markStepCompleted('authenticated');
      await check();
      if (controls.isCancellationRequested()) return cancellationResult(plan, controls, {});
      const write = operation === 'push' || operation === 'delete-remote-branch';
      if (write) guard(controls, deadline);
      if (operation === 'pull') temporary = `refs/openchamber/network/${operationId}`;
      await command(plan, controls, transferArgs(plan), lease, deadline, { transfer: true });
      pushed = write;
      await controls.markStepCompleted('transferred');
      if (write) {
        await track(plan, controls, lease, deadline, operation === 'push' ? plan.sourceSha : null);
        if (target.configureUpstream) {
          const branch = needed(target.sourceRef).slice('refs/heads/'.length);
          await command(plan, controls, ['config', `branch.${branch}.remote`, target.remote.name], lease, deadline);
          await command(plan, controls, ['config', `branch.${branch}.merge`, needed(target.destinationRef)], lease, deadline);
          await controls.markStepCompleted('updated-local-repository');
        }
      }
      if (operation !== 'pull') return { state: 'succeeded' };
      if (controls.isCancellationRequested()) return cancellationResult(plan, controls, {});
      if (plan.transportMode === 'managed') {
        if (await safeRevoke(lease, operationId)) throw cleanupError('fetch');
        lease = undefined;
      }
      local = plan.transportMode === 'system' ? needed(lease) : await integration(directory, controls, deadline);
      await check();
      const sha = (await resolve(directory, needed(temporary), controls, deadline)).trim();
      if (!valid.test(sha)) throw stale('Fetched ref is invalid');
      const ref = await track(plan, controls, local, deadline, sha, target.sourceRef);
      merging = true;
      await controls.markIntegrationStarted();
      await command(plan, controls, pull(sha, ref), local, deadline);
      merging = false;
      await controls.markStepCompleted('updated-local-repository');
      if (plan.transportMode === 'system') return { state: 'succeeded' };
      const { completion } = await hydrate(plan, controls, deadline);
      return ['succeeded', 'cancelled'].includes(completion.state) ? completion : { ...completion, state: 'partial' };
    }
    const result = await execute().catch(async cause => {
      const error = failureOf(cause);
      const reason = issue(error.code, `${error.stderr ?? ''}\n${error.stdout ?? ''}`);
      if (pushed && target.configureUpstream) return terminal('partial', 'TRANSPORT_FAILED', 'Push succeeded, but local upstream configuration failed');
      if (target.forceWithLease && reason.lease) return terminal('conflicted', 'CONFLICT', 'Push force lease no longer matches the remote ref');
      if (operation === 'pull' && reason.conflict) return terminal('conflicted', 'CONFLICT', 'Pull left conflicts in the local repository; resolve them and continue the rebase');
      if (error.cancelled || error.timedOut || controls.isCancellationRequested()) {
        return merging ? stopped(directory, false) : cancellationResult(plan, controls, error);
      }
      return terminal(reason.changed ? 'conflicted' : 'failed', reason.code, detail(cause, directory, lease, uploaded));
    });
    let failed = false;
    if (temporary) {
      try {
        const context = local ?? lease ?? { env: { ...await access.environment(), GIT_ALLOW_PROTOCOL: '', GIT_NO_LAZY_FETCH: '1' },
          configArgs: ['-c', access.hooks], secrets: [] };
        await command(plan, controls, ['update-ref', '-d', temporary], context, Date.now() + 5000, { localRefCleanup: true });
      } catch { failed = true; }
    }
    if ((await safeRevoke(lease, operationId) || failed) && result.state === 'succeeded') return terminal('failed', 'UNKNOWN', 'Git network operation cleanup failed');
    return result;
  }
  async function sync(plan: SyncPlan, controls: Controls, deadline: number): Promise<Completion> {
    const { directory, operationId } = plan;
    const fetch = side(plan, 'fetch');
    let push = side(plan, 'push');
    const head = { directory, destinationSha: plan.destinationSha, target: plan.target.pull };
    const steps = new Map<string, Step>();
    let active = 'fetch';
    let lease: LeasedTransportContext | undefined;
    let merging = false;
    let uploaded = false;
    let hydration: Completion['hydration'];
    function record(status: string, error?: PublicFailure) {
      const step: Step = { step: active, status };
      if (error) step.error = error;
      steps.set(active, step);
    }
    function finish(state: string, error?: PublicFailure, status = state) {
      if (error) record(status, error);
      const result: Completion = { state, stepResults: ['fetch', 'pull', 'push'].map(step => steps.get(step) ?? { step, status: 'skipped' }) };
      if (error) result.error = error;
      if (hydration) result.hydration = hydration;
      return result;
    }
    async function check() {
      await revalidate(fetch, controls, deadline);
      await checkHead(head, controls, deadline);
    }
    async function acquire(part: ExistingPlan) {
      lease = await transport(part, controls, deadline);
      if (part.transportMode === 'managed') await controls.markStepCompleted('authenticated');
      return lease;
    }
    async function release() {
      if (await safeRevoke(lease, operationId)) throw cleanupError(active);
      lease = undefined;
      record('succeeded');
    }
    const sha = async (ref?: string) => (await resolve(directory, needed(ref), controls, deadline)).trim().toLowerCase();
    try {
      await check();
      await controls.markStepCompleted('validated');
      const reader = await acquire(fetch);
      await check();
      await command(fetch, controls, transferArgs(fetch), reader, deadline, { transfer: true, transferRole: 'fetch' });
      await controls.markStepCompleted('transferred');
      await release();
      active = 'pull';
      guard(controls, deadline);
      const local = await integration(directory, controls, deadline);
      await check();
      const ref = needed(fetch.target.destinationRef);
      const fetched = (await resolve(directory, ref, controls, deadline)).trim();
      if (!valid.test(fetched)) throw stale('Fetched ref is invalid');
      const before = await sha(head.target.destinationRef);
      merging = true;
      await controls.markIntegrationStarted();
      await command(fetch, controls, pull(fetched, ref.startsWith('refs/remotes/') ? ref : null), local, deadline);
      merging = false;
      await controls.markStepCompleted('updated-local-repository');
      const hydrated = await hydrate(fetch, controls, deadline);
      hydration = hydrated.completion.hydration;
      if (hydration?.lfs.some(part => part.status === 'succeeded')) deadline = hydrated.deadline;
      if (hydrated.completion.state !== 'succeeded') {
        const cancelled = hydrated.completion.state === 'cancelled';
        return finish(cancelled ? 'cancelled' : 'partial', hydrated.completion.error, cancelled ? 'cancelled' : 'failed');
      }
      record(before === await sha(head.target.destinationRef) ? 'skipped' : 'succeeded');
      active = 'push';
      guard(controls, deadline);
      const sourceSha = await sha(push.target.sourceRef);
      if (!valid.test(sourceSha)) throw stale('Git push source ref is invalid');
      if (sourceSha === fetched.toLowerCase() && !push.target.forceWithLease && push.rawEndpoint === fetch.rawEndpoint &&
        push.target.destinationRef === fetch.target.sourceRef) return finish('succeeded');
      push = { ...push, sourceSha };
      push.transportRevision = (await access.current(push, controls, deadline)).transportRevision;
      await revalidate(push, controls, deadline);
      uploaded = await publish(push, controls, deadline, () => list(push, controls, deadline));
      await revalidate(push, controls, deadline);
      const writer = await acquire(push);
      await revalidate(push, controls, deadline);
      await command(push, controls, transferArgs(push), writer, deadline, { transfer: true, transferRole: 'push' });
      await track(push, controls, writer, deadline, sourceSha);
      await release();
      return finish('succeeded');
    } catch (cause) {
      const failed = await safeRevoke(lease, operationId);
      const error = failureOf(cause);
      const reason = issue(error.code, `${error.stderr ?? ''}\n${error.stdout ?? ''}`);
      if (active === 'pull' && reason.conflict) return finish('conflicted', { code: 'CONFLICT', message: 'Sync pull left conflicts in the local repository; resolve them and continue the rebase' });
      if (error.cancelled || error.timedOut || controls.isCancellationRequested()) {
        if (merging) {
          const result = await stopped(directory, true);
          return finish(result.state, result.error, result.state === 'conflicted' ? 'conflicted' : 'cancelled');
        }
        if (active === 'push' && controls.hasTransferStarted('push')) return finish('outcome-unknown', {
          code: 'OUTCOME_UNKNOWN', message: 'Sync push was interrupted after it started; the remote outcome is unknown',
        }, 'cancelled');
        return finish('cancelled', { code: error.timedOut ? 'TIMEOUT' : 'CANCELLED', message: `Git sync operation ${error.timedOut ? 'timed out' : 'was cancelled'}` });
      }
      if (active === 'push' && push.target.forceWithLease && reason.lease) return finish('conflicted', { code: 'CONFLICT', message: 'Sync push force lease no longer matches the remote ref' });
      const code = failed ? 'UNKNOWN' : reason.code;
      const message = failed ? 'Git sync operation cleanup failed' : detail(cause, directory, lease, uploaded);
      if (!failed && reason.changed) return finish('conflicted', { code, message });
      const partial = steps.get('fetch')?.status === 'succeeded';
      const result = finish(partial ? 'partial' : 'failed', { code, message }, 'failed');
      if (partial && ['GIT_LFS_CLIENT_MISSING', 'INVALID_REQUEST'].includes(code)) result.error = { code: 'TRANSPORT_FAILED', message };
      return result;
    }
  }
  async function contributor(plan: ContributorPlan, controls: Controls, deadline: number): Promise<Completion> {
    let lease;
    try {
      await access.checkSource(plan, controls, deadline);
      await controls.markStepCompleted('validated');
      lease = await transport(plan, controls, deadline);
      await controls.markStepCompleted('authenticated');
      await access.checkSource(plan, controls, deadline);
      const args = transferArgs(plan).filter(arg => arg !== '--no-recurse-submodules');
      await command(plan, controls, args, lease, deadline, { transfer: true });
      await controls.markStepCompleted('transferred');
      const sha = await resolve(plan.directory, plan.target.destinationRef, controls, deadline);
      if (sha.toLowerCase() !== plan.expectedSha) throw stale('Fetched change request head did not match');
      return { state: 'succeeded' };
    } catch (cause) {
      const error = failureOf(cause);
      if (error.cancelled || error.timedOut || controls.isCancellationRequested()) return cancellationResult(plan, controls, error);
      if (error.code === 'STALE_CONFIG') return terminal('conflicted', error.code, needed(error.message));
      if (error.code === 'RUNTIME_UNSUPPORTED' || error.code === 'TRANSPORT_FAILED') return terminal('failed', error.code, needed(error.message));
      if (error.code === 'UNKNOWN') return terminal('failed', error.code, 'Change request source resolution failed');
      return terminal('failed', 'AUTHENTICATION_REQUIRED', 'The selected account does not authorize the change request head repository');
    } finally { await safeRevoke(lease, plan.operationId); }
  }
  return { existing, sync, contributor };
}
