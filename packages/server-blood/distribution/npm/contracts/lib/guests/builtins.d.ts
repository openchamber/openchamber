import { z } from 'zod';
export declare const DEFAULT_BUILTIN_ROOT: string;
export declare const builtInExtensionSchema: z.ZodObject<{
    id: z.ZodString;
    directory: z.ZodString;
}, z.core.$strip>;
export declare const builtInRegistrySchema: z.ZodObject<{
    version: z.ZodLiteral<1>;
    extensions: z.ZodArray<z.ZodObject<{
        id: z.ZodString;
        directory: z.ZodString;
    }, z.core.$strip>>;
}, z.core.$strip>;
export declare const isReservedBuiltInId: (id: string) => boolean;
export declare const readBuiltInRegistry: (root?: string) => Promise<{
    root: string;
    extensions: {
        id: string;
        directory: string;
    }[];
}>;
