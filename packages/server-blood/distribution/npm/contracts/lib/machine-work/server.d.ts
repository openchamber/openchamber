import { type AccountKeysRuntime } from '../../vendor/account-core/index.js';
import { type PrepareMachineFileSeal } from '../nodes/file-sealing.js';
import type { Application, ExpressFactory } from '../shared/http-contracts.js';
import { type NodesHost } from '../nodes/host.js';
import type { NodeRecord } from '../nodes/registry.js';
import { type RequestNode } from './node-call.js';
import { type MoveSessionAccess } from './move-participant.js';
export interface MachineWorkDependencies {
    requestNode: RequestNode;
    prepareMachineFileSeal: PrepareMachineFileSeal;
    isKnownNode: (nodeId: string) => Promise<boolean>;
    knownNodes: () => Promise<NodeRecord[]>;
    liveOfNode?: NodesHost['liveOf'] | undefined;
    demandNodeStatus?: NodesHost['demandStatus'] | undefined;
    rereadNodeProjects?: NodesHost['rereadProjects'] | undefined;
    validateDirectory: (directory: string) => Promise<string | null>;
    dataDir: string;
    sessions: MoveSessionAccess;
    accountKeys: () => AccountKeysRuntime | null;
    accountEmail: () => string | null;
    logger?: Pick<Console, 'warn' | 'info'>;
}
export declare function createMachineWork({ requestNode, prepareMachineFileSeal, isKnownNode, knownNodes, liveOfNode, demandNodeStatus, rereadNodeProjects, validateDirectory, dataDir, sessions, accountKeys, accountEmail, logger }: MachineWorkDependencies): {
    registerRoutes: (app: Application, express: ExpressFactory) => void;
    guardMovedSessions: import("../shared/http-contracts.js").RequestHandler;
    close: () => void;
};
