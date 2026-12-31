import { z } from 'zod';
export declare const extensionSyncItemSchema: z.ZodObject<{
    id: z.ZodString & z.ZodType<string, string, z.core.$ZodTypeInternals<string, string>>;
    source: z.ZodDiscriminatedUnion<[z.ZodObject<{
        type: z.ZodLiteral<"git">;
        url: z.ZodString;
        ref: z.ZodNullable<z.ZodString>;
        commit: z.ZodString;
    }, z.core.$strip>, z.ZodObject<{
        type: z.ZodLiteral<"zip">;
        digest: z.ZodString;
        archive: z.ZodBase64;
    }, z.core.$strip>], "type">;
    disabled: z.ZodBoolean;
    approval: z.ZodNullable<z.ZodObject<{
        digest: z.ZodString;
        granted: z.ZodArray<z.ZodEnum<{
            [x: string]: any;
        }>>;
        scope: z.ZodObject<{
            filesystem: z.ZodOptional<z.ZodArray<z.ZodString>>;
            origins: z.ZodOptional<z.ZodArray<z.ZodString>>;
            urlSchemes: z.ZodOptional<z.ZodArray<z.ZodString>>;
            wake: z.ZodOptional<z.ZodArray<z.ZodString>>;
            apiOrigin: z.ZodOptional<z.ZodString>;
            oauth: z.ZodOptional<z.ZodObject<{
                authorizeUrl: z.ZodString;
                tokenUrl: z.ZodString;
            }, z.core.$strip>>;
            service: z.ZodOptional<z.ZodObject<{
                exec: z.ZodArray<z.ZodString>;
                sockets: z.ZodArray<z.ZodString>;
                sourceControl: z.ZodOptional<z.ZodObject<{
                    defaultInstances: z.ZodArray<z.ZodString>;
                    custom: z.ZodBoolean;
                }, z.core.$strip>>;
                sessionEvents: z.ZodOptional<z.ZodObject<{
                    events: z.ZodArray<z.ZodString>;
                    content: z.ZodBoolean;
                }, z.core.$strip>>;
                keepRunning: z.ZodOptional<z.ZodLiteral<true>>;
                schedule: z.ZodOptional<z.ZodArray<z.ZodString>>;
                mentions: z.ZodOptional<z.ZodLiteral<true>>;
                sessionControl: z.ZodOptional<z.ZodObject<{
                    content: z.ZodBoolean;
                }, z.core.$strip>>;
                notifications: z.ZodOptional<z.ZodUnion<readonly [z.ZodObject<{
                    kind: z.ZodLiteral<"fixed">;
                    origin: z.ZodString;
                }, z.core.$strip>, z.ZodObject<{
                    kind: z.ZodLiteral<"user">;
                }, z.core.$strip>]>>;
                tracker: z.ZodOptional<z.ZodObject<{
                    instances: z.ZodUnion<readonly [z.ZodObject<{
                        kind: z.ZodLiteral<"fixed">;
                        origin: z.ZodString;
                    }, z.core.$strip>, z.ZodObject<{
                        kind: z.ZodLiteral<"user">;
                    }, z.core.$strip>]>;
                    oauth: z.ZodNullable<z.ZodObject<{
                        authorizeUrl: z.ZodString;
                        tokenUrl: z.ZodString;
                    }, z.core.$strip>>;
                    urls: z.ZodArray<z.ZodString>;
                }, z.core.$strip>>;
                quota: z.ZodOptional<z.ZodObject<{
                    providers: z.ZodArray<z.ZodString>;
                }, z.core.$strip>>;
            }, z.core.$strip>>;
            links: z.ZodOptional<z.ZodObject<{
                action: z.ZodString;
                keys: z.ZodArray<z.ZodString>;
                origin: z.ZodNullable<z.ZodString>;
                identifier: z.ZodNullable<z.ZodString>;
                urls: z.ZodArray<z.ZodString>;
            }, z.core.$strip>>;
            inlineWidgets: z.ZodOptional<z.ZodArray<z.ZodObject<{
                name: z.ZodString;
                args: z.ZodArray<z.ZodString>;
                origin: z.ZodNullable<z.ZodString>;
                identifier: z.ZodNullable<z.ZodString>;
                urls: z.ZodArray<z.ZodString>;
                content: z.ZodBoolean;
            }, z.core.$strip>>>;
        }, z.core.$strip>;
    }, z.core.$strip>>;
}, z.core.$strip>;
type ExtensionSyncItem = z.infer<typeof extensionSyncItemSchema>;
type ImportResult = {
    result: 'applied';
} | {
    result: 'changed';
} | {
    result: 'deferred';
    reason: string;
};
type ImportOptions = {
    persistPath: string;
    openchamberVersion?: string | undefined;
    gitBinary?: string | undefined;
};
export declare const portableApproval: (approval: ExtensionSyncItem['approval']) => {
    digest: string;
    granted: any[];
    scope: {
        filesystem?: string[] | undefined;
        origins?: string[] | undefined;
        urlSchemes?: string[] | undefined;
        wake?: string[] | undefined;
        apiOrigin?: string | undefined;
        oauth?: {
            authorizeUrl: string;
            tokenUrl: string;
        } | undefined;
        service?: {
            exec: string[];
            sockets: string[];
            sourceControl?: {
                defaultInstances: string[];
                custom: boolean;
            } | undefined;
            sessionEvents?: {
                events: string[];
                content: boolean;
            } | undefined;
            keepRunning?: true | undefined;
            schedule?: string[] | undefined;
            mentions?: true | undefined;
            sessionControl?: {
                content: boolean;
            } | undefined;
            notifications?: {
                kind: "fixed";
                origin: string;
            } | {
                kind: "user";
            } | undefined;
            tracker?: {
                instances: {
                    kind: "fixed";
                    origin: string;
                } | {
                    kind: "user";
                };
                oauth: {
                    authorizeUrl: string;
                    tokenUrl: string;
                } | null;
                urls: string[];
            } | undefined;
            quota?: {
                providers: string[];
            } | undefined;
        } | undefined;
        links?: {
            action: string;
            keys: string[];
            origin: string | null;
            identifier: string | null;
            urls: string[];
        } | undefined;
        inlineWidgets?: {
            name: string;
            args: string[];
            origin: string | null;
            identifier: string | null;
            urls: string[];
            content: boolean;
        }[] | undefined;
    };
} | null;
export declare const readPortableExtensions: (persistPath: string, gitBinary?: string) => Promise<{
    id: string;
    source: {
        type: "git";
        url: string;
        ref: string | null;
        commit: string;
    } | {
        type: "zip";
        digest: string;
        archive: string;
    };
    disabled: boolean;
    approval: {
        digest: string;
        granted: any[];
        scope: {
            filesystem?: string[] | undefined;
            origins?: string[] | undefined;
            urlSchemes?: string[] | undefined;
            wake?: string[] | undefined;
            apiOrigin?: string | undefined;
            oauth?: {
                authorizeUrl: string;
                tokenUrl: string;
            } | undefined;
            service?: {
                exec: string[];
                sockets: string[];
                sourceControl?: {
                    defaultInstances: string[];
                    custom: boolean;
                } | undefined;
                sessionEvents?: {
                    events: string[];
                    content: boolean;
                } | undefined;
                keepRunning?: true | undefined;
                schedule?: string[] | undefined;
                mentions?: true | undefined;
                sessionControl?: {
                    content: boolean;
                } | undefined;
                notifications?: {
                    kind: "fixed";
                    origin: string;
                } | {
                    kind: "user";
                } | undefined;
                tracker?: {
                    instances: {
                        kind: "fixed";
                        origin: string;
                    } | {
                        kind: "user";
                    };
                    oauth: {
                        authorizeUrl: string;
                        tokenUrl: string;
                    } | null;
                    urls: string[];
                } | undefined;
                quota?: {
                    providers: string[];
                } | undefined;
            } | undefined;
            links?: {
                action: string;
                keys: string[];
                origin: string | null;
                identifier: string | null;
                urls: string[];
            } | undefined;
            inlineWidgets?: {
                name: string;
                args: string[];
                origin: string | null;
                identifier: string | null;
                urls: string[];
                content: boolean;
            }[] | undefined;
        };
    } | null;
}[]>;
type SyncLifecycle = (guest: {
    guestId: string;
    guestName: string;
}, active: boolean) => Promise<void>;
export declare const onSyncedGuestChanged: (persistPath: string, listener: SyncLifecycle) => void;
export declare const importSyncedExtension: ({ persistPath, openchamberVersion, gitBinary }: ImportOptions, key: string, item: ExtensionSyncItem | null, matchesRevision: (current: ExtensionSyncItem | null) => boolean) => Promise<ImportResult>;
export declare const validExtensionSyncItem: (key: string, item: ExtensionSyncItem) => boolean;
export {};
