import { z } from 'zod';
declare const delegationSchema: z.ZodObject<{
    sessionId: z.ZodString;
    nodeId: z.ZodString;
    parentSessionId: z.ZodString;
    recipient: z.ZodDiscriminatedUnion<[z.ZodObject<{
        kind: z.ZodLiteral<"session">;
        sessionId: z.ZodString;
    }, z.core.$strip>, z.ZodObject<{
        kind: z.ZodLiteral<"workflow-agent">;
        runId: z.ZodString;
        agentKey: z.ZodString;
    }, z.core.$strip>], "kind">;
    title: z.ZodOptional<z.ZodString>;
    createdAt: z.ZodString;
    closedAt: z.ZodNullable<z.ZodString>;
    owned: z.ZodOptional<z.ZodLiteral<false>>;
    returnResult: z.ZodOptional<z.ZodLiteral<false>>;
    deliveryProblemAt: z.ZodOptional<z.ZodNumber>;
}, z.core.$strip>;
type DelegationRecord = z.infer<typeof delegationSchema>;
export declare function createDelegations({ directory, now, logger }: {
    directory: string;
    now?: () => number;
    logger?: {
        warn?: (message: string) => void;
    };
}): {
    load: () => Promise<void>;
    add: (delegation: Omit<DelegationRecord, 'createdAt' | 'closedAt'>) => Promise<DelegationRecord>;
    close: (nodeId: string, sessionId: string) => Promise<undefined>;
    reopen: (nodeId: string, sessionId: string) => Promise<undefined>;
    enableDelivery: (nodeId: string, sessionId: string) => Promise<undefined>;
    deliveryFailed: (nodeId: string, sessionId: string, parentSessionId: string) => Promise<undefined>;
    deliveryRestored: (record: DelegationRecord) => Promise<undefined>;
    find: (nodeId: string, sessionId: string) => DelegationRecord | null;
    findClosed: (nodeId: string, sessionId: string) => DelegationRecord | null;
    team: () => DelegationRecord[];
    nodeOf: (sessionId: string) => string | null;
    openFor: (nodeId: string) => DelegationRecord[];
    ownedBy: (parentSessionId: string) => DelegationRecord[];
};
export type Delegations = ReturnType<typeof createDelegations>;
export {};
