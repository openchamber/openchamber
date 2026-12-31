import type { GuestRecord } from './contracts.js';
import type { SessionEventsOptions, SessionEventSubscriber } from './session-events-contracts.js';
import type { JsonValue } from '../shared/json-values.js';
export declare const SESSION_EVENT_FAILURE_BACKOFF_MS = 30000;
export declare const SESSION_EVENT_IDLE_DEDUPE_MS = 5000;
export declare const SESSION_EVENT_ARCHIVE_DEDUPE_MS = 5000;
export declare const isSessionEventSubscriber: (guest: GuestRecord | null | undefined) => guest is SessionEventSubscriber;
export declare const createExtensionSessionEvents: ({ listGuests, proxyServiceRequest, persistPath, buildOpenCodeUrl, getOpenCodeAuthHeaders, knownWalkLink, fetchImpl, fetchLastAssistantMessageText, readSessionMetadata, isInAutoReview, now, timers, createId, warn, }: SessionEventsOptions) => {
    processPayload: (payload: JsonValue | undefined, directory?: string) => void;
    reconcile: () => Promise<void>;
    stop: () => void;
};
