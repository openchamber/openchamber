import type { createGitCredentialResolver } from './credential-resolver.js';
import type { GitIdentityAccount, PublicGitIdentityProfile } from './identity-storage.js';
export type ManagedGitAccounts = {
    readAccount: (account: GitIdentityAccount) => Promise<{
        credentialId: string;
        credentialRevision: number;
        providerUserId: string;
    } | null>;
    credentialResolver: Pick<ReturnType<typeof createGitCredentialResolver>, 'resolve'>;
};
export type RemoteCredential = {
    args: string[];
    env: NodeJS.ProcessEnv;
    secrets: string[];
    release: () => Promise<void>;
};
export declare const leaseAccountHttpsCredential: (remoteUrl: string, account: GitIdentityAccount, accounts: ManagedGitAccounts, timeoutMs: number, configuredKeys?: readonly string[]) => Promise<RemoteCredential | null>;
export declare const proposeRemoteIdentity: (profiles: PublicGitIdentityProfile[], remoteUrl: string, defaultIdentityId: string | null) => PublicGitIdentityProfile | null;
export declare const createRemoteCredentials: ({ accounts, readDefaultIdentityId, platform }: {
    accounts: ManagedGitAccounts;
    readDefaultIdentityId: () => Promise<string | null>;
    platform?: NodeJS.Platform;
}) => (remoteUrl: string, cwd: string, base: NodeJS.ProcessEnv, timeoutMs: number) => Promise<RemoteCredential | null>;
