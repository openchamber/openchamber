import fs from 'node:fs/promises';
import { z } from 'zod';
import type { TrackerOAuthTarget } from './extension-oauth.js';
export declare const trackerAccountsPersistPath: (dataDir: string) => string;
export declare const trackerAccountsSnapshotPath: (persistPath: string) => string;
export declare const TRACKER_SESSION_RECORDS_MAX = 500;
export declare const TRACKER_ACCOUNTS_MAX = 32;
export declare const trackerAccountKey: (instance: string, providerId: string) => string;
export declare const trackerAccountKeySite: (key: string) => string | null;
declare const credentialSchema: z.ZodDiscriminatedUnion<[z.ZodObject<{
    kind: z.ZodLiteral<"token">;
    token: z.ZodString;
    login: z.ZodNullable<z.ZodString>;
}, z.core.$strict>, z.ZodObject<{
    kind: z.ZodLiteral<"oauth">;
    accessToken: z.ZodString;
    refreshToken: z.ZodNullable<z.ZodString>;
    expiresAt: z.ZodNullable<z.ZodNumber>;
    target: z.ZodObject<{
        authorizeUrl: z.ZodString;
        tokenUrl: z.ZodString;
    }, z.core.$strict>;
}, z.core.$strict>], "kind">;
declare const accountSchema: z.ZodObject<{
    key: z.ZodString;
    providerId: z.ZodString;
    login: z.ZodNullable<z.ZodString>;
    instance: z.ZodString;
    name: z.ZodOptional<z.ZodString>;
    avatarUrl: z.ZodOptional<z.ZodString>;
    revision: z.ZodString;
    connectedAt: z.ZodNumber;
    status: z.ZodEnum<{
        invalid: "invalid";
        valid: "valid";
    }>;
    invalidReason: z.ZodOptional<z.ZodString>;
    credential: z.ZodDiscriminatedUnion<[z.ZodObject<{
        kind: z.ZodLiteral<"token">;
        token: z.ZodString;
        login: z.ZodNullable<z.ZodString>;
    }, z.core.$strict>, z.ZodObject<{
        kind: z.ZodLiteral<"oauth">;
        accessToken: z.ZodString;
        refreshToken: z.ZodNullable<z.ZodString>;
        expiresAt: z.ZodNullable<z.ZodNumber>;
        target: z.ZodObject<{
            authorizeUrl: z.ZodString;
            tokenUrl: z.ZodString;
        }, z.core.$strict>;
    }, z.core.$strict>], "kind">;
}, z.core.$strict>;
declare const healthEntrySchema: z.ZodObject<{
    state: z.ZodLiteral<"needs-attention">;
    reason: z.ZodString;
    checkedAt: z.ZodNumber;
}, z.core.$strict>;
declare const sessionRecordSchema: z.ZodObject<{
    identifier: z.ZodString;
    instance: z.ZodOptional<z.ZodString>;
    sessionOrigin: z.ZodNullable<z.ZodString>;
    started: z.ZodBoolean;
    completed: z.ZodBoolean;
    failure: z.ZodBoolean;
}, z.core.$strict>;
declare const trackerSchema: z.ZodObject<{
    client: z.ZodOptional<z.ZodObject<{
        id: z.ZodString;
        secret: z.ZodOptional<z.ZodString>;
        target: z.ZodObject<{
            authorizeUrl: z.ZodString;
            tokenUrl: z.ZodString;
        }, z.core.$strict>;
        instance: z.ZodString;
    }, z.core.$strict>>;
    accounts: z.ZodArray<z.ZodObject<{
        key: z.ZodString;
        providerId: z.ZodString;
        login: z.ZodNullable<z.ZodString>;
        instance: z.ZodString;
        name: z.ZodOptional<z.ZodString>;
        avatarUrl: z.ZodOptional<z.ZodString>;
        revision: z.ZodString;
        connectedAt: z.ZodNumber;
        status: z.ZodEnum<{
            invalid: "invalid";
            valid: "valid";
        }>;
        invalidReason: z.ZodOptional<z.ZodString>;
        credential: z.ZodDiscriminatedUnion<[z.ZodObject<{
            kind: z.ZodLiteral<"token">;
            token: z.ZodString;
            login: z.ZodNullable<z.ZodString>;
        }, z.core.$strict>, z.ZodObject<{
            kind: z.ZodLiteral<"oauth">;
            accessToken: z.ZodString;
            refreshToken: z.ZodNullable<z.ZodString>;
            expiresAt: z.ZodNullable<z.ZodNumber>;
            target: z.ZodObject<{
                authorizeUrl: z.ZodString;
                tokenUrl: z.ZodString;
            }, z.core.$strict>;
        }, z.core.$strict>], "kind">;
    }, z.core.$strict>>;
    activeAccountId: z.ZodNullable<z.ZodString>;
    pinnedInstance: z.ZodOptional<z.ZodString>;
    mapping: z.ZodOptional<z.ZodObject<{
        defaultProjectPath: z.ZodNullable<z.ZodString>;
        containerProjectPaths: z.ZodRecord<z.ZodString, z.ZodString>;
    }, z.core.$strict>>;
    preferences: z.ZodOptional<z.ZodObject<{
        sessionComments: z.ZodBoolean;
    }, z.core.$strict>>;
    sessions: z.ZodOptional<z.ZodRecord<z.ZodString, z.ZodObject<{
        identifier: z.ZodString;
        instance: z.ZodOptional<z.ZodString>;
        sessionOrigin: z.ZodNullable<z.ZodString>;
        started: z.ZodBoolean;
        completed: z.ZodBoolean;
        failure: z.ZodBoolean;
    }, z.core.$strict>>>;
}, z.core.$strict>;
export declare const trackerAccountsStoreSchema: z.ZodObject<{
    version: z.ZodLiteral<2>;
    trackers: z.ZodRecord<z.ZodString, z.ZodObject<{
        client: z.ZodOptional<z.ZodObject<{
            id: z.ZodString;
            secret: z.ZodOptional<z.ZodString>;
            target: z.ZodObject<{
                authorizeUrl: z.ZodString;
                tokenUrl: z.ZodString;
            }, z.core.$strict>;
            instance: z.ZodString;
        }, z.core.$strict>>;
        accounts: z.ZodArray<z.ZodObject<{
            key: z.ZodString;
            providerId: z.ZodString;
            login: z.ZodNullable<z.ZodString>;
            instance: z.ZodString;
            name: z.ZodOptional<z.ZodString>;
            avatarUrl: z.ZodOptional<z.ZodString>;
            revision: z.ZodString;
            connectedAt: z.ZodNumber;
            status: z.ZodEnum<{
                invalid: "invalid";
                valid: "valid";
            }>;
            invalidReason: z.ZodOptional<z.ZodString>;
            credential: z.ZodDiscriminatedUnion<[z.ZodObject<{
                kind: z.ZodLiteral<"token">;
                token: z.ZodString;
                login: z.ZodNullable<z.ZodString>;
            }, z.core.$strict>, z.ZodObject<{
                kind: z.ZodLiteral<"oauth">;
                accessToken: z.ZodString;
                refreshToken: z.ZodNullable<z.ZodString>;
                expiresAt: z.ZodNullable<z.ZodNumber>;
                target: z.ZodObject<{
                    authorizeUrl: z.ZodString;
                    tokenUrl: z.ZodString;
                }, z.core.$strict>;
            }, z.core.$strict>], "kind">;
        }, z.core.$strict>>;
        activeAccountId: z.ZodNullable<z.ZodString>;
        pinnedInstance: z.ZodOptional<z.ZodString>;
        mapping: z.ZodOptional<z.ZodObject<{
            defaultProjectPath: z.ZodNullable<z.ZodString>;
            containerProjectPaths: z.ZodRecord<z.ZodString, z.ZodString>;
        }, z.core.$strict>>;
        preferences: z.ZodOptional<z.ZodObject<{
            sessionComments: z.ZodBoolean;
        }, z.core.$strict>>;
        sessions: z.ZodOptional<z.ZodRecord<z.ZodString, z.ZodObject<{
            identifier: z.ZodString;
            instance: z.ZodOptional<z.ZodString>;
            sessionOrigin: z.ZodNullable<z.ZodString>;
            started: z.ZodBoolean;
            completed: z.ZodBoolean;
            failure: z.ZodBoolean;
        }, z.core.$strict>>>;
    }, z.core.$strict>>;
}, z.core.$strict>;
type AccountHealth = z.infer<typeof healthEntrySchema>;
export type TrackerCredential = z.infer<typeof credentialSchema>;
export type StoredTrackerAccount = z.infer<typeof accountSchema> & {
    health?: AccountHealth;
};
export type StoredTracker = z.infer<typeof trackerSchema>;
type SessionRecord = z.infer<typeof sessionRecordSchema>;
type PublicAccount = Omit<StoredTrackerAccount, 'key' | 'credential' | 'revision' | 'name' | 'avatarUrl' | 'invalidReason' | 'providerId' | 'health'> & {
    id: string;
    method: TrackerCredential['kind'];
    name?: string;
    avatarUrl?: string;
    invalidReason?: string;
    health?: AccountHealth;
};
type ConnectAccount = Pick<StoredTrackerAccount, 'providerId' | 'login' | 'name' | 'avatarUrl'>;
type HealthReport = {
    state: 'ok';
} | {
    state: 'needs-attention';
    reason: string;
};
export declare const trackerAccountsHealthPersistPath: (dataDir: string) => string;
export declare const createTrackerAccounts: ({ persistPath, now, fsImpl }: {
    persistPath: string;
    now?: () => number;
    fsImpl?: typeof fs;
}) => Readonly<{
    beginConnect: (providerId: string) => symbol;
    cancelConnect: (providerId: string, expected?: symbol) => boolean;
    read: (providerId: string) => Promise<{
        client?: {
            id: string;
            secret?: string | undefined;
            target: {
                authorizeUrl: string;
                tokenUrl: string;
            };
            instance: string;
        } | undefined;
        accounts: {
            key: string;
            providerId: string;
            login: string | null;
            instance: string;
            name?: string | undefined;
            avatarUrl?: string | undefined;
            revision: string;
            connectedAt: number;
            status: "invalid" | "valid";
            invalidReason?: string | undefined;
            credential: {
                kind: "token";
                token: string;
                login: string | null;
            } | {
                kind: "oauth";
                accessToken: string;
                refreshToken: string | null;
                expiresAt: number | null;
                target: {
                    authorizeUrl: string;
                    tokenUrl: string;
                };
            };
        }[];
        activeAccountId: string | null;
        pinnedInstance?: string | undefined;
        mapping?: {
            defaultProjectPath: string | null;
            containerProjectPaths: Record<string, string>;
        } | undefined;
        preferences?: {
            sessionComments: boolean;
        } | undefined;
        sessions?: Record<string, {
            identifier: string;
            instance?: string | undefined;
            sessionOrigin: string | null;
            started: boolean;
            completed: boolean;
            failure: boolean;
        }> | undefined;
    } | null>;
    publicView: (providerId: string) => Promise<{
        instance: string | null;
        accounts: PublicAccount[];
        activeAccountId: string | null;
        hasClient: boolean;
        clients: string[];
    }>;
    list: () => Promise<{
        [k: string]: {
            instance: string | null;
            accounts: PublicAccount[];
            activeAccountId: string | null;
            hasClient: boolean;
            clients: string[];
        };
    }>;
    connect: (providerId: string, { instance, account, credential, replaces }: {
        instance: string;
        account: ConnectAccount;
        credential: TrackerCredential;
        replaces?: string;
    }, expectedConnection?: symbol) => Promise<{
        instance: string | null;
        accounts: PublicAccount[];
        activeAccountId: string | null;
        hasClient: boolean;
        clients: string[];
    } | null>;
    setClient: (providerId: string, { instance, clientId, clientSecret, target }: {
        instance: string;
        clientId: string;
        clientSecret?: string;
        target: TrackerOAuthTarget;
    }) => Promise<{
        instance: string | null;
        accounts: PublicAccount[];
        activeAccountId: string | null;
        hasClient: boolean;
        clients: string[];
    }>;
    readClient: (providerId: string, target: TrackerOAuthTarget) => Promise<{
        id: string;
        secret: string;
    } | null>;
    activate: (providerId: string, accountId: string) => Promise<boolean>;
    removeAccount: (providerId: string, accountId: string, { keepServer }?: {
        keepServer?: boolean;
    }) => Promise<boolean>;
    pinServer: (providerId: string, instance: string) => Promise<{
        instance: string | null;
        changed: boolean;
    }>;
    markInvalid: (providerId: string, accountId: string, reason: string, expectedRevision?: string) => Promise<boolean>;
    setHealth: (providerId: string, accountId: string, report: HealthReport, expectedRevision?: string) => Promise<{
        accepted: boolean;
        changed: boolean;
        health: null;
    } | {
        accepted: boolean;
        changed: boolean;
        health: {
            state: "needs-attention";
            reason: string;
            checkedAt: number;
        };
    }>;
    updateCredential: (providerId: string, accountId: string, credential: TrackerCredential, expectedRevision?: string) => Promise<string | null>;
    mapping: (providerId: string) => Promise<{
        defaultProjectPath: string | null;
        containerProjectPaths: Record<string, string>;
    }>;
    setMapping: (providerId: string, { defaultProjectPath, containerProjectPaths }: NonNullable<StoredTracker['mapping']>) => Promise<{
        defaultProjectPath: string | null;
        containerProjectPaths: Record<string, string>;
    } | null>;
    preferences: (providerId: string) => Promise<{
        sessionComments: boolean;
    }>;
    setPreferences: (providerId: string, { sessionComments }: NonNullable<StoredTracker['preferences']>) => Promise<{
        sessionComments: boolean;
    }>;
    sessionRecord: (providerId: string, sessionId: string) => Promise<{
        identifier: string;
        instance?: string | undefined;
        sessionOrigin: string | null;
        started: boolean;
        completed: boolean;
        failure: boolean;
    } | null>;
    writeSessionRecord: (providerId: string, sessionId: string, record: SessionRecord) => Promise<false | {
        identifier: string;
        instance?: string | undefined;
        sessionOrigin: string | null;
        started: boolean;
        completed: boolean;
        failure: boolean;
    }>;
    remove: (providerId: string) => Promise<boolean>;
}>;
export {};
