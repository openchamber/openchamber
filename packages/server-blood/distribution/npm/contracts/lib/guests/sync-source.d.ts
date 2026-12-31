import { z } from 'zod';
export declare const extensionDigest: (bytes: Uint8Array | string) => string;
export declare const extensionDigestSchema: z.ZodString;
export declare const gitCommitSchema: z.ZodString;
export declare const extensionSourceSchema: z.ZodDiscriminatedUnion<[z.ZodObject<{
    type: z.ZodLiteral<"git">;
    url: z.ZodString;
    ref: z.ZodNullable<z.ZodString>;
    commit: z.ZodString;
}, z.core.$strip>, z.ZodObject<{
    type: z.ZodLiteral<"zip">;
    digest: z.ZodString;
    archive: z.ZodBase64;
}, z.core.$strip>], "type">;
export type ExtensionSource = z.infer<typeof extensionSourceSchema>;
export declare const extensionSourceId: (source: ExtensionSource) => string;
export declare const gitExtensionSource: (root: string, url: string, ref: string | undefined, gitBinary: string | undefined) => Promise<{
    type: "git";
    url: string;
    ref: string | null;
    commit: string;
} | {
    type: "zip";
    digest: string;
    archive: string;
} | null>;
export declare const guestPackageDigest: (root: string) => Promise<string | null>;
