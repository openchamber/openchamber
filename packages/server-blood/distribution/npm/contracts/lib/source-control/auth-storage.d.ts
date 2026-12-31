import fs from 'node:fs/promises';
export type AuthJson = null | boolean | number | string | AuthJson[] | {
    [key: string]: AuthJson;
};
export type AuthUser = {
    id: number | string;
    login: string;
    avatarUrl?: string;
    name?: string;
    email?: string;
};
export type AuthUserInput = Omit<AuthUser, 'avatarUrl' | 'name' | 'email'> & {
    avatarUrl?: string | null | undefined;
    name?: string | null | undefined;
    email?: string | null | undefined;
};
export type ExtensionToken = {
    origin: string;
    token: string;
    user: AuthUser;
    scope: string;
};
export type AuthCredentialFields = {
    credentialId: string;
    revision: number;
    providerUserId: string;
    user: AuthUser;
    source: 'oauth' | 'pat';
    scope: string;
    status: 'valid' | 'invalid';
    invalidReason?: string | undefined;
};
export type OriginCredential = AuthCredentialFields & {
    token: string;
    refreshToken?: string;
    expiresAt?: number;
    accessToken?: never;
    tokenType?: never;
    createdAt?: never;
};
export type GitHubCredential = AuthCredentialFields & {
    accessToken: string;
    tokenType: string;
    createdAt: number;
    token?: never;
    refreshToken?: never;
    expiresAt?: never;
};
type StoredCredential = OriginCredential | GitHubCredential;
export type AuthCredential = StoredCredential & {
    id: string;
    credentialRevision: number;
    accountId?: string;
};
type GitHubStoredAccount = GitHubCredential & {
    id: string;
    credentialRevision: number;
    accountId: string;
};
export type AuthInstance<Credential = AuthCredential> = {
    activeCredentialId: string | null;
    credentials: Credential[];
    cliDisabled: boolean;
    cliActive: boolean;
    cliLogin?: string | null;
    sshUrl?: string | null;
};
export type AuthSection<Credential = AuthCredential> = {
    instances: {
        [instance: string]: AuthInstance<Credential>;
    };
    raw?: never;
};
export interface PublicAuthInstance<Credential = AuthCredential> {
    activeAccountId: string | null;
    accounts: Credential[];
    cliDisabled: boolean;
    cliActive: boolean;
    sshUrl?: string;
    cliLogin?: string;
}
export interface OriginAccountInput {
    token: string;
    user: AuthUserInput;
    source: 'oauth' | 'pat';
    scope?: string;
    refreshToken?: string | undefined;
    expiresIn?: number | undefined;
}
export interface GitHubAccountInput {
    accessToken: AuthJson;
    user: AuthUserInput;
    source: 'oauth' | 'pat';
    scope?: string | undefined;
    tokenType?: string | undefined;
}
export interface GitHubCredentialInvalidation<Host, Id> {
    markAccountInvalid(host: Host, credentialId: Id, reason?: string): Promise<boolean>;
}
export interface AuthStoreOptions {
    filePath: string;
    fsImpl?: typeof fs;
    lockWaitMs?: number;
    refreshOAuthToken?: (input: {
        provider: string;
        origin: string;
        refreshToken: string;
    }) => Promise<{
        accessToken: string;
        refreshToken?: string;
        expiresIn?: number;
    }>;
    now?: () => number;
}
export declare function createSourceControlAuthStore({ filePath, fsImpl, lockWaitMs, refreshOAuthToken, now }: AuthStoreOptions): Readonly<{
    listInstances: () => Promise<string[]>;
    listSshUrls: () => Promise<{
        [origin: string]: string;
    }>;
    listAccounts: (origin: string) => Promise<AuthCredential[]>;
    renewAccount: (origin: string, credentialId: string) => Promise<boolean>;
    readInstance: (origin: string) => Promise<PublicAuthInstance<AuthCredential>>;
    readAccount: (origin: string, credentialId: string, revision?: number | null) => Promise<AuthCredential | null>;
    setAccount: (origin: string, { token, user, source, scope, refreshToken, expiresIn }: OriginAccountInput) => Promise<{
        credentialId: string;
        revision: number;
        providerUserId: string;
        user: AuthUser;
        source: 'oauth' | 'pat';
        scope: string;
        status: 'valid' | 'invalid';
        invalidReason?: string | undefined;
        token: string;
        refreshToken?: string;
        expiresAt?: number;
        accessToken?: never;
        tokenType?: never;
        createdAt?: never;
        id: string;
        credentialRevision: number;
    }>;
    activate: (origin: string, credentialId: string) => Promise<boolean>;
    removeAccount: (origin: string, credentialId: string) => Promise<boolean>;
    markAccountInvalid: (origin: string, credentialId: string, reason?: string) => Promise<boolean>;
    setSshUrl: (origin: string, sshUrl: string | null) => Promise<string | null>;
    setCliDisabled: (origin: string, disabled: boolean) => Promise<boolean>;
    setCliActive: (origin: string, active: boolean) => Promise<boolean>;
    listExtensionTokens: () => Promise<{
        provider: string;
        credentialId: string;
        value: {
            origin: string;
            token: string;
            user: AuthUser;
            scope: string;
        };
    }[]>;
    importExtensionToken: <Result>(provider: string, id: string, change: (current: ExtensionToken | null) => {
        result: Result;
        next?: ExtensionToken | null;
    }) => Promise<Result>;
    listOAuthAccounts: () => Promise<{
        provider: string;
        instance: string;
        account: string;
        label: string;
    }[]>;
    section: (provider: string) => Readonly<{
        listInstances: () => Promise<string[]>;
        listSshUrls: () => Promise<{
            [origin: string]: string;
        }>;
        listAccounts: (origin: string) => Promise<AuthCredential[]>;
        renewAccount: (origin: string, credentialId: string) => Promise<boolean>;
        readInstance: (origin: string) => Promise<PublicAuthInstance<AuthCredential>>;
        readAccount: (origin: string, credentialId: string, revision?: number | null) => Promise<AuthCredential | null>;
        setAccount: (origin: string, { token, user, source, scope, refreshToken, expiresIn }: OriginAccountInput) => Promise<{
            credentialId: string;
            revision: number;
            providerUserId: string;
            user: AuthUser;
            source: 'oauth' | 'pat';
            scope: string;
            status: 'valid' | 'invalid';
            invalidReason?: string | undefined;
            token: string;
            refreshToken?: string;
            expiresAt?: number;
            accessToken?: never;
            tokenType?: never;
            createdAt?: never;
            id: string;
            credentialRevision: number;
        }>;
        activate: (origin: string, credentialId: string) => Promise<boolean>;
        removeAccount: (origin: string, credentialId: string) => Promise<boolean>;
        markAccountInvalid: (origin: string, credentialId: string, reason?: string) => Promise<boolean>;
        setSshUrl: (origin: string, sshUrl: string | null) => Promise<string | null>;
        setCliDisabled: (origin: string, disabled: boolean) => Promise<boolean>;
        setCliActive: (origin: string, active: boolean) => Promise<boolean>;
    }>;
    dropSection: (provider: string) => Promise<boolean>;
    github: Readonly<{
        listInstances: () => Promise<string[]>;
        listAccounts: (host: string) => Promise<GitHubStoredAccount[]>;
        readInstance: (host: string) => Promise<PublicAuthInstance<GitHubStoredAccount>>;
        readAccount: (host: string, credentialId: string, revision?: number) => Promise<GitHubStoredAccount | null>;
        readAccountAnyInstance: (credentialId: string | undefined, revision?: number) => Promise<{
            credentialId: string;
            revision: number;
            providerUserId: string;
            user: AuthUser;
            source: 'oauth' | 'pat';
            scope: string;
            status: 'valid' | 'invalid';
            invalidReason?: string | undefined;
            accessToken: string;
            tokenType: string;
            createdAt: number;
            token?: never;
            refreshToken?: never;
            expiresAt?: never;
            id: string;
            credentialRevision: number;
            accountId: string;
            host: string;
        } | null>;
        setAccount: (host: string, { accessToken, user, source, scope, tokenType }: GitHubAccountInput) => Promise<{
            credentialId: string;
            revision: number;
            providerUserId: string;
            user: AuthUser;
            source: 'oauth' | 'pat';
            scope: string;
            status: 'valid' | 'invalid';
            invalidReason?: string | undefined;
            accessToken: string;
            tokenType: string;
            createdAt: number;
            token?: never;
            refreshToken?: never;
            expiresAt?: never;
            id: string;
            accountId: string;
            credentialRevision: number;
        }>;
        activate: (host: string, credentialId: string) => Promise<boolean>;
        markAccountInvalid: <Id>(host: string, credentialId: Id, reason?: string) => Promise<boolean>;
        removeAccount: (host: string, credentialId: string) => Promise<boolean>;
        setCliDisabled: (host: string, disabled: boolean) => Promise<boolean>;
        setCliActive: (host: string, active: boolean, login?: string | null) => Promise<boolean>;
    }>;
}>;
export {};
