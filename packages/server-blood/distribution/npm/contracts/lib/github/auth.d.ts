import fs from 'node:fs/promises';
import type { AuthCredentialFields, AuthUser, GitHubAccountInput, GitHubCredential } from '../source-control/auth-storage.js';
export declare const GH_CLI_ACCOUNT_ID = "gh-cli";
export type LocalCredential = GitHubCredential & {
    accountId: string;
    credentialRevision: number;
    legacyCurrent?: boolean;
};
interface StoreOptions {
    filePath?: string;
    fsImpl?: typeof fs;
    lockWaitMs?: number;
}
type SaveCredential = Omit<GitHubAccountInput, 'source'> & {
    source?: GitHubAccountInput['source'];
};
type Host = string | null | undefined;
export declare function githubCliAccountId(userId: number): string;
export declare function createGitHubAuthStore({ filePath, fsImpl, lockWaitMs }?: StoreOptions): Readonly<{
    getActiveForHost: (host: Host) => Promise<LocalCredential | null>;
    listAccountsForHost: (host: Host) => Promise<{
        id: string;
        credentialId: string;
        credentialRevision: number;
        providerUserId: string;
        providerUserStatus: string;
        user: AuthUser;
        scope: string;
        current: boolean;
        source: "oauth" | "pat";
        status: "invalid" | "valid";
    }[]>;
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
        accountId: string;
        credentialRevision: number;
        legacyCurrent?: boolean;
        host: string;
    } | null>;
    setAccountForHost: (host: Host, { accessToken, scope, tokenType, user, source }: SaveCredential) => Promise<LocalCredential>;
    activateForHost: (host: Host, credentialId: string) => Promise<boolean>;
    markInvalidForHost: (host: GitHubErrorIdentity['instance'], credentialId: GitHubErrorIdentity['accountId'], reason?: string) => Promise<boolean>;
    removeAccountForHost: (host: Host, credentialId: string) => Promise<boolean>;
    setCliDisabledForHost: (host: Host, disabled: boolean) => Promise<boolean>;
    setCliActiveForHost: (host: Host, active: boolean, login?: string | null) => Promise<boolean>;
    listOAuthAccounts: () => Promise<{
        provider: string;
        instance: string;
        account: string;
        label: string;
    }[]>;
    listAccounts: () => Promise<{
        id: string;
        credentialId: string;
        credentialRevision: number;
        providerUserId: string;
        providerUserStatus: string;
        user: AuthUser;
        scope: string;
        current: boolean;
        source: "oauth" | "pat";
        status: "invalid" | "valid";
    }[]>;
    setAccount: (args: SaveCredential) => Promise<LocalCredential>;
    markInvalid: (credentialId: GitHubErrorIdentity['accountId'], reason?: string) => Promise<boolean>;
}>;
export declare const getGitHubAuthForHost: (host: string) => Promise<(AuthCredentialFields & {
    accessToken: string;
    tokenType: string;
    createdAt: number;
    token?: never;
    refreshToken?: never;
    expiresAt?: never;
} & {
    id: string;
    credentialRevision: number;
    accountId: string;
}) | null> | Promise<LocalCredential | null>;
export declare const getGitHubAuth: (host?: string | null) => Promise<(AuthCredentialFields & {
    accessToken: string;
    tokenType: string;
    createdAt: number;
    token?: never;
    refreshToken?: never;
    expiresAt?: never;
} & {
    id: string;
    credentialRevision: number;
    accountId: string;
}) | null> | Promise<LocalCredential | null>;
export declare const getGitHubAuthAccounts: () => Promise<{
    id: string;
    credentialId: string;
    credentialRevision: number;
    providerUserId: string;
    providerUserStatus: string;
    user: AuthUser;
    scope: string;
    current: boolean;
    source: "oauth" | "pat";
    status: "invalid" | "valid";
}[]>;
export declare const getGitHubAuthAccountsForHost: (host: string) => Promise<{
    id: string;
    credentialId: string;
    credentialRevision: number;
    providerUserId: string;
    providerUserStatus: string;
    user: AuthUser;
    scope: string;
    current: boolean;
    source: "oauth" | "pat";
    status: "invalid" | "valid";
}[]>;
export declare const getGitHubAuthByAccountId: (credentialId: string | undefined, revision?: number) => Promise<{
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
} | {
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
    accountId: string;
    credentialRevision: number;
    legacyCurrent?: boolean;
    host: string;
} | null>;
export declare function setGitHubAuth({ accessToken, scope, tokenType, user, accountId, source }: SaveCredential & {
    accountId?: string;
}): Promise<LocalCredential>;
export declare function setGitHubAuthForHost(host: string, { accessToken, scope, tokenType, user, source }: SaveCredential): Promise<{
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
} | LocalCredential>;
export declare function activateGitHubAuthForHost(host: string, credentialId: string): Promise<boolean>;
export interface GitHubErrorIdentity {
    instance?: unknown;
    accountId?: unknown;
}
export declare const markGitHubAuthAccountInvalid: (credentialId: GitHubErrorIdentity['accountId'], reason?: string) => Promise<boolean>;
export declare const markGitHubAuthAccountInvalidForHost: (host: GitHubErrorIdentity['instance'], credentialId: GitHubErrorIdentity['accountId'], reason?: string) => Promise<boolean>;
export declare const removeGitHubAuthAccountForHost: (host: string, credentialId: string) => Promise<boolean>;
export declare function getGitHubClientId(): string;
export declare function getGitHubScopes(): string;
export declare function isGhCliDisabled(): boolean;
export declare function setGhCliDisabled(disabled: boolean): Promise<void>;
export declare function setGhCliActive(active: boolean, login?: string | null): Promise<void>;
export declare const isGhCliDisabledForHost: (host: string) => Promise<boolean>;
export declare const isGhCliActiveForHost: (host: string) => Promise<boolean>;
export declare const setGhCliDisabledForHost: (host: string, disabled: boolean) => Promise<void> | Promise<boolean>;
export declare const setGhCliActiveForHost: (host: string, active: boolean, login?: string | null) => Promise<void> | Promise<boolean>;
export declare const getGhCliLoginForHost: (host: string) => Promise<string | null>;
export {};
