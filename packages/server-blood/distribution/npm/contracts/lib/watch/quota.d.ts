import { z } from 'zod';
import type { QuotaConfig } from './contracts.js';
import type { createUsageReadAction } from '../openchamber-control/usage-read.js';
export type ProviderReading = Awaited<ReturnType<ReturnType<typeof createUsageReadAction>>>['providers'][number] | undefined;
export declare const FAILURES_TOLD = 3;
export declare const sampleSchema: z.ZodObject<{
    at: z.ZodNumber;
    remaining: z.ZodNullable<z.ZodNumber>;
    resetAt: z.ZodNullable<z.ZodNumber>;
}, z.core.$strip>;
export type Sample = z.infer<typeof sampleSchema>;
export declare const readSample: (config: QuotaConfig, raw: ProviderReading) => Sample;
export declare const quotaNews: (config: QuotaConfig, before: Sample, after: Sample) => string | null;
