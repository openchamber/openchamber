import type { SessionInfo, SessionUpdateInput } from '@opencode/client';
import type { MetadataDecider, SessionMetadata } from './session-metadata-store.js';
import type { SessionClient } from './opencode-client-contract.js';
type ForkMessage = {
    id: string;
    role: string;
    createdAt: number;
};
export declare const listForkMessages: (client: SessionClient, sessionID: string) => Promise<ForkMessage[]>;
interface ForkGoalPatch {
    status?: 'paused';
    statusReason?: string;
    objective?: string;
    objectiveFile?: false;
}
interface ForkNamespacePatch {
    [key: string]: null | ForkGoalPatch | undefined;
    goal?: ForkGoalPatch;
}
export declare const sourceOwnedLinksPatch: (metadata: SessionInfo['metadata']) => ForkNamespacePatch | null;
export declare const inheritedFromParentPatch: (parentMetadata: SessionMetadata | null | undefined) => MetadataDecider;
export declare const dropInheritedReportRule: (client: {
    session: Pick<SessionClient['session'], 'get' | 'update'>;
}, sessionID: string) => Promise<boolean>;
interface ForkInheritanceOptions<ObjectiveResult, MetadataResult, PermissionsResult> {
    sourceSessionID: string;
    fork: Pick<SessionInfo, 'id' | 'metadata' | 'permissions'>;
    readObjective: (sessionID: string) => Promise<string | null>;
    writeObjective: (sessionID: string, content: string) => Promise<ObjectiveResult>;
    writeMetadata: (sessionID: string, patch: {
        openchamber: ForkNamespacePatch;
    }) => Promise<MetadataResult>;
    writePermissions?: ((sessionID: string, permissions: SessionUpdateInput['permissions']) => Promise<PermissionsResult>) | null;
    readMessages: (sessionID: string) => Promise<readonly ForkMessage[]>;
    updatePins: (sessionID: string, decide: MetadataDecider) => Promise<void>;
}
export declare const applyForkInheritance: <ObjectiveResult, MetadataResult, PermissionsResult>({ sourceSessionID, fork, readObjective, writeObjective, writeMetadata, writePermissions, readMessages, updatePins }: ForkInheritanceOptions<ObjectiveResult, MetadataResult, PermissionsResult>) => Promise<void>;
export {};
