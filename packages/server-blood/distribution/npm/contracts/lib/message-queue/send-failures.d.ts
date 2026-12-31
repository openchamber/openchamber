import { z } from 'zod';
export declare const failureMessage: (data: unknown, params?: z.core.ParseContext<z.core.$ZodIssue>) => string;
export declare const createSendFailures: ({ now, retryDelayMs, scheduledMaxAttempts }: {
    now: () => number;
    retryDelayMs?: ((failures: number) => number) | undefined;
    scheduledMaxAttempts?: number | undefined;
}) => {
    backoffMs: (sessionId: string, headId: string) => number;
    record: (sessionId: string, item: {
        id: string;
    }, message: string, limited: boolean) => number | null;
    clear: (sessionId: string) => void;
    clearAll: () => void;
    firstDelayMs: () => number;
};
