import type { Stats } from 'node:fs';
import type fs from 'node:fs/promises';
import type path from 'node:path';
import { normalizeGitRemoteEndpoint } from './credential-resolver.js';
import { birthtimeHoldsStill } from './directory-birthtime.js';
import { withHydrationCleanup } from './hydration-results.js';
import type {
  AuxiliaryAuthority, ExecutionControls, LeasedTransportContext, LocalGitOptions, PhaseControls, RunResult, TransportContext,
} from './network-execution-contracts.js';

const SUBMODULE_REFERENCE_ATTEMPT_MS = 30_000;
const SUBMODULE_REFERENCE_TIP_LIMIT = 64;

type SubmoduleCloneOptions<Transfer extends { authority: AuxiliaryAuthority; context: LeasedTransportContext }> = {
  operationId: string;
  directory: string;
  childDirectory: string;
  childExists: boolean;
  gitlink: string;
  rawEndpoint: string;
  controls: ExecutionControls;
  deadline: number;
  fsImpl: typeof fs;
  pathImpl: typeof path;
  openTransport: (directory: string) => Promise<Transfer>;
  transferGit: (transfer: Transfer, args: string[], context: TransportContext, deadline: number, options: { ownAudit: boolean }) => Promise<RunResult>;
  localGit: (directory: string, args: string[], controls: ExecutionControls, deadline: number, options?: LocalGitOptions & { rawOutput?: false }) => Promise<string>;
  ensureParentDirectories: () => Promise<void>;
  findReferenceStore: () => Promise<string | null>;
  sameAuxiliaryAuthority: (left: AuxiliaryAuthority, right: AuxiliaryAuthority) => boolean;
  safeRevoke: (context: LeasedTransportContext | undefined, operationId: string) => Promise<boolean>;
  quarantineAndClean: (target: string, operationId: string, matches: (moved: string) => Promise<boolean>) => Promise<{ removed: boolean }>;
  directoryIdentity: (stats: Stats, birthtimeHolds: boolean) => string;
  operationError: (code: string, message: string, status: number) => Error;
  rethrow: (error: Error) => never;
  errorFields: (cause: unknown) => { cancelled?: unknown; timedOut?: unknown; code?: unknown };
  occupied: <Value>(value: Value | undefined) => Value;
  phaseError: (controls: PhaseControls | undefined, deadline: number) => Error | null;
  awaitPhase: <Value>(work: () => Value | PromiseLike<Value>, controls: PhaseControls | undefined, deadline: number) => Promise<Value>;
  awaitMutation: <Value>(work: () => Promise<Value>, controls: PhaseControls | undefined, deadline: number, record: (value: Value) => void | Promise<void>) => Promise<Value>;
};

export async function cloneSubmoduleCheckout<Transfer extends { authority: AuxiliaryAuthority; context: LeasedTransportContext }>({
  operationId, directory, childDirectory, childExists, gitlink, rawEndpoint, controls, deadline, fsImpl, pathImpl,
  openTransport, transferGit, localGit, ensureParentDirectories, findReferenceStore, sameAuxiliaryAuthority,
  safeRevoke, quarantineAndClean, directoryIdentity, operationError, rethrow, errorFields, occupied, phaseError, awaitPhase, awaitMutation,
}: SubmoduleCloneOptions<Transfer>): Promise<void> {
  const transfer = await openTransport(directory);
  if (transfer.authority.transportMode === 'managed') await controls.markStepCompleted('authenticated');
  let childHead = '';
  let keepChild = childExists;
  let childIdentity: string | undefined;
  let childBirthtimeHolds = false;
  let leasedContext: LeasedTransportContext | undefined = transfer.context;
  let clonedGitIdentity: string | undefined;
  let clonedGitBirthtimeHolds = false;
  await withHydrationCleanup(async () => {
    if (!childExists) {
      await ensureParentDirectories();
      await awaitMutation(() => fsImpl.mkdir(childDirectory), controls, deadline, async () => {
        const stats = await fsImpl.lstat(childDirectory);
        if (stats.isSymbolicLink() || !stats.isDirectory()) {
          throw operationError('CONFLICT', 'Submodule checkout path ownership changed', 409);
        }
        childBirthtimeHolds = await birthtimeHoldsStill(fsImpl, pathImpl, childDirectory);
        childIdentity = directoryIdentity(await fsImpl.lstat(childDirectory), childBirthtimeHolds);
      });
    }
    const clone = (attempt: typeof transfer, destination: string, cloneDeadline: number, ownAudit = false,
      reference?: { store: string; advertisedTips: string[] }) => {
      const env: LeasedTransportContext['env'] = { ...attempt.context.env, GIT_LFS_SKIP_SMUDGE: '1' };
      if (reference) {
        env.GIT_NO_REPLACE_OBJECTS = '1';
        env.GIT_NO_LAZY_FETCH = '1';
      }
      return transferGit(attempt, [
        ...(reference ? [
          '-c', 'fetch.negotiationAlgorithm=noop',
          '-c', `core.alternateRefsCommand=printf '${reference.advertisedTips.join('\\n')}\\n'`,
        ] : []),
        'clone', '--no-checkout', '--no-tags', '-c', 'core.longpaths=true',
        ...(reference ? ['--reference-if-able', reference.store, '--dissociate'] : []),
        '--', rawEndpoint, destination,
      ], {
        ...attempt.context,
        env,
        secrets: reference ? [...attempt.context.secrets, reference.store, destination] : attempt.context.secrets,
      }, cloneDeadline, { ownAudit });
    };
    const renewTransfer = async () => {
      const previousContext = leasedContext;
      leasedContext = undefined;
      if (await safeRevoke(previousContext, operationId)) rethrow(operationError('UNKNOWN', 'Submodule credential cleanup failed', 500));
      const next = await openTransport(directory);
      leasedContext = next.context;
      if (!sameAuxiliaryAuthority(transfer.authority, next.authority)) {
        throw operationError('REMOTE_CHANGED', 'Git auxiliary endpoint grant changed', 409);
      }
      return next;
    };
    const recordClonedGit = async () => {
      if (!childExists) return;
      const clonedGit = pathImpl.join(childDirectory, '.git');
      clonedGitBirthtimeHolds = await birthtimeHoldsStill(fsImpl, pathImpl, clonedGit);
      clonedGitIdentity = directoryIdentity(await fsImpl.lstat(clonedGit), clonedGitBirthtimeHolds);
    };
    let cloned = false;
    const referenceStore = transfer.authority.transportMode !== 'system'
      && normalizeGitRemoteEndpoint(rawEndpoint).protocol === 'https'
      ? await findReferenceStore() : null;
    if (referenceStore) {
      const now = Date.now();
      const attemptDeadline = now + Math.min(SUBMODULE_REFERENCE_ATTEMPT_MS, Math.floor((deadline - now) / 2));
      const recoverable = (cause: unknown) => {
        const error = errorFields(cause);
        return !phaseError(controls, deadline) && !error.cancelled
          && (error.timedOut || error.code === 'TRANSPORT_FAILED' || error.code === 'AUTHENTICATION_FAILED');
      };
      const advertised = await transferGit(transfer, [
        'ls-remote', '--heads', '--', rawEndpoint,
      ], transfer.context, attemptDeadline, { ownAudit: true }).catch((cause) => {
        if (!recoverable(cause)) throw cause;
        return null;
      });
      const tips = Array.from(String(advertised?.stdout ?? '').matchAll(/^([0-9a-f]{40}(?:[0-9a-f]{24})?)\trefs\/heads\/\S+$/gm),
        (match) => occupied(match[1])).slice(0, SUBMODULE_REFERENCE_TIP_LIMIT);
      if (tips.length && !phaseError(controls, attemptDeadline)) {
        const assisted = await renewTransfer();
        cloned = await (async () => {
          const destination = await awaitPhase(() => fsImpl.lstat(childDirectory), controls, deadline);
          let staging: string | undefined;
          try {
            let running: ReturnType<typeof clone> | undefined;
            try {
              await awaitMutation(() => fsImpl.mkdtemp(pathImpl.join(pathImpl.dirname(childDirectory), '.openchamber-submodule-')),
                controls, attemptDeadline, async (created) => { staging = created; });
              running = clone(assisted, occupied(staging), attemptDeadline, true, { store: referenceStore, advertisedTips: tips });
              await awaitPhase(() => occupied(running), controls, deadline);
            } catch (cause) {
              if (running && staging && phaseError(controls, deadline)) {
                const pendingDirectory = staging;
                staging = undefined;
                void running.catch(() => {}).then(() => fsImpl.rm(pendingDirectory, { recursive: true, force: true })).catch(() => {});
              }
              if (!recoverable(cause)) throw cause;
              return false;
            }
            const current = await awaitPhase(() => fsImpl.lstat(childDirectory), controls, deadline);
            if (!current.isDirectory() || directoryIdentity(current, false) !== directoryIdentity(destination, false)
              || (await awaitPhase(() => fsImpl.readdir(childDirectory), controls, deadline)).length) {
              throw operationError('CONFLICT', 'Submodule checkout path changed or is not empty', 409);
            }
            await awaitMutation(() => fsImpl.rename(
              pathImpl.join(occupied(staging), '.git'), pathImpl.join(childDirectory, '.git'),
            ), controls, deadline, recordClonedGit);
            return true;
          } finally {
            if (staging) await fsImpl.rm(staging, { recursive: true, force: true })
              .catch((cause) => { throw phaseError(controls, deadline) ?? cause; });
          }
        })();
      }
      if (!cloned) await clone(await renewTransfer(), childDirectory, deadline, true);
    } else {
      await clone(transfer, childDirectory, deadline);
    }
    if (!cloned) await recordClonedGit();
    await controls.markStepCompleted('transferred');
    const gitlinkObject = await localGit(childDirectory, ['cat-file', '--batch-check'], controls, deadline,
      { input: Buffer.from(`${gitlink}\n`) });
    if (gitlinkObject === `${gitlink} missing\n`) {
      const cloneContext = leasedContext;
      leasedContext = undefined;
      if (await safeRevoke(cloneContext, operationId)) rethrow(operationError('UNKNOWN', 'Submodule credential cleanup failed', 500));
      const fetchTransfer = await openTransport(childDirectory);
      leasedContext = fetchTransfer.context;
      await transferGit(fetchTransfer, [
        'fetch', '--no-tags', '--no-recurse-submodules', '--', rawEndpoint, gitlink,
      ], fetchTransfer.context, deadline, { ownAudit: true });
    }
    await localGit(childDirectory, ['checkout', '--force', '--detach', gitlink], controls, deadline, { disableLfsFilters: true });
    childHead = (await localGit(childDirectory, ['rev-parse', '--verify', 'HEAD'], controls, deadline)).trim().toLowerCase();
    if (childHead !== gitlink) {
      throw Object.assign(new Error('Submodule checkout does not match its gitlink'), { code: 'INVALID_SUBMODULE_GITLINK' });
    }
    keepChild = true;
  }, async () => {
    const cleanupFailed = await safeRevoke(leasedContext, operationId);
    if (!keepChild && childIdentity) {
      const cleanup = await quarantineAndClean(childDirectory, operationId, async (moved) => {
        const stats = await fsImpl.lstat(moved);
        return stats.isDirectory() && directoryIdentity(stats, childBirthtimeHolds) === childIdentity;
      });
      if (!cleanup.removed) rethrow(operationError('UNKNOWN', 'Submodule checkout cleanup failed', 500));
    }
    if (childHead !== gitlink && clonedGitIdentity) {
      const cleanup = await quarantineAndClean(childDirectory, operationId, async (moved) => {
        const stats = await fsImpl.lstat(pathImpl.join(moved, '.git'));
        return stats.isDirectory() && directoryIdentity(stats, clonedGitBirthtimeHolds) === clonedGitIdentity;
      });
      if (!cleanup.removed) rethrow(operationError('UNKNOWN', 'Submodule checkout cleanup failed', 500));
      await fsImpl.mkdir(childDirectory);
    }
    if (cleanupFailed) rethrow(operationError('UNKNOWN', 'Submodule credential cleanup failed', 500));
  });
}
