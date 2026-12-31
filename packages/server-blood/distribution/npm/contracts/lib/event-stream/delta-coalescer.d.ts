import type { StreamEvent } from './contracts.js';
export declare const DELTA_COALESCE_WINDOW_MS = 50;
export declare function resolveDeltaCoalesceWindowMs(env?: NodeJS.ProcessEnv, warn?: (message: string) => void): number;
type TimerHandle = ReturnType<typeof setTimeout> | number;
interface CoalescerOptions {
    emit: (event: StreamEvent) => void;
    windowMs?: number;
    maxPendingChars?: number;
    maxPendingKeys?: number;
    now?: () => number;
    setTimer?: (callback: () => void, ms: number) => TimerHandle;
    clearTimer?: (timer: TimerHandle) => void;
}
export declare function createDeltaCoalescer({ emit, windowMs, maxPendingChars, maxPendingKeys, now, setTimer, clearTimer, }: CoalescerOptions): {
    push: (event: StreamEvent) => void;
    flush: () => void;
    pendingSize(): {
        keys: number;
        chars: number;
    };
};
export {};
