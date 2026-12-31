import { z } from 'zod';
import type { RelayIdentity } from '../relay/identity.js';
import type { RequestHandler } from '../shared/http-contracts.js';
import type { JsonValue } from '../shared/json-values.js';
import { type MovedSessions } from './moved-sessions.js';
export declare const MOVE_PEER_ROUTE = "/api/openchamber/node/session-move/v3";
export declare const moveProjectsSchema: z.ZodArray<z.ZodObject<{
    directory: z.ZodString;
    name: z.ZodString;
    identity: z.ZodString;
}, z.core.$strip>>;
export declare const moveTargetProjectsSchema: z.ZodArray<z.ZodObject<{
    directory: z.ZodString;
    name: z.ZodString;
    identity: z.ZodString;
    holder: z.ZodNullable<z.ZodObject<{
        directory: z.ZodString;
        dirty: z.ZodBoolean;
        headMatchesCommit: z.ZodBoolean;
        diverged: z.ZodBoolean;
    }, z.core.$strip>>;
    branchDiverged: z.ZodBoolean;
    branchClash: z.ZodDefault<z.ZodOptional<z.ZodBoolean>>;
}, z.core.$strip>>;
export declare const movePlanSourceSchema: z.ZodObject<{
    identity: z.ZodString;
    branch: z.ZodNullable<z.ZodString>;
    commit: z.ZodString;
    onRemote: z.ZodBoolean;
    uncommitted: z.ZodBoolean;
    newFiles: z.ZodArray<z.ZodString>;
}, z.core.$strip>;
export declare const moveSnapshotSchema: z.ZodObject<{
    exported: z.ZodObject<{
        info: z.ZodObject<{
            id: z.ZodString;
            parentID: z.ZodOptional<z.ZodString>;
            location: z.ZodOptional<z.ZodObject<{
                directory: z.ZodString;
            }, z.core.$catchall<z.ZodJSONSchema>>>;
            metadata: z.ZodOptional<z.ZodRecord<z.ZodString, z.ZodJSONSchema>>;
        }, z.core.$catchall<z.ZodJSONSchema>>;
        messages: z.ZodArray<z.ZodRecord<z.ZodString, z.ZodJSONSchema>>;
    }, z.core.$strip>;
    state: z.ZodObject<{
        checkout: z.ZodString;
        projectRoot: z.ZodString;
        branch: z.ZodNullable<z.ZodString>;
        commit: z.ZodString;
        onRemote: z.ZodBoolean;
        patch: z.ZodString;
        untracked: z.ZodArray<z.ZodObject<{
            path: z.ZodString;
            content: z.ZodString;
            mode: z.ZodNumber;
        }, z.core.$strip>>;
    }, z.core.$strip>;
    identity: z.ZodString;
    relative: z.ZodString;
    digest: z.ZodString;
    origin: z.ZodObject<{
        serverId: z.ZodNullable<z.ZodString>;
        label: z.ZodString;
    }, z.core.$strip>;
}, z.core.$strip>;
export declare const movePeerSchema: z.ZodDiscriminatedUnion<[z.ZodObject<{
    sessionId: z.ZodString;
    action: z.ZodLiteral<"plan">;
}, z.core.$strip>, z.ZodObject<{
    action: z.ZodLiteral<"projects">;
    identity: z.ZodString;
}, z.core.$strip>, z.ZodObject<{
    action: z.ZodLiteral<"plan-target">;
    identity: z.ZodString;
    branch: z.ZodNullable<z.ZodString>;
    commit: z.ZodString;
}, z.core.$strip>, z.ZodObject<{
    sessionId: z.ZodString;
    operation: z.ZodUUID;
    action: z.ZodLiteral<"capture">;
    push: z.ZodBoolean;
    hubProof: z.ZodString;
}, z.core.$strip>, z.ZodObject<{
    sessionId: z.ZodString;
    operation: z.ZodUUID;
    action: z.ZodLiteral<"prepare">;
    sealed: z.ZodString;
}, z.core.$strip>, z.ZodObject<{
    sessionId: z.ZodString;
    operation: z.ZodUUID;
    action: z.ZodLiteral<"stage">;
    sealed: z.ZodString;
}, z.core.$strip>, z.ZodObject<{
    sessionId: z.ZodString;
    operation: z.ZodUUID;
    action: z.ZodLiteral<"validate">;
    digest: z.ZodString;
}, z.core.$strip>, z.ZodObject<{
    sessionId: z.ZodString;
    operation: z.ZodUUID;
    action: z.ZodLiteral<"delete-source">;
    destination: z.ZodObject<{
        nodeId: z.ZodNullable<z.ZodString>;
        machine: z.ZodString;
        sessionId: z.ZodString;
        directory: z.ZodString;
        key: z.ZodNullable<z.ZodString>;
        at: z.ZodNumber;
    }, z.core.$strip>;
}, z.core.$strip>, z.ZodObject<{
    sessionId: z.ZodString;
    operation: z.ZodUUID;
    action: z.ZodEnum<{
        "discard-target": "discard-target";
        "publish-target": "publish-target";
        "release-source": "release-source";
    }>;
}, z.core.$strip>], "action">;
export type MovePeerRequest = z.infer<typeof movePeerSchema>;
export interface MoveSessionAccess {
    openCode: (method: string, route: string, body?: JsonValue) => Promise<{
        status: number;
        body: JsonValue;
    }>;
    assertIdle: (sessionId: string) => Promise<void>;
    prepareImportDurability: () => Promise<(sessionId: string, operation: string, digest: string) => void>;
    machine: () => Promise<{
        serverId: string | null;
        label: string;
    }>;
    readProjects: () => Promise<{
        path: string;
    }[]>;
    getRelayIdentity: () => Promise<RelayIdentity>;
    openMachineFilePayload: (sealed: string, purpose: string) => Promise<JsonValue>;
}
export declare function answerMovePeer(identity: RelayIdentity, hub: string, owner: string, wire: JsonValue, participant: ReturnType<typeof createMoveParticipant>): Promise<{
    body: JsonValue;
    key: {
        kty: "EC";
        crv: "P-256";
        x: string;
        y: string;
    };
    signature: string;
}>;
export declare function assertSessionMoveWriteAllowed(pathname: string, method?: string): void;
export declare const guardMoveWriteUrl: <Result>(url: (pathname: string, prefix?: string | null) => Result) => (pathname: string, prefix?: string | null) => Result;
export declare function guardSessionMoves(journal: MovedSessions): {
    guard: RequestHandler;
    hasWrite: (id: string) => boolean;
    close: () => void;
};
export declare function createMoveParticipant(journal: MovedSessions, { openCode, assertIdle, prepareImportDurability, machine, readProjects, openMachineFilePayload }: MoveSessionAccess): (owner: string, input: MovePeerRequest, hubServerId: string) => Promise<JsonValue>;
