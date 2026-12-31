import type { JsonValue, TimeoutMs } from '../event-stream/contracts.js';
import type { createGlobalMessageStreamHub } from '../event-stream/global-hub.js';
import type { UpstreamFetch } from '../event-stream/upstream-reader.js';
import type { TranslatedEvent } from '../event-stream/translate-v2.js';
export interface OpenCodeWatcherDependencies {
    waitForOpenCodePort: () => Promise<number | null | void>;
    buildOpenCodeUrl: (route: string, prefix: string) => string | URL;
    getOpenCodeAuthHeaders: () => Record<string, string>;
    onPayload: (payload: TranslatedEvent, options: {
        spaceId: string | null;
        nodeId: string | null;
    }) => void;
    onConnect?: (() => void | Promise<void>) | null;
    onDisconnect?: (() => void) | null;
    onWirePayload?: ((payload: JsonValue, options: {
        spaceId: string | null;
        nodeId: string | null;
    }) => void) | null;
    fetchImpl?: UpstreamFetch;
    upstreamStallTimeoutMs?: TimeoutMs;
    upstreamReconnectDelayMs?: TimeoutMs;
    globalEventHub?: Pick<ReturnType<typeof createGlobalMessageStreamHub>, 'subscribeEvent' | 'subscribeStatus' | 'start' | 'isConnected'> | null;
}
export declare const createOpenCodeWatcherRuntime: (deps: OpenCodeWatcherDependencies) => {
    start: () => Promise<void>;
    stop: () => void;
};
