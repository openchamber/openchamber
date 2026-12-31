import type { AuditPlan } from '../source-control/audit-storage.js';
import type { AuxiliaryAuthority, ExecutionControls, HydrationPlan, NetworkOperationsOptions, RunOptions, RunResult, TransportContext, TransportPlan } from './network-execution-contracts.js';
export type AuxiliaryPlan = TransportPlan & {
    rawEndpoint: string;
    auxiliaryKind: 'submodule' | 'lfs';
};
interface AuxiliaryTransfer {
    authority: AuxiliaryAuthority;
    auxiliaryPlan: AuxiliaryPlan;
    foundAfterPlanning: boolean;
}
interface AuxiliaryTransferDependencies {
    auditStore: NetworkOperationsOptions['auditStore'];
    runtimeIdentity: AuditPlan['runtime'] | undefined;
    cleanupTimeoutMs: number;
    auditTransportPart: (authority: AuxiliaryAuthority) => Extract<AuditPlan['transportReference'], {
        kind: 'managed' | 'anonymous' | 'system';
    }>;
    currentAuxiliaryAuthority: (plan: HydrationPlan, kind: 'submodule' | 'lfs', rawEndpoint: string, controls: ExecutionControls, deadline: number, derivedFromRemote?: string) => Promise<AuxiliaryAuthority>;
    sameAuxiliaryAuthority: (left: AuxiliaryAuthority, right: AuxiliaryAuthority) => boolean;
    commandResult: (plan: AuxiliaryPlan, controls: ExecutionControls, args: string[], context: TransportContext, deadline: number, options: {
        transfer: true;
    }) => Promise<RunResult>;
    run: (options: RunOptions & {
        rawOutput?: false;
    }) => Promise<RunResult>;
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
export declare const createAuxiliaryTransfers: ({ auditStore, runtimeIdentity, cleanupTimeoutMs, auditTransportPart, currentAuxiliaryAuthority, sameAuxiliaryAuthority, commandResult, run, }: AuxiliaryTransferDependencies) => {
    auxiliaryTransfer: (transfer: AuxiliaryTransfer, hydrationPlan: HydrationPlan, controls: ExecutionControls, args: string[], context: TransportContext, deadline: number, { ownAudit }?: {
        ownAudit?: boolean;
    }) => Promise<RunResult>;
    fetchLfsObjects: (input: LfsFetch) => Promise<void>;
};
export {};
