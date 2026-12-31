import { z } from 'zod';
import type { GuestCapability } from '@openchamber/sdk';
import { type ExtensionSource } from './sync-source.js';
declare const storeSchema: z.ZodObject<{
    paths: z.ZodArray<z.ZodString>;
    installedIds: z.ZodOptional<z.ZodRecord<z.ZodString, z.ZodString>>;
    sources: z.ZodOptional<z.ZodRecord<z.ZodString, z.ZodEnum<{
        git: "git";
        path: "path";
        zip: "zip";
    }>>>;
    gitOrigins: z.ZodOptional<z.ZodRecord<z.ZodString, z.ZodUnknown>>;
    capabilityGrants: z.ZodOptional<z.ZodRecord<z.ZodString, z.ZodArray<z.ZodString>>>;
    capabilityScopes: z.ZodOptional<z.ZodRecord<z.ZodString, z.ZodUnknown>>;
    disabledGuests: z.ZodOptional<z.ZodRecord<z.ZodString, z.ZodLiteral<true>>>;
    notifyEnabledGuests: z.ZodOptional<z.ZodRecord<z.ZodString, z.ZodLiteral<true>>>;
    guestFolders: z.ZodOptional<z.ZodRecord<z.ZodString, z.ZodArray<z.ZodString>>>;
    serviceSocketOverrides: z.ZodOptional<z.ZodRecord<z.ZodString, z.ZodRecord<z.ZodString, z.ZodString>>>;
    storageIds: z.ZodOptional<z.ZodRecord<z.ZodString, z.ZodUnknown>>;
    portableSources: z.ZodOptional<z.ZodRecord<z.ZodString, z.ZodObject<{
        id: z.ZodString;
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
        pinPending: z.ZodOptional<z.ZodLiteral<true>>;
    }, z.core.$strip>>>;
    syncApprovals: z.ZodOptional<z.ZodRecord<z.ZodString, z.ZodUnknown>>;
    importedApprovals: z.ZodOptional<z.ZodRecord<z.ZodString, z.ZodLiteral<true>>>;
    pendingSyncRemovals: z.ZodOptional<z.ZodRecord<z.ZodString, z.ZodLiteral<true>>>;
}, z.core.$strip>;
declare const capabilityScopeSchema: z.ZodObject<{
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
export type CapabilityScope = z.infer<typeof capabilityScopeSchema>;
export declare const syncApprovalSchema: z.ZodObject<{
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
}, z.core.$strip>;
export type SyncApproval = z.infer<typeof syncApprovalSchema>;
declare const gitOriginSchema: z.ZodObject<{
    url: z.ZodString;
    ref: z.ZodOptional<z.ZodString>;
    gitIdentityId: z.ZodOptional<z.ZodString>;
}, z.core.$strip>;
export type GitOrigin = z.infer<typeof gitOriginSchema>;
export declare const extensionsPersistPath: (dataDir: string) => string;
export declare const guestCopiesDir: (persistPath: string) => string;
export declare const withGuestCheckoutLock: <Result>(persistPath: string, operation: () => Promise<Result>, { waitMs }?: {
    waitMs?: number | undefined;
}) => Promise<Result>;
export declare const isCopiedGuestRoot: (root: string, persistPath: string) => boolean;
export type ExtensionStore = {
    paths: string[];
    installedIds?: Record<string, string>;
    sources: Record<string, 'path' | 'zip' | 'git'>;
    gitOrigins: Record<string, GitOrigin>;
    capabilityGrants: Record<string, GuestCapability[]>;
    capabilityScopes: Record<string, CapabilityScope>;
    disabledGuests: Record<string, true>;
    notifyEnabledGuests?: Record<string, true>;
    guestFolders: Record<string, string[]>;
    serviceSocketOverrides: Record<string, Record<string, string>>;
    storageIds?: NonNullable<z.infer<typeof storeSchema>['storageIds']>;
    portableSources?: NonNullable<z.infer<typeof storeSchema>['portableSources']>;
    syncApprovals?: Record<string, SyncApproval>;
    importedApprovals?: NonNullable<z.infer<typeof storeSchema>['importedApprovals']>;
    pendingSyncRemovals?: NonNullable<z.infer<typeof storeSchema>['pendingSyncRemovals']>;
};
type StoreWrite = Pick<ExtensionStore, 'paths'> & Partial<Omit<ExtensionStore, 'paths'>>;
export declare const readExtensionStore: (persistPath: string) => Promise<ExtensionStore>;
export declare const writeExtensionStore: (persistPath: string, store: StoreWrite) => Promise<void>;
export declare const updateExtensionStore: (persistPath: string, mutate: (current: ExtensionStore) => Promise<StoreWrite | null> | StoreWrite | null, origin?: 'user') => Promise<void>;
export declare const ensureGuestStorageIds: (persistPath: string, descriptors: Array<{
    id: string;
    storedPath: string | null;
    builtIn: boolean;
}>) => Promise<Record<string, unknown>>;
export declare const onExtensionStorePublished: (listener: (persistPath: string, origin?: 'user') => void) => () => void;
export declare const onExtensionStoreWrite: (listener: (persistPath: string) => void) => () => boolean;
export declare const writeExtensionPaths: (paths: string[], persistPath: string) => Promise<void>;
export declare const withGuestFolders: (current: ExtensionStore['guestFolders'], guestId: string, folders: readonly string[]) => {
    [x: string]: string[];
};
export declare const setGuestFolders: (guestId: string, persistPath: string, folders: readonly string[]) => Promise<void>;
export declare const setGuestNotifyEnabled: (persistPath: string, guest: {
    id: string;
    source: string;
    storageId?: unknown;
}, enabled: boolean) => Promise<boolean>;
export declare const withCapabilityGrants: (current: ExtensionStore, guestId: string, granted: GuestCapability[], scope: CapabilityScope | null) => {
    paths: string[];
    installedIds?: Record<string, string>;
    sources: Record<string, 'path' | 'zip' | 'git'>;
    gitOrigins: Record<string, GitOrigin>;
    disabledGuests: Record<string, true>;
    notifyEnabledGuests?: Record<string, true>;
    guestFolders: Record<string, string[]>;
    serviceSocketOverrides: Record<string, Record<string, string>>;
    storageIds?: NonNullable<z.infer<typeof storeSchema>['storageIds']>;
    portableSources?: NonNullable<z.infer<typeof storeSchema>['portableSources']>;
    syncApprovals?: Record<string, SyncApproval>;
    importedApprovals?: NonNullable<z.infer<typeof storeSchema>['importedApprovals']>;
    pendingSyncRemovals?: NonNullable<z.infer<typeof storeSchema>['pendingSyncRemovals']>;
    capabilityGrants: {
        [x: string]: GuestCapability[];
    };
    capabilityScopes: {
        [x: string]: {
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
    };
};
export declare const withPinnedGuestSource: (store: ExtensionStore, root: string, id: string, source: ExtensionSource) => Promise<{
    paths: string[];
    installedIds?: Record<string, string>;
    sources: Record<string, 'path' | 'zip' | 'git'>;
    gitOrigins: Record<string, GitOrigin>;
    capabilityGrants: Record<string, GuestCapability[]>;
    capabilityScopes: Record<string, CapabilityScope>;
    disabledGuests: Record<string, true>;
    notifyEnabledGuests?: Record<string, true>;
    guestFolders: Record<string, string[]>;
    serviceSocketOverrides: Record<string, Record<string, string>>;
    storageIds?: NonNullable<z.infer<typeof storeSchema>['storageIds']>;
    syncApprovals?: Record<string, SyncApproval>;
    importedApprovals?: NonNullable<z.infer<typeof storeSchema>['importedApprovals']>;
    pendingSyncRemovals?: NonNullable<z.infer<typeof storeSchema>['pendingSyncRemovals']>;
    portableSources: {
        [x: string]: {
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
            pinPending?: true | undefined;
        } | {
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
        };
    };
} | {
    paths: string[];
    installedIds?: Record<string, string>;
    sources: Record<string, 'path' | 'zip' | 'git'>;
    gitOrigins: Record<string, GitOrigin>;
    disabledGuests: Record<string, true>;
    notifyEnabledGuests?: Record<string, true>;
    guestFolders: Record<string, string[]>;
    serviceSocketOverrides: Record<string, Record<string, string>>;
    storageIds?: NonNullable<z.infer<typeof storeSchema>['storageIds']>;
    portableSources?: NonNullable<z.infer<typeof storeSchema>['portableSources']>;
    syncApprovals?: Record<string, SyncApproval>;
    pendingSyncRemovals?: NonNullable<z.infer<typeof storeSchema>['pendingSyncRemovals']>;
    capabilityGrants: {
        [x: string]: GuestCapability[];
    };
    capabilityScopes: {
        [x: string]: {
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
    };
    importedApprovals: {
        [x: string]: true;
    };
}>;
export declare const setCapabilityGrants: (guestId: string, persistPath: string, granted: GuestCapability[], scope?: CapabilityScope | null, packageRoot?: string) => Promise<void>;
export {};
