import { binding } from '../../native.js';
import { normalizeGitRemoteEndpoint } from './credential-resolver.js';
import { birthtimeHoldsStill } from './directory-birthtime.js';
import { withHydrationCleanup } from './hydration-results.js';
import type { AuxiliaryAuthority, LeasedTransportContext, TransportContext } from './network-execution-contracts.js';
type Clone = typeof import('../../../contracts/lib/git/submodule-checkout-clone.js').cloneSubmoduleCheckout;
type Transfer = { authority: AuxiliaryAuthority; context: LeasedTransportContext };
const advertisedTips = binding<(output: string) => string[]>('git.referenceTips');
const invocation = binding<(context: LeasedTransportContext, endpoint: string, destination: string, store?: string, tips?: string[]) =>
  { args: string[]; context: TransportContext }>('git.cloneInvocation');

export const cloneSubmoduleCheckout: Clone = cloneFor;
async function cloneFor<T extends Transfer>(options: Parameters<typeof import('../../../contracts/lib/git/submodule-checkout-clone.js').cloneSubmoduleCheckout<T>>[0]) {
  const { directory, childDirectory: child, childExists, gitlink, rawEndpoint: url, controls, deadline, fsImpl: fs, pathImpl: path,
    operationId, safeRevoke, openTransport, transferGit, localGit, awaitPhase, awaitMutation, operationError, phaseError, directoryIdentity } = options;
  const transfer = await openTransport(directory);
  if (transfer.authority.transportMode === 'managed') await controls.markStepCompleted('authenticated');
  let lease: LeasedTransportContext | undefined = transfer.context;
  let owned: { path: string; identity: string; birth: boolean } | undefined;
  let complete = false;
  const git = path.join(child, '.git');
  const cleanupError = () => operationError('UNKNOWN', 'Submodule credential cleanup failed', 500);
  async function renew(dir: string, verify: boolean) {
    const previous = lease;
    lease = undefined;
    if (await safeRevoke(previous, operationId)) options.rethrow(cleanupError());
    const next = await openTransport(dir);
    lease = next.context;
    if (verify && !options.sameAuxiliaryAuthority(transfer.authority, next.authority)) {
      throw operationError('REMOTE_CHANGED', 'Git auxiliary endpoint grant changed', 409);
    }
    return next;
  }
  async function record(target: string) {
    const birth = await birthtimeHoldsStill(fs, path, target);
    owned = { path: target, birth, identity: directoryIdentity(await fs.lstat(target), birth) };
  }
  const recordGit = async () => { if (childExists) await record(git); };
  function clone(attempt: T, dir: string, until: number, ownAudit: boolean, store?: string, tips?: string[]) {
    const { args, context } = invocation(attempt.context, url, dir, store, tips);
    return transferGit(attempt, args, context, until, { ownAudit });
  }
  function recoverable<E>(cause: E) {
    const reason = options.errorFields(cause);
    return !phaseError(controls, deadline) && !reason.cancelled &&
      (reason.timedOut || reason.code === 'TRANSPORT_FAILED' || reason.code === 'AUTHENTICATION_FAILED');
  }
  async function assisted(store: string) {
    const now = Date.now();
    const until = now + Math.min(30000, Math.floor((deadline - now) / 2));
    const listing = await transferGit(transfer, ['ls-remote', '--heads', '--', url], transfer.context, until, { ownAudit: true })
      .catch(error => { if (!recoverable(error)) throw error; return null; });
    const tips = advertisedTips(String(listing?.stdout ?? ''));
    if (!tips.length || phaseError(controls, until)) return false;
    const attempt = await renew(directory, true);
    const inspect = () => awaitPhase(() => fs.lstat(child), controls, deadline);
    const before = await inspect();
    let staging: string | undefined;
    const discard = (dir: string) => fs.rm(dir, { recursive: true, force: true });
    try {
      let job: ReturnType<typeof clone> | undefined;
      try {
        await awaitMutation(() => fs.mkdtemp(path.join(path.dirname(child), '.openchamber-submodule-')), controls, until, dir => { staging = dir; });
        job = clone(attempt, options.occupied(staging), until, true, store, tips);
        await awaitPhase(() => options.occupied(job), controls, deadline);
      } catch (error) {
        if (staging && job && phaseError(controls, deadline)) {
          const pending = staging;
          staging = undefined;
          void job.catch(() => undefined).then(() => discard(pending)).catch(() => undefined);
        }
        if (!recoverable(error)) throw error;
        return false;
      }
      const current = await inspect();
      if (!current.isDirectory() || directoryIdentity(current, false) !== directoryIdentity(before, false) ||
        (await awaitPhase(() => fs.readdir(child), controls, deadline)).length) {
        throw operationError('CONFLICT', 'Submodule checkout path changed or is not empty', 409);
      }
      await awaitMutation(() => fs.rename(path.join(options.occupied(staging), '.git'), git), controls, deadline, recordGit);
      return true;
    } finally { if (staging) await discard(staging).catch(error => { throw phaseError(controls, deadline) ?? error; }); }
  }
  await withHydrationCleanup(async () => {
    if (!childExists) {
      await options.ensureParentDirectories();
      await awaitMutation(() => fs.mkdir(child), controls, deadline, async () => {
        const info = await fs.lstat(child);
        if (!info.isDirectory() || info.isSymbolicLink()) throw operationError('CONFLICT', 'Submodule checkout path ownership changed', 409);
        await record(child);
      });
    }
    const store = transfer.authority.transportMode !== 'system' && normalizeGitRemoteEndpoint(url).protocol === 'https'
      ? await options.findReferenceStore() : null;
    if (!store || !await assisted(store)) {
      await clone(store ? await renew(directory, true) : transfer, child, deadline, !!store);
      await recordGit();
    }
    await controls.markStepCompleted('transferred');
    const check = await localGit(child, ['cat-file', '--batch-check'], controls, deadline, { input: Buffer.from(`${gitlink}\n`) });
    if (check === `${gitlink} missing\n`) {
      const fetch = await renew(child, false);
      await transferGit(fetch, ['fetch', '--no-tags', '--no-recurse-submodules', '--', url, gitlink], fetch.context, deadline, { ownAudit: true });
    }
    await localGit(child, ['checkout', '--force', '--detach', gitlink], controls, deadline, { disableLfsFilters: true });
    const head = await localGit(child, ['rev-parse', '--verify', 'HEAD'], controls, deadline);
    if (head.trim().toLowerCase() !== gitlink) throw Object.assign(new Error('Submodule checkout does not match its gitlink'), { code: 'INVALID_SUBMODULE_GITLINK' });
    complete = true;
  }, async () => {
    const failed = await safeRevoke(lease, operationId);
    const claim = owned;
    if (!complete && claim?.identity) {
      const outcome = await options.quarantineAndClean(claim.path, operationId, async moved => {
        const stats = await fs.lstat(moved);
        return stats.isDirectory() && directoryIdentity(stats, claim.birth) === claim.identity;
      });
      if (!outcome.removed) options.rethrow(operationError('UNKNOWN', 'Submodule checkout cleanup failed', 500));
    }
    if (failed) options.rethrow(cleanupError());
  });
}
