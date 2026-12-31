import type { z } from 'zod';
export declare const readSpaceSettingFile: <T>(filePath: string, schema: z.ZodType<T>) => Promise<T | null>;
export declare const writeSpaceSettingFile: <T>(filePath: string, value: T, schema: z.ZodType<T>) => Promise<void>;
