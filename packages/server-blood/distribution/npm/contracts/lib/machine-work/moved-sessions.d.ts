import { z } from 'zod';
export declare const moveSessionId: z.ZodString;
export declare const moveOperationId: z.ZodUUID;
export declare const movedSchema: z.ZodObject<{
    nodeId: z.ZodNullable<z.ZodString>;
    machine: z.ZodString;
    sessionId: z.ZodString;
    directory: z.ZodString;
    key: z.ZodNullable<z.ZodString>;
    at: z.ZodNumber;
}, z.core.$strip>;
export type MovedTo = z.infer<typeof movedSchema>;
declare const jobSchema: z.ZodDiscriminatedUnion<[z.ZodObject<{
    sessionId: z.ZodString;
    source: z.ZodNullable<z.ZodString>;
    target: z.ZodNullable<z.ZodString>;
    copyId: z.ZodString;
    phase: z.ZodEnum<{
        locking: "locking";
        staging: "staging";
    }>;
}, z.core.$strip>, z.ZodObject<{
    sessionId: z.ZodString;
    source: z.ZodNullable<z.ZodString>;
    target: z.ZodNullable<z.ZodString>;
    copyId: z.ZodString;
    phase: z.ZodLiteral<"commit">;
    destination: z.ZodObject<{
        nodeId: z.ZodNullable<z.ZodString>;
        machine: z.ZodString;
        sessionId: z.ZodString;
        directory: z.ZodString;
        key: z.ZodNullable<z.ZodString>;
        at: z.ZodNumber;
    }, z.core.$strip>;
    pushed: z.ZodBoolean;
    durable: z.ZodOptional<z.ZodLiteral<true>>;
}, z.core.$strip>], "phase">;
export type MoveJob = z.infer<typeof jobSchema>;
declare const participantSchema: z.ZodObject<{
    sessionId: z.ZodString;
    owner: z.ZodString;
    phase: z.ZodEnum<{
        "checkout-ready": "checkout-ready";
        deleted: "deleted";
        deleting: "deleting";
        discarded: "discarded";
        discarding: "discarding";
        importing: "importing";
        prepared: "prepared";
        preparing: "preparing";
        released: "released";
        source: "source";
    }>;
    digest: z.ZodOptional<z.ZodString>;
    directory: z.ZodOptional<z.ZodString>;
    checkoutRollback: z.ZodOptional<z.ZodDiscriminatedUnion<[z.ZodObject<{
        kind: z.ZodLiteral<"worktree">;
        project: z.ZodString;
        directory: z.ZodString;
        createdBranch: z.ZodOptional<z.ZodString>;
        createdTip: z.ZodOptional<z.ZodString>;
        rewind: z.ZodOptional<z.ZodObject<{
            branch: z.ZodString;
            head: z.ZodString;
            appliedHead: z.ZodString;
        }, z.core.$strip>>;
    }, z.core.$strip>, z.ZodObject<{
        kind: z.ZodLiteral<"checkout">;
        directory: z.ZodString;
        head: z.ZodString;
        appliedHead: z.ZodString;
        tracked: z.ZodArray<z.ZodString>;
        added: z.ZodArray<z.ZodString>;
        newDirectories: z.ZodArray<z.ZodString>;
    }, z.core.$strip>], "kind">>;
}, z.core.$strip>;
export type MoveParticipant = z.infer<typeof participantSchema>;
export declare class MoveJournalWriteError extends Error {
}
export declare function createMovedSessions(dataDir: string): {
    getLocal: (sessionId: string) => MovedTo | null;
    isWritable: () => boolean;
    confirmDurable(): void;
    get: (sessionId: string) => MovedTo | null;
    isMoving: (sessionId: string) => boolean;
    isCheckoutMoving(directory: string, except: string): boolean;
    participant: (operation: string) => MoveParticipant | undefined;
    job: (operation: string) => MoveJob | undefined;
    jobs: () => [string, {
        sessionId: string;
        source: string | null;
        target: string | null;
        copyId: string;
        phase: "locking" | "staging";
    } | {
        sessionId: string;
        source: string | null;
        target: string | null;
        copyId: string;
        phase: "commit";
        destination: {
            nodeId: string | null;
            machine: string;
            sessionId: string;
            directory: string;
            key: string | null;
            at: number;
        };
        pushed: boolean;
        durable?: true | undefined;
    }][];
    saveJob: (operation: string, job: MoveJob) => void;
    finishJob(operation: string, redirect?: MovedTo): void;
    saveParticipant(operation: string, participant: MoveParticipant, redirect?: MovedTo): void;
};
export type MovedSessions = ReturnType<typeof createMovedSessions>;
export {};
