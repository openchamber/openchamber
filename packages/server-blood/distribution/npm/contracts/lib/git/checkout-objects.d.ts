import type { CheckoutObjectsPlan, Completion, ExecutionControls, ExecutionPlan, LeasedTransportContext, NetworkOperationsOptions, RepositoryAuthority, TransportContext, TransportPlan } from './network-execution-contracts.js';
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
    commandResult: (plan: CheckoutObjectsPlan, controls: ExecutionControls, args: string[], context: TransportContext, deadline: number, options: {
        transfer: boolean;
        input: Buffer;
    }) => Promise<object>;
    authorityCode: (cause: unknown) => string;
    cancellationResult: (plan: CheckoutObjectsPlan, controls: ExecutionControls, cause: unknown) => Completion;
    safeRevoke: (context: LeasedTransportContext | undefined, operationId: string) => Promise<boolean>;
    platform: NodeJS.Platform;
}
export declare const isCheckoutObjectsPlan: (plan: ExecutionPlan | TransportPlan) => plan is CheckoutObjectsPlan;
export declare const createCheckoutObjectTransfer: ({ validateGitTransportContext, transport, commandResult, authorityCode, cancellationResult, safeRevoke, platform, }: CheckoutObjectTransferDependencies) => {
    plan(input: CheckoutObjectsInput, operationId: string, target: CheckoutObjectsPlan['target']): Promise<CheckoutObjectsPlan>;
    execute(plan: CheckoutObjectsPlan, controls: ExecutionControls, deadline: number): Promise<Completion>;
};
export {};
