import { z } from 'zod';
declare const cursorSchema: z.ZodObject<{
    id: z.ZodString;
    createdAt: z.ZodISODateTime;
}, z.core.$strip>;
export declare const latestQueueRemovalSchema: z.ZodCatch<z.ZodOptional<z.ZodNullable<z.ZodObject<{
    id: z.ZodString;
    createdAt: z.ZodISODateTime;
    reason: z.ZodCatch<z.ZodOptional<z.ZodNullable<z.ZodString>>>;
}, z.core.$strip>>>>;
export declare const queueRemovalStateSchema: z.ZodCatch<z.ZodOptional<z.ZodObject<{
    cursor: z.ZodOptional<z.ZodNullable<z.ZodObject<{
        id: z.ZodString;
        createdAt: z.ZodISODateTime;
    }, z.core.$strip>>>;
    since: z.ZodOptional<z.ZodNumber>;
}, z.core.$strip>>>;
type Cursor = z.infer<typeof cursorSchema> | null | undefined;
type LatestRemoval = z.infer<typeof latestQueueRemovalSchema>;
type QueueRemovalState = z.infer<typeof queueRemovalStateSchema>;
export declare const armQueueRemoval: (previous: QueueRemovalState, observed: LatestRemoval, armedAt: number) => QueueRemovalState;
export declare const cleanQueueRemovalReason: (reason?: string | null) => string | undefined;
export declare const observeQueueRemoval: (previous: QueueRemovalState, observed: LatestRemoval, armedAt: number) => {
    state: {
        cursor: {
            id: string;
            createdAt: string;
        } | null | undefined;
        since: number | undefined;
    };
    removed: boolean;
    degraded: boolean;
    reason: undefined;
} | {
    state: {
        cursor: Cursor;
        since: undefined;
    };
    removed: boolean;
    degraded: boolean;
    reason: string | undefined;
} | null;
export {};
