import type { QueryValue } from '../shared/http-contracts.js';
export declare const HEALTH_WAIT_MAX_MS = 8000;
export declare const parseHealthWaitMs: (value: QueryValue | undefined) => number;
export interface SharedHealthProbeOptions<Result> {
    probe: () => Promise<Result>;
    intervalMs?: number;
    now?: () => number;
}
export declare const createSharedHealthProbe: <Result>({ probe, intervalMs, now }: SharedHealthProbeOptions<Result>) => () => Promise<Result>;
export interface HealthWaitOptions<Result> extends SharedHealthProbeOptions<Result> {
    waitMs: number;
    isAborted?: () => boolean;
    sleep?: (ms: number) => Promise<void>;
}
export declare const waitForOpenCodeHealth: <Result extends {
    healthy: boolean;
    final?: boolean;
}>({ probe, waitMs, isAborted, intervalMs, now, sleep, }: HealthWaitOptions<Result>) => Promise<Result>;
