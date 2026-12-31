import { z } from 'zod';
export declare const exportedSchema: z.ZodObject<{
    info: z.ZodObject<{
        id: z.ZodString;
        parentID: z.ZodOptional<z.ZodString>;
        location: z.ZodOptional<z.ZodObject<{
            directory: z.ZodString;
        }, z.core.$catchall<z.ZodJSONSchema>>>;
        metadata: z.ZodOptional<z.ZodRecord<z.ZodString, z.ZodJSONSchema>>;
    }, z.core.$catchall<z.ZodJSONSchema>>;
    messages: z.ZodArray<z.ZodRecord<z.ZodString, z.ZodJSONSchema>>;
}, z.core.$strip>;
export declare const exportAnswerSchema: z.ZodObject<{
    data: z.ZodObject<{
        info: z.ZodObject<{
            id: z.ZodString;
            parentID: z.ZodOptional<z.ZodString>;
            location: z.ZodOptional<z.ZodObject<{
                directory: z.ZodString;
            }, z.core.$catchall<z.ZodJSONSchema>>>;
            metadata: z.ZodOptional<z.ZodRecord<z.ZodString, z.ZodJSONSchema>>;
        }, z.core.$catchall<z.ZodJSONSchema>>;
        messages: z.ZodArray<z.ZodRecord<z.ZodString, z.ZodJSONSchema>>;
    }, z.core.$strip>;
}, z.core.$strip>;
export declare const newSessionId: (timestamp?: number) => string;
type Json = null | boolean | number | string | Json[] | {
    [key: string]: Json;
};
export declare const rewriteSessionPaths: (value: Json, moves: readonly [string, string][]) => Json;
export declare const inlineOutsideSources: (messages: Record<string, Json>[], insideRoots: readonly string[]) => (Record<string, Json> | {
    files: (string | number | boolean | Json[] | {
        [key: string]: Json;
    } | {
        source: {
            type: string;
        };
    } | null)[];
})[];
export declare const checkoutStateSchema: z.ZodObject<{
    checkout: z.ZodString;
    projectRoot: z.ZodString;
    branch: z.ZodNullable<z.ZodString>;
    commit: z.ZodString;
    onRemote: z.ZodBoolean;
    patch: z.ZodString;
    untracked: z.ZodArray<z.ZodObject<{
        path: z.ZodString;
        content: z.ZodString;
        mode: z.ZodNumber;
    }, z.core.$strip>>;
}, z.core.$strip>;
export declare const readCheckoutState: (directory: string) => Promise<z.infer<typeof checkoutStateSchema>>;
export declare function rewriteExport(exported: z.infer<typeof exportedSchema>, moves: readonly [string, string][], movedId: string, movedFrom: Json): {
    info: {
        [key: string]: Json;
    };
    messages: Json[];
};
export {};
