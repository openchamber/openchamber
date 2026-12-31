import { z } from 'zod';
declare const guestAuthEntrySchema: z.ZodObject<{
    clientId: z.ZodOptional<z.ZodString>;
    clientSecret: z.ZodOptional<z.ZodString>;
    accessToken: z.ZodOptional<z.ZodString>;
    refreshToken: z.ZodOptional<z.ZodNullable<z.ZodString>>;
    tokenType: z.ZodOptional<z.ZodString>;
    expiresAt: z.ZodOptional<z.ZodNullable<z.ZodNumber>>;
    account: z.ZodOptional<z.ZodString>;
    settings: z.ZodOptional<z.ZodRecord<z.ZodString, z.ZodString>>;
    extensionSettings: z.ZodOptional<z.ZodRecord<z.ZodString, z.ZodObject<{
        value: z.ZodString;
        secret: z.ZodBoolean;
    }, z.core.$strip>>>;
    authorizedAt: z.ZodOptional<z.ZodNumber>;
    target: z.ZodOptional<z.ZodObject<{
        apiOrigin: z.ZodString;
        authorizeUrl: z.ZodOptional<z.ZodString>;
        tokenUrl: z.ZodOptional<z.ZodString>;
    }, z.core.$strip>>;
    clientTarget: z.ZodOptional<z.ZodObject<{
        apiOrigin: z.ZodString;
        authorizeUrl: z.ZodOptional<z.ZodString>;
        tokenUrl: z.ZodOptional<z.ZodString>;
    }, z.core.$strip>>;
}, z.core.$strip>;
declare const storeSchema: z.ZodObject<{
    guests: z.ZodRecord<z.ZodString, z.ZodObject<{
        clientId: z.ZodOptional<z.ZodString>;
        clientSecret: z.ZodOptional<z.ZodString>;
        accessToken: z.ZodOptional<z.ZodString>;
        refreshToken: z.ZodOptional<z.ZodNullable<z.ZodString>>;
        tokenType: z.ZodOptional<z.ZodString>;
        expiresAt: z.ZodOptional<z.ZodNullable<z.ZodNumber>>;
        account: z.ZodOptional<z.ZodString>;
        settings: z.ZodOptional<z.ZodRecord<z.ZodString, z.ZodString>>;
        extensionSettings: z.ZodOptional<z.ZodRecord<z.ZodString, z.ZodObject<{
            value: z.ZodString;
            secret: z.ZodBoolean;
        }, z.core.$strip>>>;
        authorizedAt: z.ZodOptional<z.ZodNumber>;
        target: z.ZodOptional<z.ZodObject<{
            apiOrigin: z.ZodString;
            authorizeUrl: z.ZodOptional<z.ZodString>;
            tokenUrl: z.ZodOptional<z.ZodString>;
        }, z.core.$strip>>;
        clientTarget: z.ZodOptional<z.ZodObject<{
            apiOrigin: z.ZodString;
            authorizeUrl: z.ZodOptional<z.ZodString>;
            tokenUrl: z.ZodOptional<z.ZodString>;
        }, z.core.$strip>>;
    }, z.core.$strip>>;
}, z.core.$strip>;
export type GuestAuthEntry = z.infer<typeof guestAuthEntrySchema>;
type GuestAuthStore = z.infer<typeof storeSchema>;
type AuthExpectation = ((entry: GuestAuthEntry | null) => boolean) | null;
type AuthPatch = GuestAuthEntry | ((entry: GuestAuthEntry | null) => GuestAuthEntry);
export declare const guestAuthPersistPath: (dataDir: string) => string;
export declare const readGuestAuthStore: (persistPath: string) => Promise<GuestAuthStore>;
export declare const getGuestAuth: (guestId: string, persistPath: string) => Promise<{
    clientId?: string | undefined;
    clientSecret?: string | undefined;
    accessToken?: string | undefined;
    refreshToken?: string | null | undefined;
    tokenType?: string | undefined;
    expiresAt?: number | null | undefined;
    account?: string | undefined;
    settings?: Record<string, string> | undefined;
    extensionSettings?: Record<string, {
        value: string;
        secret: boolean;
    }> | undefined;
    authorizedAt?: number | undefined;
    target?: {
        apiOrigin: string;
        authorizeUrl?: string | undefined;
        tokenUrl?: string | undefined;
    } | undefined;
    clientTarget?: {
        apiOrigin: string;
        authorizeUrl?: string | undefined;
        tokenUrl?: string | undefined;
    } | undefined;
}>;
export declare const patchGuestAuth: (guestId: string, patch: AuthPatch, persistPath: string, expect?: AuthExpectation) => Promise<{
    clientId?: string | undefined;
    clientSecret?: string | undefined;
    accessToken?: string | undefined;
    refreshToken?: string | null | undefined;
    tokenType?: string | undefined;
    expiresAt?: number | null | undefined;
    account?: string | undefined;
    settings?: Record<string, string> | undefined;
    extensionSettings?: Record<string, {
        value: string;
        secret: boolean;
    }> | undefined;
    authorizedAt?: number | undefined;
    target?: {
        apiOrigin: string;
        authorizeUrl?: string | undefined;
        tokenUrl?: string | undefined;
    } | undefined;
    clientTarget?: {
        apiOrigin: string;
        authorizeUrl?: string | undefined;
        tokenUrl?: string | undefined;
    } | undefined;
}>;
export declare const dropGuestTokens: (guestId: string, persistPath: string, expect?: AuthExpectation) => Promise<{
    clientId?: string | undefined;
    clientSecret?: string | undefined;
    accessToken?: string | undefined;
    refreshToken?: string | null | undefined;
    tokenType?: string | undefined;
    expiresAt?: number | null | undefined;
    account?: string | undefined;
    settings?: Record<string, string> | undefined;
    extensionSettings?: Record<string, {
        value: string;
        secret: boolean;
    }> | undefined;
    authorizedAt?: number | undefined;
    target?: {
        apiOrigin: string;
        authorizeUrl?: string | undefined;
        tokenUrl?: string | undefined;
    } | undefined;
    clientTarget?: {
        apiOrigin: string;
        authorizeUrl?: string | undefined;
        tokenUrl?: string | undefined;
    } | undefined;
} | null>;
export declare const forgetGuestAuth: (guestId: string, persistPath: string) => Promise<void>;
export {};
