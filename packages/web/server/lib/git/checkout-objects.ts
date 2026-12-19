import { operationError } from './network-phase.js';
import type {
  CheckoutObjectsPlan, Completion, ExecutionControls, ExecutionPlan, LeasedTransportContext,
  NetworkOperationsOptions, RepositoryAuthority, TransportContext, TransportPlan,
} from './network-execution-contracts.js';

export interface CheckoutObjectsInput {
  directory: string;
  remoteName: string;
  endpoint: string;
  protocol: string;
  objectIds: readonly string[];
  repositoryAuthority: RepositoryAuthority;
  confirm: () => Promise<void>;
}

interface CheckoutObjectTransferDependencies {
  validateGitTransportContext: NonNullable<NetworkOperationsOptions['validateGitTransportContext']>;
  transport: (plan: TransportPlan, controls: ExecutionControls, deadline: number) => Promise<LeasedTransportContext>;
  commandResult: (plan: CheckoutObjectsPlan, controls: ExecutionControls, args: string[], context: TransportContext, deadline: number,
    options: { transfer: boolean; input: Buffer }) => Promise<object>;
  authorityCode: (cause: unknown) => string;
  cancellationResult: (plan: CheckoutObjectsPlan, controls: ExecutionControls, cause: unknown) => Completion;
  safeRevoke: (context: LeasedTransportContext | undefined, operationId: string) => Promise<boolean>;
  platform: NodeJS.Platform;
}

type TransferFailure = { code?: unknown; cancelled?: unknown; timedOut?: unknown };
const isTransferFailure = (value: unknown): value is TransferFailure => value !== null && value !== undefined;
const failureFields = <Value>(value: Value): TransferFailure => isTransferFailure(value) ? value : {};

const CONFLICT_CODES = new Set<unknown>(['STALE_REPOSITORY', 'STALE_BINDING', 'STALE_CONFIG', 'REMOTE_CHANGED']);
const FAILURE_CODES = new Set<unknown>(['AUTHENTICATION_REQUIRED', 'AUTHENTICATION_FAILED', 'RUNTIME_UNSUPPORTED']);

export const isCheckoutObjectsPlan = (plan: ExecutionPlan | TransportPlan): plan is CheckoutObjectsPlan => 'objectIds' in plan;

export const createCheckoutObjectTransfer = ({
  validateGitTransportContext, transport, commandResult, authorityCode, cancellationResult, safeRevoke, platform,
}: CheckoutObjectTransferDependencies) => {
  const readAuthority = async ({ directory, remoteName, repositoryAuthority }: Pick<CheckoutObjectsPlan, 'directory' | 'remoteName' | 'repositoryAuthority'>) => {
    try {
      return await validateGitTransportContext({
        directory,
        repositoryId: repositoryAuthority.repositoryId,
        bindingRevision: repositoryAuthority.bindingRevision,
        configRevision: repositoryAuthority.configRevision,
        remote: remoteName,
        endpointKind: 'fetch',
      });
    } catch (error) {
      throw operationError(authorityCode(error), 'Checkout file transfer authority changed', 409);
    }
  };

  const assertUnchanged = async (plan: CheckoutObjectsPlan) => {
    await plan.confirm();
    const current = await readAuthority(plan);
    if (current.endpoint !== plan.rawEndpoint || current.endpointFingerprint !== plan.endpointFingerprint
      || current.transportMode !== plan.transportMode || current.transportRevision !== plan.transportRevision
      || current.credentialId !== plan.credentialId) {
      throw operationError('REMOTE_CHANGED', 'Checkout file transfer authority changed', 409);
    }
  };

  const hardened = (context: LeasedTransportContext, plan: CheckoutObjectsPlan): TransportContext => ({
    secrets: context.secrets,
    env: {
      ...context.env,
      GIT_ALLOW_PROTOCOL: plan.transportMode === 'system' ? plan.protocol : context.env.GIT_ALLOW_PROTOCOL,
      GIT_TERMINAL_PROMPT: '0',
      GIT_NO_LAZY_FETCH: '1',
      GIT_NO_REPLACE_OBJECTS: '1',
      GIT_LFS_SKIP_SMUDGE: '1',
    },
    configArgs: [
      ...context.configArgs,
      '-c', `core.hooksPath=${platform === 'win32' ? 'NUL' : '/dev/null'}`,
      '-c', 'core.fsmonitor=false',
      '-c', 'protocol.ext.allow=never',
    ],
  });

  return {
    async plan(input: CheckoutObjectsInput, operationId: string, target: CheckoutObjectsPlan['target']): Promise<CheckoutObjectsPlan> {
      const authority = await readAuthority(input);
      if (authority.endpoint !== input.endpoint) {
        throw operationError('REMOTE_CHANGED', 'The partial-clone source is not the remote access was approved for', 409);
      }
      return {
        operationId,
        target,
        directory: input.directory,
        remoteName: input.remoteName,
        rawEndpoint: input.endpoint,
        endpointFingerprint: authority.endpointFingerprint,
        protocol: input.protocol,
        objectIds: input.objectIds,
        repositoryAuthority: input.repositoryAuthority,
        transportMode: authority.transportMode,
        transportRevision: authority.transportRevision,
        credentialId: authority.credentialId,
        confirm: input.confirm,
      };
    },

    async execute(plan: CheckoutObjectsPlan, controls: ExecutionControls, deadline: number): Promise<Completion> {
      let context: LeasedTransportContext | undefined;
      try {
        await assertUnchanged(plan);
        await controls.markStepCompleted('validated');
        context = await transport({
          operationId: plan.operationId,
          directory: plan.directory,
          rawEndpoint: plan.rawEndpoint,
          transportMode: plan.transportMode,
          credentialId: plan.credentialId,
          target: { operation: 'clone' },
        }, { ...controls, updateTransportMetadata: () => {} }, deadline);
        await controls.markStepCompleted('authenticated');
        await assertUnchanged(plan);
        await commandResult(plan, controls, [
          'fetch', '--no-tags', '--no-write-fetch-head', '--recurse-submodules=no', '--filter=blob:none', '--stdin', '--', plan.rawEndpoint,
        ], hardened(context, plan), deadline, { transfer: true, input: Buffer.from(`${plan.objectIds.join('\n')}\n`) });
        await controls.markStepCompleted('transferred');
        return { state: 'succeeded' };
      } catch (cause) {
        const error = failureFields(cause);
        if (error.cancelled || error.timedOut || controls.isCancellationRequested()) return cancellationResult(plan, controls, cause);
        if (CONFLICT_CODES.has(error.code)) {
          return { state: 'conflicted', error: { code: error.code, message: 'Checkout file transfer authority changed' } };
        }
        return { state: 'failed', error: {
          code: FAILURE_CODES.has(error.code) ? error.code : 'TRANSPORT_FAILED', message: 'Checkout files could not be downloaded',
        } };
      } finally {
        await safeRevoke(context, plan.operationId);
      }
    },
  };
};
