import type { DeltaVisibility } from './delta-visibility.js';
import type { StreamEvent } from './contracts.js';
export declare const DELTA_HOLD_QUERY_PARAM = "deltas";
export declare const REASONING_QUERY_PARAM = "reasoning";
export declare const DELTA_HOLD_HEADER = "x-openchamber-deltas";
export declare const DELTA_HOLD_VISIBLE = "visible";
export declare const DELTA_HOLD_MAX_MS = 1000;
interface DeltaHoldOptions {
    emit: (event: StreamEvent) => void;
    windowMs?: number;
    reasoningLive?: boolean;
    now?: () => number;
}
export declare const createDeltaHold: ({ emit, windowMs, reasoningLive, now }: DeltaHoldOptions) => {
    push(event: StreamEvent, visibility: DeltaVisibility): void;
    flush: () => void;
    setReasoningLive(live: boolean): void;
};
export {};
