import { randomUUID } from 'node:crypto';
import { fingerprintRemoteUrl } from '../source-control/url-redaction.js';
import { isRecord } from '../shared/guards.js';
import { hydrationError } from './hydration-results.js';
import { requestSshLfsLogin, withLfsLogin } from './lfs-ssh-authentication.js';
import { awaitMutation, awaitPhase, operationError } from './network-phase.js';
import type { ExecutionControls, HydrationPlan } from './network-execution-contracts.js';
export type { AuxiliaryPlan } from '../../../contracts/lib/git/auxiliary-transfer.js';
type Factory = typeof import('../../../contracts/lib/git/auxiliary-transfer.js').createAuxiliaryTransfers;
type Transfer = ReturnType<Factory>['auxiliaryTransfer'];
export const createAuxiliaryTransfers: Factory = ({
  auditStore: audit, runtimeIdentity: runtime, cleanupTimeoutMs, auditTransportPart, currentAuxiliaryAuthority: authority,
  sameAuxiliaryAuthority: same, commandResult, run,
}) => {
  async function audited<T>(transfer: Parameters<Transfer>[0], plan: HydrationPlan, controls: ExecutionControls, deadline: number,
    separate: boolean, work: (mark: () => void) => Promise<T>): Promise<T> {
    let transferred = false;
    const mark = () => { transferred = true; };
    if (!audit || !separate && !transfer.foundAfterPlanning) return work(mark);
    if (!runtime) throw new TypeError('Git execution invariant value is missing');
    const { auxiliaryKind: kind, rawEndpoint, lfsDerivedFromRemote } = transfer.auxiliaryPlan;
    const endpointFingerprint = fingerprintRemoteUrl(rawEndpoint);
    const id = `git:${plan.operationId}:auxiliary:${randomUUID()}`;
    const claim = await awaitPhase(() => audit.plan({
      id, initiator: 'user', executorKind: 'openchamber-server-git', runtime,
      repositoryId: plan.repositoryAuthority?.repositoryId ?? null, providerAccountId: null,
      target: { kind: 'git-network', operation: 'checkout-hydration', remotes: [], auxiliaries: [{ kind, endpointFingerprint }] },
      transportReference: { kind: 'auxiliary', entries: [{ kind, endpointFingerprint, transport: auditTransportPart(transfer.authority) }] },
    }), controls, deadline);
    if (claim?.status === 'existing') throw operationError('UNKNOWN', 'Git auxiliary audit identity is already in use', 409);
    let failure: unknown;
    try {
      await awaitMutation(() => audit.start(id), controls, deadline);
      const current = await authority(plan, kind, rawEndpoint, controls, deadline, lfsDerivedFromRemote);
      if (!same(transfer.authority, current)) throw operationError('REMOTE_CHANGED', 'Git auxiliary endpoint grant changed', 409);
      return await work(mark);
    } catch (error) { failure = error; throw error; }
    finally {
      const interrupted = isRecord(failure) && (failure.cancelled || failure.timedOut);
      await awaitPhase(() => audit.finish(id, {
        state: !failure ? 'succeeded' : interrupted ? 'cancelled' : 'failed',
        errorCode: failure ? hydrationError(failure).error.code : null,
        steps: transferred ? ['validated', 'transferred'] : ['validated'],
      }), undefined, Date.now() + cleanupTimeoutMs).catch(() => {
        if (!failure) throw operationError('UNKNOWN', 'Git auxiliary audit completion failed', 500);
      });
    }
  }
  const auxiliaryTransfer: Transfer = (transfer, plan, controls, args, context, deadline, { ownAudit = false } = {}) =>
    audited(transfer, plan, controls, deadline, ownAudit, async mark => {
      const result = await commandResult(transfer.auxiliaryPlan, controls, args, context, deadline, { transfer: true });
      mark();
      return result;
    });
  return {
    auxiliaryTransfer,
    async fetchLfsObjects({ transfer, hydrationPlan: plan, controls, remoteName, sshRemote, context, deadline }) {
      const { auxiliaryPlan } = transfer;
      const endpoint = auxiliaryPlan.rawEndpoint;
      const args = (url: string) => ['-c', `lfs.url=${url}`, 'lfs', 'fetch', remoteName, 'HEAD'];
      const other = await audited(transfer, plan, controls, deadline, false, async mark => {
        const login = sshRemote ? await requestSshLfsLogin(context, sshRemote, endpoint, (args, env) =>
          run({ cwd: auxiliaryPlan.directory, args, env, controls, deadline })) : null;
        if (login && login.endpoint !== endpoint) {
          const current = await authority(plan, 'lfs', login.endpoint, controls, deadline).catch(error => {
            if (error?.code === 'GIT_AUXILIARY_AUTHORIZATION_REQUIRED') return null;
            throw error;
          });
          if (current?.transportMode === 'system') return { login, current };
        }
        const ready = login?.endpoint === endpoint ? withLfsLogin(context, login) : context;
        await commandResult(auxiliaryPlan, controls, args(endpoint), ready, deadline, { transfer: true });
        mark();
        return null;
      });
      if (!other) return;
      const { login, current } = other;
      await auxiliaryTransfer({ ...transfer, authority: current,
        auxiliaryPlan: { ...auxiliaryPlan, rawEndpoint: login.endpoint, lfsDerivedFromRemote: undefined } },
      plan, controls, args(login.endpoint), withLfsLogin(context, login), deadline, { ownAudit: true });
    },
  };
};
