import { z } from 'zod';
import { type WaitProvider } from './extension-check-groups.js';
import { EXTENSION_WAIT_SOURCE, type buildWakeMessage } from './wake-message.js';
import type { ALARM, AlarmSources } from './alarm.js';
import type { PublicWait } from './public-wait.js';
import type { GuestWaitParam } from '@openchamber/sdk';
import type { GuestRecord } from '../guests/contracts.js';
import type { proxyGuestServiceRequest } from '../guests/service.js';
import type { SessionActivityOptions } from '../opencode/session-activity.js';
import type { PrWatchEventHub } from '../pr-watch/runtime.js';
export { EXTENSION_WAIT_SOURCE };
declare const statusEventSchema: z.ZodObject<{
    type: z.ZodLiteral<"session.status">;
    properties: z.ZodObject<{
        sessionID: z.ZodString;
        status: z.ZodObject<{
            type: z.ZodString;
        }, z.core.$strip>;
    }, z.core.$strip>;
}, z.core.$strip>;
type WaitTimer = ReturnType<typeof setTimeout>;
type ProxyRequest = Omit<Parameters<typeof proxyGuestServiceRequest>[0], 'service'> & {
    service: GuestRecord['service'];
};
export interface PublicWaitSource {
    source: string;
    extension: string;
    title: string;
    description: string;
    params: Record<string, GuestWaitParam> | typeof ALARM.params;
}
export interface ExtensionWaitsSnapshot {
    revision: number;
    waits: PublicWait[];
}
export interface StartWaitInput {
    sessionID: unknown;
    directory: string | null | undefined;
    source: unknown;
    args: unknown;
}
export interface StopWaitInput {
    sessionID: unknown;
    waitId?: unknown;
}
export interface ExtensionWaitsOptions extends Pick<SessionActivityOptions, 'buildOpenCodeUrl' | 'getOpenCodeAuthHeaders'> {
    alarmSources?: AlarmSources;
    listGuests: () => Promise<GuestRecord[]>;
    proxyServiceRequest: (request: ProxyRequest) => ReturnType<typeof proxyGuestServiceRequest>;
    persistPath: string;
    dataDir: string;
    broadcastUiEvent?: ((event: {
        type: 'openchamber:extension-waits.updated';
        properties: ExtensionWaitsSnapshot & {
            sessionID: string;
        };
    }) => void) | null;
    readArchiveState?: (sessionID: string) => Promise<'active' | 'archived' | 'unknown'>;
    routeWake?: (sessionID: string, wake: ReturnType<typeof buildWakeMessage>, deliveryKey: string) => Promise<boolean>;
    onComplete?: (sessionID: string) => Promise<void>;
    insideSpace?: boolean;
    fetchImpl?: typeof fetch;
    now?: () => number;
    createId?: () => string;
    timers?: {
        setTimeout: (callback: () => void, delay: number) => WaitTimer;
        clearTimeout: (timer: WaitTimer) => void;
    };
    quietMs?: number;
    retryDelayMs?: (failures: number) => number;
    warn?: (...args: unknown[]) => void;
}
export declare const isWaitProvider: (guest: GuestRecord | null | undefined) => guest is WaitProvider;
export declare function createExtensionWaitsRuntime({ alarmSources, listGuests, proxyServiceRequest, persistPath, buildOpenCodeUrl, getOpenCodeAuthHeaders, dataDir, broadcastUiEvent, readArchiveState, routeWake, onComplete, insideSpace, fetchImpl, now, createId, timers, quietMs, retryDelayMs, warn, }: ExtensionWaitsOptions): {
    load: () => Promise<void>;
    snapshot: () => ExtensionWaitsSnapshot;
    listWaits: (rawSessionID: StartWaitInput['sessionID']) => Promise<{
        sources: PublicWaitSource[];
        waiting: PublicWait[];
    }>;
    startWait: ({ sessionID: rawSessionID, directory, source, args: rawArgs }: StartWaitInput) => Promise<{
        waiting: PublicWait;
        next: string;
    }>;
    stopWaits: ((rawSessionID: StopWaitInput['sessionID'], waitId?: StopWaitInput['waitId'], options?: {
        notify?: boolean;
    }) => Promise<{
        waiting: PublicWait[];
        stopped: number;
    }>) & {
        flush: () => Promise<void>;
    };
    reconcile: () => Promise<void>;
    processPayload: (payload: Parameters<typeof statusEventSchema.safeParse>[0]) => void;
    runChecks: () => Promise<void>;
    collectOrphans: () => Promise<void>;
    start: (globalEventHub?: PrWatchEventHub | null) => () => void;
    stop: () => void;
    flush: () => Promise<void>;
};
