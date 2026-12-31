import type { ChildProcess } from 'node:child_process';
import type { SafetyAction } from '../safety-action.js';
import type { SafetyScore } from './engine.js';
export interface SafetyModelClientOptions {
    modelDir: string;
    requestTimeoutMs?: number;
    idleTtlMs?: number;
    forkWorker?: () => ChildProcess;
    now?: () => number;
}
export declare const createSafetyModelClient: ({ modelDir, requestTimeoutMs, idleTtlMs, forkWorker, now, }: SafetyModelClientOptions) => {
    judge: (action: SafetyAction) => Promise<SafetyScore>;
    close: () => void;
};
export type SafetyModelClient = ReturnType<typeof createSafetyModelClient>;
