import { z } from 'zod';
export interface ScriptHistory {
    runCount?: number;
    lastRunAt?: number;
}
declare const historySchema: z.ZodCatch<z.ZodObject<{
    runCount: z.ZodCatch<z.ZodOptional<z.ZodNumber>>;
    lastRunAt: z.ZodCatch<z.ZodOptional<z.ZodNumber>>;
}, z.core.$strip>>;
export declare const scriptHistoryOf: (source: Parameters<typeof historySchema.safeParse>[0]) => ScriptHistory;
export {};
