import { z } from 'zod';
export declare const DISPATCH_OUTBOX_HINT = "openchamber:dispatch.outbox";
export declare const outboxEntrySchema: z.ZodObject<{
    id: z.ZodString;
    hub: z.ZodString;
    recipient: z.ZodDiscriminatedUnion<[z.ZodObject<{
        kind: z.ZodLiteral<"session">;
        sessionId: z.ZodString;
    }, z.core.$strip>, z.ZodObject<{
        kind: z.ZodLiteral<"workflow-agent">;
        runId: z.ZodString;
        agentKey: z.ZodString;
    }, z.core.$strip>], "kind">;
    sessionId: z.ZodString;
    text: z.ZodString;
    description: z.ZodString;
    metadata: z.ZodObject<{
        source: z.ZodLiteral<"openchamber-session">;
        sessionID: z.ZodString;
        assignment: z.ZodOptional<z.ZodObject<{
            id: z.ZodString;
            started: z.ZodNumber;
            ended: z.ZodNumber;
            tokens: z.ZodOptional<z.ZodNumber>;
            cacheReadTokens: z.ZodOptional<z.ZodNumber>;
            cost: z.ZodOptional<z.ZodNumber>;
        }, z.core.$strip>>;
        lastReply: z.ZodOptional<z.ZodString>;
        state: z.ZodEnum<{
            cancelled: "cancelled";
            completed: "completed";
            error: "error";
        }>;
        status: z.ZodOptional<z.ZodEnum<{
            done: "done";
            failed: "failed";
            "needs-decision": "needs-decision";
            waiting: "waiting";
        }>>;
        title: z.ZodOptional<z.ZodString>;
        origin: z.ZodOptional<z.ZodObject<{
            kind: z.ZodString;
            id: z.ZodString;
            name: z.ZodString;
        }, z.core.$strip>>;
        chosenByAuto: z.ZodOptional<z.ZodLiteral<true>>;
        wakesLead: z.ZodOptional<z.ZodLiteral<true>>;
        leftover: z.ZodOptional<z.ZodLiteral<true>>;
        oneShot: z.ZodOptional<z.ZodLiteral<true>>;
        cause: z.ZodCatch<z.ZodOptional<z.ZodEnum<{
            answer: "answer";
            asks: "asks";
            hung: "hung";
            reply: "reply";
            stopped: "stopped";
            works: "works";
        }>>>;
        wait: z.ZodOptional<z.ZodObject<{
            since: z.ZodNumber;
            at: z.ZodNumber;
            minutes: z.ZodOptional<z.ZodNumber>;
            first: z.ZodOptional<z.ZodNumber>;
            on: z.ZodOptional<z.ZodArray<z.ZodObject<{
                kind: z.ZodEnum<{
                    job: "job";
                    session: "session";
                    shell: "shell";
                    subagent: "subagent";
                    wait: "wait";
                    workflow: "workflow";
                }>;
                id: z.ZodString;
                label: z.ZodString;
                lastOutputAt: z.ZodOptional<z.ZodNumber>;
                ended: z.ZodOptional<z.ZodLiteral<true>>;
            }, z.core.$strip>>>;
            reports: z.ZodNumber;
            waitingFor: z.ZodString;
            escalated: z.ZodOptional<z.ZodLiteral<true>>;
        }, z.core.$strip>>;
        outcome: z.ZodOptional<z.ZodUnknown>;
    }, z.core.$strip>;
    wake: z.ZodBoolean;
    at: z.ZodString;
    acked: z.ZodBoolean;
    ackedAt: z.ZodOptional<z.ZodString>;
    final: z.ZodOptional<z.ZodLiteral<true>>;
}, z.core.$strip>;
export type OutboxEntry = z.infer<typeof outboxEntrySchema>;
export interface DispatchOutboxStore {
    write(entry: OutboxEntry): Promise<void>;
    list(hub: string): Promise<OutboxEntry[]>;
    page(hub: string, after: string | null): Promise<{
        entries: OutboxEntry[];
        next: string | null;
    }>;
    ack(hub: string, ids: readonly string[]): Promise<number>;
}
export declare function createDispatchOutboxStore({ dataDir, onWrite, now, logger }: {
    dataDir: string;
    onWrite?: (hub: string) => void;
    now?: () => number;
    logger?: {
        warn?: (message: string) => void;
    };
}): DispatchOutboxStore;
