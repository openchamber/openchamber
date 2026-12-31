import { NodeError } from './errors.js';
import type { NodesHost } from './host.js';
import type { NodeRecord, NodeRegistry } from './registry.js';
export declare class MachineFileSealError extends NodeError {
    readonly status: number;
    constructor(code: string, message: string, status?: number);
}
export declare const machineKeyChanged: (machine: string) => MachineFileSealError;
export declare const machineFilesNeedUpdate: (machine: string) => MachineFileSealError;
export declare const verifyFileKeyAnswer: (text: string, node: Pick<NodeRecord, 'serverId' | 'name'>) => Promise<{
    kty: "EC";
    crv: "P-256";
    x: string;
    y: string;
}>;
export declare const sameMachineFileKey: (a: NonNullable<NodeRecord['fileKey']>, b: NonNullable<NodeRecord['fileKey']>) => boolean;
export declare const createMachineFileSealing: ({ registry, request }: {
    registry: Pick<NodeRegistry, 'list' | 'update'>;
    request: NodesHost['request'];
}) => (nodeId: string, kind?: 'project-files' | 'session-move') => Promise<(payload: import("../shared/json-values.js").JsonValue, purpose: string) => Promise<{
    sealed: string;
}>>;
export type PrepareMachineFileSeal = ReturnType<typeof createMachineFileSealing>;
