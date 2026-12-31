import { type DeltaVisibility } from './delta-visibility.js';
import { type RingEntry } from './replay-ring.js';
import type { JsonValue, StreamEvent, UpstreamConnection } from './contracts.js';
import type { UpstreamDisconnect, UpstreamError } from './upstream-reader.js';
import type { TranslatedEvent } from './translate-v2.js';
interface HubOptions extends UpstreamConnection {
    replayLimit?: number;
    replayByteLimit?: number;
    deltaCoalesceWindowMs?: number;
    isHiddenPayload?: (payload: JsonValue) => boolean;
    admitPayload?: (payload: JsonValue) => JsonValue[];
}
export interface ReplayEntry {
    eventId: string;
    serializedFrame: string;
    bytes: number;
}
export interface GlobalStreamEvent extends StreamEvent {
    directory: string;
    eventId: string;
    spaceId: string | null;
    nodeId: string | null;
    visibility: DeltaVisibility;
    serialize: () => string;
    translated: () => TranslatedEvent[];
}
export type GlobalStreamStatus = {
    type: 'connect';
} | {
    type: 'disconnect';
    reason: UpstreamDisconnect['reason'];
} | {
    type: 'error' | 'initial-error';
    error: UpstreamError;
    buildUrlFailed: boolean;
};
type Subscriber<T> = ((event: T) => void) | ((event: T) => Promise<void>);
export declare function createGlobalMessageStreamHub({ buildOpenCodeUrl, getOpenCodeAuthHeaders, fetchImpl, upstreamStallTimeoutMs, upstreamReconnectDelayMs, replayLimit, replayByteLimit, deltaCoalesceWindowMs, isHiddenPayload, admitPayload, }: HubOptions): {
    start: () => void;
    stop: () => void;
    isConnected(): boolean;
    isHiddenPayload: (payload: JsonValue) => boolean;
    hasConnected(): boolean;
    subscribeEvent(subscriber: Subscriber<GlobalStreamEvent>, { remotes, spaces }?: {
        remotes?: boolean;
        spaces?: boolean;
    }): () => void;
    injectEvent({ payload, directory, spaceId, nodeId }: {
        payload: JsonValue;
        directory: string;
        spaceId?: string | null;
        nodeId?: string | null;
    }): void;
    subscribeStatus(subscriber: Subscriber<GlobalStreamStatus>): () => void;
    flushPending(): void;
    cursor(): string;
    replayAfter(eventId: string, scopedGaps?: boolean): RingEntry[] | null;
};
export type GlobalMessageStreamHub = ReturnType<typeof createGlobalMessageStreamHub>;
export {};
