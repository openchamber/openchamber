import { z } from 'zod';
import { type SessionActivityOptions } from '../opencode/session-activity.js';
export declare const MAX_ROUNDS = 5;
export declare const FINAL_MARKER_CLEAN = "FINAL_REVIEW_STATUS: no_remaining_findings";
export declare const FINAL_MARKER_DISPUTED = "FINAL_REVIEW_STATUS: disputed";
export declare const LOOP_RULES = "This review is part of an automatic review loop. End your response with one of these exact final lines when it applies:\nFINAL_REVIEW_STATUS: no_remaining_findings\nwhen no blocker or non-blocker finding remains open. Nits never keep the loop going: list them if useful and still end with that line.\nFINAL_REVIEW_STATUS: disputed\nwhen every finding still open is one the implementer declined, you already answered that decline once, and you still disagree. The user decides those, and reads only this part: just above that line, write a line \"Disputed findings:\" and then, for each such finding, the implementer's position and yours in two or three plain lines each.\nWhile a blocker or non-blocker remains open for any other reason, leave the final line out.";
declare const startInputSchema: z.ZodObject<{
    originalSessionID: z.ZodString;
    reviewSessionID: z.ZodString;
    directory: z.ZodString;
    handoff: z.ZodOptional<z.ZodObject<{
        text: z.ZodString;
        instructions: z.ZodString;
    }, z.core.$strip>>;
    prompts: z.ZodObject<{
        reviewStart: z.ZodString;
        reviewRules: z.ZodString;
        feedbackToImplementer: z.ZodString;
        responseToReviewer: z.ZodString;
    }, z.core.$strip>;
}, z.core.$strip>;
declare const runSchema: z.ZodObject<{
    originalSessionID: z.ZodString;
    reviewSessionID: z.ZodString;
    directory: z.ZodString;
    status: z.ZodEnum<{
        clean: "clean";
        disputed: "disputed";
        failed: "failed";
        limit: "limit";
        running: "running";
        stopped: "stopped";
    }>;
    step: z.ZodEnum<{
        handoff: "handoff";
        implement: "implement";
        review: "review";
    }>;
    round: z.ZodNumber;
    prompts: z.ZodObject<{
        reviewStart: z.ZodString;
        reviewRules: z.ZodString;
        feedbackToImplementer: z.ZodString;
        responseToReviewer: z.ZodString;
    }, z.core.$strip>;
    send: z.ZodNullable<z.ZodObject<{
        sessionID: z.ZodString;
        text: z.ZodString;
        context: z.ZodArray<z.ZodString>;
        messageID: z.ZodOptional<z.ZodString>;
        contextIDs: z.ZodOptional<z.ZodArray<z.ZodString>>;
        afterIdleID: z.ZodOptional<z.ZodNullable<z.ZodString>>;
        settle: z.ZodOptional<z.ZodLiteral<"clean">>;
    }, z.core.$strip>>;
    awaiting: z.ZodNullable<z.ZodObject<{
        sessionID: z.ZodString;
        afterIdleID: z.ZodNullable<z.ZodString>;
    }, z.core.$strip>>;
    error: z.ZodOptional<z.ZodString>;
    dispute: z.ZodOptional<z.ZodString>;
    startedAt: z.ZodNumber;
    updatedAt: z.ZodNumber;
}, z.core.$strip>;
type Run = z.infer<typeof runSchema>;
type RunStatus = Run['status'];
export type PublicRun = Pick<Run, 'originalSessionID' | 'reviewSessionID' | 'directory' | 'status' | 'step' | 'round' | 'startedAt' | 'updatedAt' | 'error' | 'dispute'> & {
    maxRounds: number;
};
export interface ReviewSnapshot {
    revision: number;
    runs: PublicRun[];
}
interface HubEvent {
    translated?: () => {
        type: string;
    }[];
}
export interface AutoReviewOptions {
    globalEventHub: {
        subscribeEvent: (handler: (event: HubEvent | null | undefined) => void) => () => void;
        subscribeStatus: (handler: (status: {
            type: string;
        } | null | undefined) => void) => () => void;
        isConnected?: () => boolean;
    };
    buildOpenCodeUrl: (route: string, query: string) => string | URL;
    getOpenCodeAuthHeaders: () => Record<string, string>;
    knownWalkLink?: SessionActivityOptions['knownWalkLink'];
    sessionKnowledgeRuntime?: {
        sync: (sessionID: string, directory: string) => Promise<boolean>;
    } | null;
    broadcastUiEvent?: (event: {
        type: 'openchamber:auto-review.updated';
        properties: {
            revision: number;
            originalSessionID: string;
            directory: string;
            run: PublicRun | null;
        };
    }) => void;
    onRunSettled?: (sessionID: string) => void;
    onRunEnded?: ((ended: {
        sessionId: string;
        directory: string;
        status: Exclude<RunStatus, 'running' | 'stopped'>;
        error: string | undefined;
    }) => void) | null;
    routeSend?: ((send: {
        sessionId: string;
        directory: string;
        text: string;
    }) => void) | null;
    dataDir: string;
    fetchImpl?: typeof fetch;
    now?: () => number;
    quietMs?: number;
    retryDelayMs?: (failures: number) => number;
    subagentRecheckMs?: number;
    settleRecheckMs?: number;
}
interface RouteResponse {
    status: (status: number) => RouteResponse;
    json: (body: ReviewSnapshot | {
        revision: number;
        run: PublicRun | null;
    } | {
        error: unknown;
    }) => void;
}
export interface AutoReviewRoutes {
    get: (path: string, handler: (request: {
        params: Record<string, string>;
    }, response: RouteResponse) => Promise<void>) => void;
    post: (path: string, handler: (request: {
        body: z.input<typeof startInputSchema>;
    }, response: RouteResponse) => Promise<void>) => void;
    delete: (path: string, handler: (request: {
        params: {
            originalSessionID: string;
        };
    }, response: RouteResponse) => Promise<void>) => void;
}
export declare const readReviewVerdict: (text: string) => {
    kind: string;
    feedback: string;
};
export declare const readDisputeSummary: (feedback: string) => string;
export declare function createAutoReviewRuntime({ globalEventHub, buildOpenCodeUrl, getOpenCodeAuthHeaders, knownWalkLink, sessionKnowledgeRuntime, broadcastUiEvent, onRunSettled, onRunEnded, routeSend, dataDir, fetchImpl, now, quietMs, retryDelayMs, subagentRecheckMs, settleRecheckMs, }: AutoReviewOptions): {
    load: () => Promise<void>;
    snapshot: () => ReviewSnapshot;
    startRun: (input: z.input<typeof startInputSchema>) => Promise<{
        revision: number;
        run: PublicRun;
    }>;
    removeRun: (originalSessionIDInput: string) => Promise<{
        revision: number;
        run: null;
    }>;
    isRunning: (sessionID: string) => boolean;
    speaksFor: (sessionID: string, turnEndedAt: number) => boolean;
    holdsDelivery: (sessionID: string) => boolean;
    hasLiveWork: () => boolean;
    startupLoad: Promise<void>;
    processPayload: (payload: {
        type: string;
    }) => void;
    start: () => () => void;
    stop: () => void;
    flush: () => Promise<void>;
};
export declare function registerAutoReviewRoutes(app: AutoReviewRoutes, runtime: ReturnType<typeof createAutoReviewRuntime>): void;
export {};
