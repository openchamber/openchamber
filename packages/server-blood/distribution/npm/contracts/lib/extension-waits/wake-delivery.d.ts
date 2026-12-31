import type { Wait } from './wait-file.js';
import { buildWakeMessage, type WakingWait } from './wake-message.js';
type WaitTimer = ReturnType<typeof setTimeout>;
type Release = () => void;
export interface SyntheticWakePayload {
    id: string;
    text: string;
    description: string;
    metadata: ReturnType<typeof buildWakeMessage>['metadata'];
    delivery: 'steer';
    resume: true;
}
export interface WakeDeliveryOptions {
    maxFailures: number;
    quietMs: number;
    now: () => number;
    timers: {
        setTimeout: (callback: () => void, delay: number) => WaitTimer;
        clearTimeout: (timer: WaitTimer) => void;
    };
    retryDelayMs: (failures: number) => number;
    isStopped: () => boolean;
    isConnected: () => boolean;
    isCurrent: (wait: Wait) => boolean;
    waitsOf: (sessionID: string) => Wait[];
    readArchiveState: (sessionID: string) => Promise<'active' | 'archived' | 'unknown'>;
    routeWake: (sessionID: string, wake: ReturnType<typeof buildWakeMessage>, deliveryKey: string) => Promise<boolean>;
    mutate: (apply: () => Release | null, sessionIDs?: string[]) => Promise<boolean>;
    drop: (ending: Wait[]) => Promise<Wait[]>;
    postSynthetic: (sessionID: string, body: SyntheticWakePayload) => Promise<void>;
    warn: (...args: unknown[]) => void;
}
export declare const isWakingWait: (wait: Wait) => wait is Wait & WakingWait;
export declare function createWakeDelivery({ maxFailures, quietMs, now, timers, retryDelayMs, isStopped, isConnected, isCurrent, waitsOf, readArchiveState, routeWake, mutate, drop, postSynthetic, warn, }: WakeDeliveryOptions): {
    arm: (sessionID: string, delayMs?: number) => void;
    armIfIdle: (sessionID: string, delayMs?: number) => void;
    onRemoved: (removed: Wait[], sessionID: string) => void;
    resetFailures: () => void;
    stop: () => void;
};
export {};
