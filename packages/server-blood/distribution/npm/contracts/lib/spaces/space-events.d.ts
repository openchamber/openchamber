import { z } from 'zod';
import type { createSpaceDispatcher } from './dispatcher.js';
import type { createSpaceSessionIndex } from './space-sessions.js';
import type { createGlobalMessageStreamHub } from '../event-stream/global-hub.js';
import type { TimeoutMs } from '../event-stream/contracts.js';
export { RECONNECT_CAP_MS, reconnectDelayAfter } from '../upstreams/event-sources.js';
type RequestInside = ReturnType<typeof createSpaceDispatcher>['requestInside'];
type WithSpace<Event extends {
    properties: object;
}> = Omit<Event, 'properties'> & {
    properties: Event['properties'] & {
        spaceId: string;
    };
};
type UiEvent = {
    type: 'openchamber:space-queue-stream';
    properties: {
        spaceId: string;
        status: 'connected';
    };
} | {
    type: typeof LEAD_OVERVIEW_CHANGED;
    properties: {
        sessionId: string;
        spaceId: string;
    };
} | {
    type: typeof LEAD_BRIEF_CHANGED;
    properties: {
        sessionId: string;
    };
} | {
    type: typeof TERMINAL_SESSIONS_CHANGED;
    properties: {
        spaceId: string;
    };
} | WithSpace<z.infer<typeof queueUpdateSchema>> | WithSpace<z.infer<typeof autoReviewUpdateSchema>>;
export interface SpaceEventSourcesOptions {
    requestInside: RequestInside;
    index: Pick<ReturnType<typeof createSpaceSessionIndex>, 'acceptSpaceEvent' | 'spaceSessionDropCode' | 'claimedBy' | 'forget'>;
    hub: Pick<ReturnType<typeof createGlobalMessageStreamHub>, 'injectEvent'>;
    broadcastUiEvent?: ((event: UiEvent) => void) | null;
    onTaskTitle?: ((spaceId: string, title: string) => void) | null;
    logger?: {
        warn?: (message: string) => void;
    };
    stallTimeoutMs?: TimeoutMs;
    stateStallTimeoutMs?: TimeoutMs;
    now?: () => number;
}
declare const LEAD_OVERVIEW_CHANGED = "openchamber:lead-overview-changed";
declare const LEAD_BRIEF_CHANGED = "openchamber:lead-brief-changed";
declare const TERMINAL_SESSIONS_CHANGED = "openchamber:terminal-sessions-changed";
export declare const queueUpdateSchema: z.ZodObject<{
    type: z.ZodLiteral<"openchamber:message-queue.updated">;
    properties: z.ZodObject<{
        revision: z.ZodNumber;
        session: z.ZodObject<{
            sessionId: z.ZodString;
            directory: z.ZodString;
            items: z.ZodArray<z.ZodUnknown>;
            sendingId: z.ZodNullable<z.ZodString>;
        }, z.core.$strip>;
    }, z.core.$strip>;
}, z.core.$strip>;
export declare const autoReviewUpdateSchema: z.ZodObject<{
    type: z.ZodLiteral<"openchamber:auto-review.updated">;
    properties: z.ZodObject<{
        revision: z.ZodNumber;
        originalSessionID: z.ZodString;
        directory: z.ZodString;
        run: z.ZodNullable<z.ZodObject<{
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
            maxRounds: z.ZodNumber;
            startedAt: z.ZodNumber;
            updatedAt: z.ZodNumber;
            error: z.ZodOptional<z.ZodPipe<z.ZodString, z.ZodTransform<string, string>>>;
            dispute: z.ZodOptional<z.ZodPipe<z.ZodString, z.ZodTransform<string, string>>>;
        }, z.core.$strip>>;
    }, z.core.$strip>;
}, z.core.$strip>;
export declare function createSpaceEventSources({ requestInside, index, hub, broadcastUiEvent, onTaskTitle, logger, stallTimeoutMs, stateStallTimeoutMs, now }: SpaceEventSourcesOptions): {
    sync(spaceIds: Iterable<string>, { paused }?: {
        paused?: ReadonlySet<string>;
    }): void;
    has: (spaceId: string) => boolean;
    close(): void;
};
