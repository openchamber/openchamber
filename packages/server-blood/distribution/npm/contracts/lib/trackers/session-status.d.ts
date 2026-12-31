import type { TrackerRegistry, TrackerRuntimeEvent } from './tracker-contract.js';
type SessionStatusOptions = {
    registry: Pick<TrackerRegistry, 'list' | 'implementation'>;
    now?: () => number;
    retryAfterMs?: number;
    maxPending?: number;
    warn?: (...args: unknown[]) => void;
};
export declare function createTrackerSessionStatus({ registry, now, retryAfterMs, maxPending, warn, }: SessionStatusOptions): {
    processPayload: (payload: TrackerRuntimeEvent, { spaceId }?: {
        spaceId?: string | null;
    }) => void;
    forget: (id: string) => void;
};
export {};
