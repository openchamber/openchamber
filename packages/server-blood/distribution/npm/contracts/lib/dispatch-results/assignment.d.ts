import { z } from 'zod';
export declare const idleRecordSchema: z.ZodObject<{
    id: z.ZodString;
    type: z.ZodLiteral<"idle">;
    outcome: z.ZodEnum<{
        failed: "failed";
        interrupted: "interrupted";
        succeeded: "succeeded";
    }>;
    time: z.ZodObject<{
        created: z.ZodNumber;
    }, z.core.$strip>;
}, z.core.$strip>;
export declare const assignmentSchema: z.ZodObject<{
    id: z.ZodString;
    started: z.ZodNumber;
    ended: z.ZodNumber;
    tokens: z.ZodOptional<z.ZodNumber>;
    cacheReadTokens: z.ZodOptional<z.ZodNumber>;
    cost: z.ZodOptional<z.ZodNumber>;
}, z.core.$strip>;
export declare function measureAssignment(records: unknown[], target?: string | null): {
    id: string;
    started: number;
    ended: number;
    tokens?: number | undefined;
    cacheReadTokens?: number | undefined;
    cost?: number | undefined;
} | undefined;
