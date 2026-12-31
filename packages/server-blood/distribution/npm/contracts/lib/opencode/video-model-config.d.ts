import { z } from 'zod';
import type { ReadableConfig } from './config-v2-contracts.js';
export declare const videoModelUpdateSchema: z.ZodObject<{
    model: z.ZodNullable<z.ZodString>;
}, z.core.$strict>;
export declare function readVideoModel(config: ReadableConfig): {
    disabled: boolean;
    model: string | null;
};
export declare function writeVideoModel(config: ReadableConfig, model: string | null): boolean;
