import { z } from 'zod';
export declare const workerRequestSchema: z.ZodObject<{
    requestId: z.ZodString;
    modelDir: z.ZodString;
    deadline: z.ZodNumber;
    action: z.ZodObject<{
        type: z.ZodString;
        metadata: z.ZodRecord<z.ZodString, z.ZodType<import("../../shared/json-values.js").JsonValue, unknown, z.core.$ZodTypeInternals<import("../../shared/json-values.js").JsonValue, unknown>>>;
    }, z.core.$strip>;
}, z.core.$strip>;
export type WorkerRequest = z.infer<typeof workerRequestSchema>;
export declare const requestHeadSchema: z.ZodCatch<z.ZodObject<{
    requestId: z.ZodCatch<z.ZodOptional<z.ZodString>>;
}, z.core.$strip>>;
export declare const workerResponseSchema: z.ZodUnion<readonly [z.ZodObject<{
    requestId: z.ZodString;
    ok: z.ZodLiteral<true>;
    result: z.ZodObject<{
        score: z.ZodNumber;
        kind: z.ZodString;
        hold: z.ZodBoolean;
        tokens: z.ZodNumber;
        version: z.ZodString;
    }, z.core.$strip>;
}, z.core.$strip>, z.ZodObject<{
    requestId: z.ZodString;
    ok: z.ZodLiteral<false>;
    error: z.ZodString;
}, z.core.$strip>]>;
export type WorkerResponse = z.infer<typeof workerResponseSchema>;
