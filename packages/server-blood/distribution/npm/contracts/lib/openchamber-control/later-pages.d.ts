import { z } from 'zod';
import { readPageAnswer } from './render-page.js';
import type { PrWatchEventHub } from '../pr-watch/runtime.js';
import type { DispatchResultsOptions } from '../dispatch-results/runtime.js';
export declare const LATER_PAGE_ANSWER_SOURCE = "openchamber-page-answer";
declare const answerSchema: z.ZodUnion<readonly [z.ZodObject<{
    answered: z.ZodLiteral<true>;
    summary: z.ZodString;
    data: z.ZodCatch<z.ZodJSONSchema>;
}, z.core.$strip>, z.ZodObject<{
    answered: z.ZodLiteral<false>;
    reason: z.ZodEnum<{
        declined: "declined";
        "ui-not-drawn": "ui-not-drawn";
    }>;
    errors: z.ZodOptional<z.ZodArray<z.ZodString>>;
}, z.core.$strip>]>;
declare const pageSchema: z.ZodObject<{
    sessionId: z.ZodString;
    callId: z.ZodString;
    directory: z.ZodNullable<z.ZodString>;
    title: z.ZodString;
    field: z.ZodCatch<z.ZodEnum<{
        html: "html";
        ui: "ui";
    }>>;
    question: z.ZodCatch<z.ZodString>;
    questionCaptured: z.ZodCatch<z.ZodOptional<z.ZodEnum<{
        none: "none";
        "static-text": "static-text";
        truncated: "truncated";
    }>>>;
    openedAt: z.ZodNumber;
    answer: z.ZodNullable<z.ZodUnion<readonly [z.ZodObject<{
        answered: z.ZodLiteral<true>;
        summary: z.ZodString;
        data: z.ZodCatch<z.ZodJSONSchema>;
    }, z.core.$strip>, z.ZodObject<{
        answered: z.ZodLiteral<false>;
        reason: z.ZodEnum<{
            declined: "declined";
            "ui-not-drawn": "ui-not-drawn";
        }>;
        errors: z.ZodOptional<z.ZodArray<z.ZodString>>;
    }, z.core.$strip>]>>;
    answeredAt: z.ZodNullable<z.ZodNumber>;
    messageID: z.ZodNullable<z.ZodString>;
}, z.core.$strip>;
declare const deletedEventSchema: z.ZodObject<{
    type: z.ZodLiteral<"session.deleted">;
    properties: z.ZodObject<{
        sessionID: z.ZodString;
    }, z.core.$strip>;
}, z.core.$strip>;
type LaterPage = Omit<z.infer<typeof pageSchema>, 'answer'> & {
    answer: ReturnType<typeof readPageAnswer>['answer'] | z.infer<typeof answerSchema> | null;
};
export interface LaterPageInput {
    sessionId: string;
    callId: string;
    title: string;
    field: 'html' | 'ui';
    question?: string;
    questionCaptured?: z.infer<typeof pageSchema>['questionCaptured'];
    directory?: string | null | undefined;
}
interface PublicLaterPage {
    sessionID: string;
    callID: string;
    status: string | undefined;
    undelivered?: boolean;
}
export interface LaterPagesOptions {
    dataDir: string;
    buildOpenCodeUrl: DispatchResultsOptions['buildOpenCodeUrl'];
    getOpenCodeAuthHeaders: DispatchResultsOptions['getOpenCodeAuthHeaders'];
    broadcastUiEvent?: ((event: {
        type: 'openchamber:render-later.updated';
        properties: {
            revision: number;
            sessionID: string;
            pages: ReturnType<typeof toPublicPage>[];
        };
    }) => void) | null;
    readArchiveState?: (sessionId: string, options: {
        signal: AbortSignal;
    }) => Promise<'active' | 'archived' | 'unknown'>;
    archiveReadTimeoutMs?: number;
    fetchImpl?: typeof fetch;
    now?: () => number;
    timers?: {
        setTimeout: (handler: () => void, delay: number) => NodeJS.Timeout;
        clearTimeout: (timer: NodeJS.Timeout) => void;
    };
    retryDelayMs?: (failures: number) => number;
    slowRetryMs?: number;
    warn?: (...args: unknown[]) => void;
}
declare const toPublicPage: (page: LaterPage, undelivered: boolean) => PublicLaterPage | {
    sessionID: string;
    callID: string;
    status: string | undefined;
    undelivered?: boolean;
    summary: string;
    data: unknown;
};
export declare function createLaterPages({ dataDir, buildOpenCodeUrl, getOpenCodeAuthHeaders, broadcastUiEvent, readArchiveState, archiveReadTimeoutMs, fetchImpl, now, timers, retryDelayMs, slowRetryMs, warn, }: LaterPagesOptions): {
    load: () => Promise<void>;
    snapshot: (sessionId?: string) => {
        revision: number;
        pages: (PublicLaterPage | {
            sessionID: string;
            callID: string;
            status: string | undefined;
            undelivered?: boolean;
            summary: string;
            data: unknown;
        })[];
    };
    open: ({ sessionId, callId, title, field, question, questionCaptured, directory }: LaterPageInput) => Promise<void>;
    answer: (input: Parameters<typeof readPageAnswer>[0]) => Promise<{
        answered: boolean;
    }>;
    processPayload: (payload: Parameters<typeof deletedEventSchema.safeParse>[0]) => void;
    start: (globalEventHub: PrWatchEventHub | null | undefined) => () => void;
    stop: () => void;
    flush: () => Promise<void>;
};
export {};
