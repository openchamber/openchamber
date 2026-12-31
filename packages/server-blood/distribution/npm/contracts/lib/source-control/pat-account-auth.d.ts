import { ownedOriginInstance } from './origin-instance.js';
import type { AuthUserInput, createSourceControlAuthStore } from './auth-storage.js';
import type { AccountEvents, ProviderDescriptor, ProviderSession } from './provider-contract.js';
import type { normalizeSshUrl, parseSshUrl } from './ssh-url.js';
type PatUser = AuthUserInput & {
    username?: string;
};
type PatStore = ReturnType<ReturnType<typeof createSourceControlAuthStore>['section']>;
interface PatFailure {
    message?: unknown;
    kind?: unknown;
    status?: unknown;
    code?: unknown;
    response?: unknown;
    cause?: unknown;
}
interface PatCli {
    status?(origin: string): Promise<PatUser | null>;
    tokenResult?(origin: string): Promise<{
        gone?: boolean;
        token?: string;
        unknown?: boolean;
        reason?: string;
    }>;
    listInstances(): Promise<string[]>;
}
export interface PatAccountAuthOptions {
    descriptor: ProviderDescriptor;
    store: PatStore;
    events: Pick<AccountEvents, 'connected' | 'invalidated' | 'removed'>;
    verify(origin: string, token: string | undefined, credentials?: {
        username: string | undefined;
    }): Promise<PatUser>;
    probe(origin: string, token?: string, credentials?: {
        username: string | undefined;
    }): Promise<{
        supported: boolean;
        version?: string | null | undefined;
        message?: string | undefined;
        edition?: string | null;
    }>;
    classifyFailure(error: PatFailure | null | undefined): PatFailure['kind'];
    ownerElsewhere?: ((input: {
        origin: string;
        version: string | null | undefined;
        edition: string | null | undefined;
    }) => {
        id: string;
        label: string;
    } | null | Promise<{
        id: string;
        label: string;
    } | null>) | null;
    normalizeSshUrl?: typeof normalizeSshUrl | null;
    parseSshUrl?: typeof parseSshUrl | null;
    cli?: PatCli | null;
}
type CliBlock = {
    available: boolean;
    disabled: boolean;
    active: boolean;
    user?: PatUser & {
        provider: string;
        instance: string;
    };
};
export interface AccountStatus {
    provider: string;
    instance: string;
    status: PatFailure['kind'];
    connected: boolean;
    accounts: Array<{
        id: string;
        credentialId: string;
        credentialRevision: number;
        providerUserId: string;
        providerUserStatus: string;
        user: PatUser & {
            provider: string;
            instance: string;
        };
        current: boolean;
        source: string;
        status: string;
        scope?: string;
    }>;
    user?: PatUser & {
        provider: string;
        instance: string;
    };
    scope?: string;
    cli?: CliBlock;
    message?: unknown;
}
export declare function createPatAccountAuth({ descriptor, store, events, verify, probe, classifyFailure, ownerElsewhere, normalizeSshUrl, parseSshUrl, cli, }: PatAccountAuthOptions): Readonly<{
    auth: Readonly<{
        setCliDisabled: ({ instance: origin, disabled }: {
            instance: string;
            disabled: boolean;
        }) => Promise<{
            available: boolean;
            disabled: boolean;
        }>;
        capabilities: ({ instance: origin }: {
            instance: string;
        }) => Promise<{
            authentication: boolean;
            authenticationMethods: {
                device: Readonly<{
                    available: false;
                    reason: "unsupported";
                }>;
                pat: Readonly<{
                    available: false;
                    reason: "unsupported";
                }> | {
                    available: boolean;
                };
                cli: Readonly<{
                    available: false;
                    reason: "unsupported";
                }> | {
                    available: boolean;
                    reason?: undefined;
                } | {
                    available: boolean;
                    reason: string;
                };
            };
        }>;
        status: ({ instance }: {
            instance: string;
        }) => Promise<AccountStatus>;
        accounts: ({ instance: origin }: {
            instance: string;
        }) => Promise<{
            id: string;
            credentialId: string;
            credentialRevision: number;
            providerUserId: string;
            providerUserStatus: string;
            user: PatUser & {
                provider: string;
                instance: string;
            };
            current: boolean;
            source: string;
            status: string;
            scope?: string;
        }[] | {
            id: string;
            credentialId: string;
            credentialRevision: number;
            providerUserId: string;
            providerUserStatus: string;
            user: {
                id: number | string;
                login: string;
                avatarUrl?: string;
                name?: string;
                email?: string;
                provider: string;
                instance: string;
            };
            scope: string;
            current: boolean;
            source: "oauth" | "pat";
            status: string;
        }[]>;
        connectToken: ({ instance: origin, token, username }: {
            instance: string;
            token: string;
            username?: string;
        }) => Promise<{
            connected: boolean;
            user: {
                id: number | string;
                avatarUrl?: string | null | undefined;
                name?: string | null | undefined;
                email?: string | null | undefined;
                username?: string;
                login: string;
            };
        }>;
        activate: ({ instance: origin, accountId }: {
            instance: string;
            accountId: string;
        }) => Promise<AccountStatus>;
        remove: ({ instance: origin, accountId }: {
            instance: string;
            accountId: string;
        }) => Promise<{
            removed: boolean;
        }>;
        resolveAccount: ({ instance: origin, accountId: requestedAccountId }: {
            instance: string;
            accountId?: string;
        }) => Promise<Readonly<ProviderSession>>;
        invalidateAccount: ({ instance: origin, accountId, persisted }: {
            instance: string;
            accountId: string;
            persisted?: boolean;
        }) => Promise<boolean>;
        readCurrentAccountId: ({ instance: origin }: {
            instance: string;
        }) => Promise<string | null>;
        listInstances: () => Promise<string[]>;
        readSshUrl: ({ instance: origin }: {
            instance: string;
        }) => Promise<string | null>;
        listSshHosts: () => Promise<{
            instance: string;
            sshUrl: string;
        }[]>;
        setSshUrl: ({ instance: origin, sshUrl }: {
            instance: string;
            sshUrl: string | null;
        }) => Promise<{
            sshUrl: string | null;
        }>;
        listConnectedAccounts: () => Promise<{
            account: {
                provider: string;
                instance: string;
                accountId: string;
            };
            user: import("./auth-storage.js").AuthUser;
            credential: {
                credentialRevision: number;
                providerUserId: string;
            };
        }[]>;
        ownsHost: (input: Parameters<typeof ownedOriginInstance>[0] & {
            sshPort?: number;
            knownSshHosts?: Array<{
                instance: string;
                sshUrl: string;
            }>;
        }) => string | null;
    } | {
        setCliDisabled?: undefined;
        capabilities: ({ instance: origin }: {
            instance: string;
        }) => Promise<{
            authentication: boolean;
            authenticationMethods: {
                device: Readonly<{
                    available: false;
                    reason: "unsupported";
                }>;
                pat: Readonly<{
                    available: false;
                    reason: "unsupported";
                }> | {
                    available: boolean;
                };
                cli: Readonly<{
                    available: false;
                    reason: "unsupported";
                }> | {
                    available: boolean;
                    reason?: undefined;
                } | {
                    available: boolean;
                    reason: string;
                };
            };
        }>;
        status: ({ instance }: {
            instance: string;
        }) => Promise<AccountStatus>;
        accounts: ({ instance: origin }: {
            instance: string;
        }) => Promise<{
            id: string;
            credentialId: string;
            credentialRevision: number;
            providerUserId: string;
            providerUserStatus: string;
            user: PatUser & {
                provider: string;
                instance: string;
            };
            current: boolean;
            source: string;
            status: string;
            scope?: string;
        }[] | {
            id: string;
            credentialId: string;
            credentialRevision: number;
            providerUserId: string;
            providerUserStatus: string;
            user: {
                id: number | string;
                login: string;
                avatarUrl?: string;
                name?: string;
                email?: string;
                provider: string;
                instance: string;
            };
            scope: string;
            current: boolean;
            source: "oauth" | "pat";
            status: string;
        }[]>;
        connectToken: ({ instance: origin, token, username }: {
            instance: string;
            token: string;
            username?: string;
        }) => Promise<{
            connected: boolean;
            user: {
                id: number | string;
                avatarUrl?: string | null | undefined;
                name?: string | null | undefined;
                email?: string | null | undefined;
                username?: string;
                login: string;
            };
        }>;
        activate: ({ instance: origin, accountId }: {
            instance: string;
            accountId: string;
        }) => Promise<AccountStatus>;
        remove: ({ instance: origin, accountId }: {
            instance: string;
            accountId: string;
        }) => Promise<{
            removed: boolean;
        }>;
        resolveAccount: ({ instance: origin, accountId: requestedAccountId }: {
            instance: string;
            accountId?: string;
        }) => Promise<Readonly<ProviderSession>>;
        invalidateAccount: ({ instance: origin, accountId, persisted }: {
            instance: string;
            accountId: string;
            persisted?: boolean;
        }) => Promise<boolean>;
        readCurrentAccountId: ({ instance: origin }: {
            instance: string;
        }) => Promise<string | null>;
        listInstances: () => Promise<string[]>;
        readSshUrl: ({ instance: origin }: {
            instance: string;
        }) => Promise<string | null>;
        listSshHosts: () => Promise<{
            instance: string;
            sshUrl: string;
        }[]>;
        setSshUrl: ({ instance: origin, sshUrl }: {
            instance: string;
            sshUrl: string | null;
        }) => Promise<{
            sshUrl: string | null;
        }>;
        listConnectedAccounts: () => Promise<{
            account: {
                provider: string;
                instance: string;
                accountId: string;
            };
            user: import("./auth-storage.js").AuthUser;
            credential: {
                credentialRevision: number;
                providerUserId: string;
            };
        }[]>;
        ownsHost: (input: Parameters<typeof ownedOriginInstance>[0] & {
            sshPort?: number;
            knownSshHosts?: Array<{
                instance: string;
                sshUrl: string;
            }>;
        }) => string | null;
    }>;
    tokenFor: (session: ProviderSession) => string | undefined;
    userFor: (session: ProviderSession) => PatUser | undefined;
    loginFor: (session: ProviderSession) => string | undefined;
    sshUrlFor: (session: ProviderSession) => string | null;
    readCredential: ({ instance, credentialId, credentialRevision }: {
        instance: string;
        credentialId: string;
        credentialRevision?: number;
    }) => Promise<{
        credentialId: string;
        credentialRevision: number;
        providerUserId: string;
        status: "invalid" | "valid";
        source: "oauth" | "pat";
        user: import("./auth-storage.js").AuthUser;
        secret: string | undefined;
    } | null>;
}>;
export {};
