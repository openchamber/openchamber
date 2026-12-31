import { z } from 'zod';
export declare const statusEventSchema: z.ZodObject<{
    type: z.ZodLiteral<"session.status">;
    properties: z.ZodObject<{
        sessionID: z.ZodString;
        status: z.ZodObject<{
            type: z.ZodString;
        }, z.core.$strip>;
    }, z.core.$strip>;
}, z.core.$strip>;
export declare const deletedEventSchema: z.ZodObject<{
    type: z.ZodLiteral<"session.deleted">;
    properties: z.ZodObject<{
        sessionID: z.ZodString;
    }, z.core.$strip>;
}, z.core.$strip>;
export declare const archivedEventSchema: z.ZodObject<{
    type: z.ZodLiteral<"session.archived">;
    properties: z.ZodObject<{
        sessionID: z.ZodString;
    }, z.core.$strip>;
}, z.core.$strip>;
export declare const dispatchEventSchema: z.ZodUnion<readonly [z.ZodObject<{
    type: z.ZodLiteral<"session.deleted">;
    properties: z.ZodObject<{
        sessionID: z.ZodString;
    }, z.core.$strip>;
}, z.core.$strip>, z.ZodObject<{
    type: z.ZodLiteral<"session.archived">;
    properties: z.ZodObject<{
        sessionID: z.ZodString;
    }, z.core.$strip>;
}, z.core.$strip>, z.ZodObject<{
    type: z.ZodLiteral<"session.status">;
    properties: z.ZodObject<{
        sessionID: z.ZodString;
        status: z.ZodObject<{
            type: z.ZodString;
        }, z.core.$strip>;
    }, z.core.$strip>;
}, z.core.$strip>, z.ZodObject<{
    type: z.ZodLiteral<"session.metadata.updated">;
    properties: z.ZodObject<{
        sessionID: z.ZodString;
        metadata: z.ZodUnknown;
    }, z.core.$strip>;
}, z.core.$strip>]>;
