import type { RelayIdentity } from '../relay/identity.js';
import type { PrepareMachineFileSeal } from '../nodes/file-sealing.js';
import type { JsonValue } from '../shared/json-values.js';
import { type MoveDestination } from './intake.js';
import { type MovedSessions } from './moved-sessions.js';
import { type RequestNode } from './node-call.js';
export type MoveMachine = {
    id: string | null;
    name: string;
};
export declare function createMoveCoordinator({ journal, requestNode, local, prepareMachineFileSeal, getRelayIdentity, openMachineFilePayload, nodeServerId, targetCapabilities, rereadNodeProjects, logger }: {
    journal: MovedSessions;
    requestNode: RequestNode;
    local: (request: JsonValue) => Promise<JsonValue>;
    prepareMachineFileSeal: PrepareMachineFileSeal;
    getRelayIdentity: () => Promise<RelayIdentity>;
    openMachineFilePayload: (sealed: string, purpose: string) => Promise<JsonValue>;
    nodeServerId: (id: string) => Promise<string | null>;
    targetCapabilities?: ((id: string) => Promise<readonly string[] | null>) | undefined;
    rereadNodeProjects?: ((id: string) => void) | undefined;
    logger?: Pick<Console, 'warn'>;
}): {
    plan: (source: MoveMachine, target: MoveMachine, sessionId: string) => Promise<{
        identity: string;
        branch: string | null;
        commit: string;
        onRemote: boolean;
        uncommitted: boolean;
        newFiles: string[];
        needsPush: boolean;
        canPush: boolean;
        worktreeSupported: boolean;
        checkouts: {
            directory: string;
            name: string;
            identity: string;
        }[];
    }>;
    recover: () => Promise<void>;
    close: () => void;
    move(source: MoveMachine, target: MoveMachine, sessionId: string, projectDirectory: string, push: boolean, destination?: MoveDestination): Promise<{
        nodeId: string | null;
        machine: string;
        sessionId: string;
        directory: string;
        key: string | null;
        at: number;
        pushed: boolean;
    } | null>;
};
