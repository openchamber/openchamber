import crypto from 'node:crypto';
import { fingerprintRemoteUrl } from '../source-control/url-redaction.js';
import type { AuditPlan } from '../source-control/audit-storage.js';
import { hydrationError } from './hydration-results.js';
import { requestSshLfsLogin, withLfsLogin } from './lfs-ssh-authentication.js';
import { awaitMutation, awaitPhase, operationError } from './network-phase.js';
import type {
  AuxiliaryAuthority, ExecutionControls, HydrationPlan, NetworkOperationsOptions, RunOptions, RunResult, TransportContext, TransportPlan,
} from './network-execution-contracts.js';

export type AuxiliaryPlan = TransportPlan & { rawEndpoint: string; auxiliaryKind: 'submodule' | 'lfs' };

interface AuxiliaryTransfer {
  authority: AuxiliaryAuthority;
  auxiliaryPlan: AuxiliaryPlan;
  foundAfterPlanning: boolean;
}

interface AuxiliaryTransferDependencies {
  auditStore: NetworkOperationsOptions['auditStore'];
  runtimeIdentity: AuditPlan['runtime'] | undefined;
  cleanupTimeoutMs: number;
  auditTransportPart: (authority: AuxiliaryAuthority) => Extract<AuditPlan['transportReference'], { kind: 'managed' | 'anonymous' | 'system' }>;
  currentAuxiliaryAuthority: (plan: HydrationPlan, kind: 'submodule' | 'lfs', rawEndpoint: string, controls: ExecutionControls, deadline: number, derivedFromRemote?: string) => Promise<AuxiliaryAuthority>;
  sameAuxiliaryAuthority: (left: AuxiliaryAuthority, right: AuxiliaryAuthority) => boolean;
  commandResult: (plan: AuxiliaryPlan, controls: ExecutionControls, args: string[], context: TransportContext, deadline: number, options: { transfer: true }) => Promise<RunResult>;
  run: (options: RunOptions & { rawOutput?: false }) => Promise<RunResult>;
}

interface LfsFetch {
  transfer: AuxiliaryTransfer;
  hydrationPlan: HydrationPlan;
  controls: ExecutionControls;
  remoteName: string;
  sshRemote: string | undefined;
  context: TransportContext;
  deadline: number;
}

type Failure = { code?: unknown; cancelled?: unknown; timedOut?: unknown };
const isFailure = (value: unknown): value is Failure => value !== null && value !== undefined;
const failureFields = <Value>(value: Value): Failure => isFailure(value) ? value : {};
const rethrow = (error: Error): never => { throw error; };

export const createAuxiliaryTransfers = ({
  auditStore, runtimeIdentity, cleanupTimeoutMs, auditTransportPart, currentAuxiliaryAuthority, sameAuxiliaryAuthority, commandResult, run,
}: AuxiliaryTransferDependencies) => {
  const audited = async <Result>(
    transfer: AuxiliaryTransfer, hydrationPlan: HydrationPlan, controls: ExecutionControls, deadline: number, ownAudit: boolean,
    execute: (markTransferred: () => void) => Promise<Result>,
  ): Promise<Result> => {
    let transferred = false;
    const markTransferred = () => { transferred = true; };
    if (!auditStore || !(transfer.foundAfterPlanning || ownAudit)) return execute(markTransferred);
    if (!runtimeIdentity) throw new TypeError('Git execution invariant value is missing');
    const { authority, auxiliaryPlan } = transfer;
    const endpointFingerprint = fingerprintRemoteUrl(auxiliaryPlan.rawEndpoint);
    const kind = auxiliaryPlan.auxiliaryKind;
    const recordId = `git:${hydrationPlan.operationId}:auxiliary:${crypto.randomUUID()}`;
    const claimed = await awaitPhase(() => auditStore.plan({
      id: recordId, initiator: 'user', executorKind: 'openchamber-server-git', runtime: runtimeIdentity,
      repositoryId: hydrationPlan.repositoryAuthority?.repositoryId ?? null, providerAccountId: null,
      target: { kind: 'git-network', operation: 'checkout-hydration', remotes: [], auxiliaries: [{ kind, endpointFingerprint }] },
      transportReference: { kind: 'auxiliary', entries: [{ kind, endpointFingerprint, transport: auditTransportPart(authority) }] },
    }), controls, deadline);
    if (claimed?.status === 'existing') throw operationError('UNKNOWN', 'Git auxiliary audit identity is already in use', 409);
    let failure: unknown;
    try {
      await awaitMutation(() => auditStore.start(recordId), controls, deadline);
      const current = await currentAuxiliaryAuthority(hydrationPlan, kind, auxiliaryPlan.rawEndpoint, controls, deadline, auxiliaryPlan.lfsDerivedFromRemote);
      if (!sameAuxiliaryAuthority(authority, current)) throw operationError('REMOTE_CHANGED', 'Git auxiliary endpoint grant changed', 409);
      return await execute(markTransferred);
    } catch (error) {
      failure = error;
      throw error;
    } finally {
      try {
        await awaitPhase(() => auditStore.finish(recordId, {
          state: failure ? failureFields(failure).cancelled || failureFields(failure).timedOut ? 'cancelled' : 'failed' : 'succeeded',
          errorCode: failure ? hydrationError(failure).error.code : null,
          steps: transferred ? ['validated', 'transferred'] : ['validated'],
        }), undefined, Date.now() + cleanupTimeoutMs);
      } catch {
        if (!failure) rethrow(operationError('UNKNOWN', 'Git auxiliary audit completion failed', 500));
      }
    }
  };

  const auxiliaryTransfer = (
    transfer: AuxiliaryTransfer, hydrationPlan: HydrationPlan, controls: ExecutionControls, args: string[], context: TransportContext,
    deadline: number, { ownAudit = false }: { ownAudit?: boolean } = {},
  ) => audited(transfer, hydrationPlan, controls, deadline, ownAudit, async (markTransferred) => {
    const result = await commandResult(transfer.auxiliaryPlan, controls, args, context, deadline, { transfer: true });
    markTransferred();
    return result;
  });

  const systemAuthorityOf = async (endpoint: string, { hydrationPlan, controls, deadline }: LfsFetch) => {
    try {
      const authority = await currentAuxiliaryAuthority(hydrationPlan, 'lfs', endpoint, controls, deadline);
      return authority.transportMode === 'system' ? authority : null;
    } catch (error) {
      if (failureFields(error).code === 'GIT_AUXILIARY_AUTHORIZATION_REQUIRED') return null;
      throw error;
    }
  };

  const fetchLfsObjects = async (input: LfsFetch) => {
    const { transfer, hydrationPlan, controls, remoteName, sshRemote, context, deadline } = input;
    const { auxiliaryPlan } = transfer;
    const derivedEndpoint = auxiliaryPlan.rawEndpoint;
    const fetchArgs = (endpoint: string) => ['-c', `lfs.url=${endpoint}`, 'lfs', 'fetch', remoteName, 'HEAD'];
    const named = await audited(transfer, hydrationPlan, controls, deadline, false, async (markTransferred) => {
      const login = sshRemote ? await requestSshLfsLogin(context, sshRemote, derivedEndpoint,
        (args, env) => run({ cwd: auxiliaryPlan.directory, args, env, controls, deadline })) : null;
      if (login && login.endpoint !== derivedEndpoint) {
        const authority = await systemAuthorityOf(login.endpoint, input);
        if (authority) return { authority, login };
      }
      const ready = login?.endpoint === derivedEndpoint ? withLfsLogin(context, login) : context;
      await commandResult(auxiliaryPlan, controls, fetchArgs(derivedEndpoint), ready, deadline, { transfer: true });
      markTransferred();
      return null;
    });
    if (!named) return;
    const { authority, login } = named;
    await auxiliaryTransfer({
      ...transfer, authority, auxiliaryPlan: { ...auxiliaryPlan, rawEndpoint: login.endpoint, lfsDerivedFromRemote: undefined },
    }, hydrationPlan, controls, fetchArgs(login.endpoint), withLfsLogin(context, login), deadline, { ownAudit: true });
  };

  return { auxiliaryTransfer, fetchLfsObjects };
};
