import { binding } from '../../native.js';
import { isRecord, isString } from '../shared/guards.js';
import { operationError } from './network-phase.js';
import type { CheckoutObjectsPlan, Completion, LeasedTransportContext, TransportContext } from './network-execution-contracts.js';
export type { CheckoutObjectsInput } from '../../../contracts/lib/git/checkout-objects.js';
type API = typeof import('../../../contracts/lib/git/checkout-objects.js');
type Dependencies = Parameters<API['createCheckoutObjectTransfer']>[0];
type Authority = Awaited<ReturnType<Dependencies['validateGitTransportContext']>>;
const matches = binding<(current: Authority, plan: CheckoutObjectsPlan) => boolean>('git.objectAuthority');
const failure = binding<(code: string | undefined) => Completion>('git.objectFailure');
const environment = binding<(lease: LeasedTransportContext, plan: CheckoutObjectsPlan, platform: string) => TransportContext>('git.objectContext');
const changed = 'Checkout file transfer authority changed';
export const isCheckoutObjectsPlan: API['isCheckoutObjectsPlan'] = (plan): plan is CheckoutObjectsPlan => 'objectIds' in plan;
export const createCheckoutObjectTransfer: API['createCheckoutObjectTransfer'] = ({
  validateGitTransportContext: validate, transport, commandResult, cancellationResult, authorityCode, safeRevoke, platform,
}) => {
  async function authority({ directory, repositoryAuthority, remoteName }: Pick<CheckoutObjectsPlan, 'directory' | 'repositoryAuthority' | 'remoteName'>) {
    const { repositoryId, bindingRevision, configRevision } = repositoryAuthority;
    try { return await validate({ directory, repositoryId, bindingRevision, configRevision, remote: remoteName, endpointKind: 'fetch' }); }
    catch (cause) { throw operationError(authorityCode(cause), changed, 409); }
  }
  async function verify(plan: CheckoutObjectsPlan) {
    await plan.confirm();
    if (!matches(await authority(plan), plan)) throw operationError('REMOTE_CHANGED', changed, 409);
  }
  return {
    async plan(input, operationId, target) {
      const { endpoint, endpointFingerprint, transportMode, transportRevision, credentialId } = await authority(input);
      if (endpoint !== input.endpoint) throw operationError('REMOTE_CHANGED', 'The partial-clone source is not the remote access was approved for', 409);
      const { directory, remoteName, protocol, objectIds, repositoryAuthority, confirm } = input;
      return { operationId, target, directory, remoteName, rawEndpoint: endpoint, endpointFingerprint, protocol, objectIds,
        repositoryAuthority, transportMode, transportRevision, credentialId, confirm };
    },
    async execute(plan, controls, deadline) {
      let lease: LeasedTransportContext | undefined;
      const { operationId, directory, rawEndpoint, transportMode, credentialId } = plan;
      try {
        await verify(plan);
        await controls.markStepCompleted('validated');
        lease = await transport({ operationId, directory, rawEndpoint, transportMode, credentialId, target: { operation: 'clone' } },
          { ...controls, updateTransportMetadata: () => undefined }, deadline);
        await controls.markStepCompleted('authenticated');
        await verify(plan);
        await commandResult(plan, controls, ['fetch', '--no-tags', '--no-write-fetch-head', '--recurse-submodules=no',
          '--filter=blob:none', '--stdin', '--', rawEndpoint], environment(lease, plan, platform), deadline,
          { transfer: true, input: Buffer.from(`${plan.objectIds.join('\n')}\n`) });
        await controls.markStepCompleted('transferred');
        return { state: 'succeeded' };
      } catch (cause) {
        const error = isRecord(cause) ? cause : null;
        if (error?.cancelled || error?.timedOut || controls.isCancellationRequested()) return cancellationResult(plan, controls, cause);
        return failure(isString(error?.code) ? error.code : undefined);
      } finally { await safeRevoke(lease, operationId); }
    },
  };
};
