import fs from 'node:fs/promises';
import type { BigIntStats, Stats } from 'node:fs';
import type { ProviderDescriptor } from '../source-control/provider-contract.js';
import type { ManagedSshCredentialRecord } from './ssh-credential-storage.js';
import type { CredentialResolveInput, CredentialResolverOptions, SshInspectionOptions, SshSnapshotOptions } from './credential-contracts.js';
export declare function createHttpsCredentialReference({ provider, instance, credentialId, credentialRevision, providerUserId, }: {
    provider: string;
    instance: string;
    credentialId: string;
    credentialRevision: number;
    providerUserId: string;
}): string;
export declare function createSshCredentialReference(keyId: string): string;
export declare function parseGitCredentialReference<Reference>(reference: Reference): Readonly<{
    version: 2;
    transport: "https";
    provider: string;
    instance: string;
    credentialId: string;
    credentialRevision: number;
    providerUserId: string;
}> | Readonly<{
    version: 1;
    transport: "ssh";
    keyId: string;
}>;
export declare function normalizeGitCredentialEndpoint<Endpoint>(endpoint: Endpoint): Readonly<{
    protocol: string;
    host: string;
    port: number;
    path: string;
}>;
export declare function gitLfsCredentialEndpointAliases<Endpoint>(endpoint: Endpoint, derivedFromRemote?: string): readonly Readonly<{
    protocol: string;
    host: string;
    port: number;
    path: string;
}>[];
export declare function normalizeGitRemoteEndpoint<RemoteUrl>(remoteUrl: RemoteUrl): Readonly<{
    protocol: string;
    host: string;
    port: number;
    path: string;
}>;
export declare const fileIdentity: (stats: Stats | BigIntStats) => string;
export declare const removeOwnedFile: (filePath: string, identity: string | null | undefined, fsImpl: typeof fs) => Promise<boolean>;
export declare const snapshotSshPrivateKey: ({ privateKeyPath, realpath, execute, fsImpl, snapshotRoot, operationId, deadline, controls, approvedRoot, expectedSourceIdentity, requirePrivateMode, rejectSymlinkPath, passphrase, }: SshSnapshotOptions) => Promise<Readonly<{
    privateKeyPath: string;
    snapshotIdentity: string;
    sourcePath: string;
    sourceIdentity: string;
    fingerprint: string;
    askpassEnv: NodeJS.ProcessEnv | undefined;
    cleanup: () => Promise<boolean>;
}>>;
export type SshKeySnapshot = Awaited<ReturnType<typeof snapshotSshPrivateKey>>;
export declare function inspectManagedSshCredential(record: ManagedSshCredentialRecord, { snapshotRoot, fsImpl, executeFile, deadline, passphrases }?: SshInspectionOptions): Promise<{
    status: string;
    reason: string;
} | {
    reason?: undefined;
    status: string;
}>;
export declare const endpointIsInstanceOrigin: (descriptor: ProviderDescriptor | null | undefined, origin: URL, endpoint: ReturnType<typeof normalizeGitCredentialEndpoint>) => boolean;
export declare const allowsManagedHttpsInstance: (descriptor: ProviderDescriptor, instance: string) => boolean;
export declare function createGitCredentialResolver({ readTransportCredential, describeProvider, lookupManagedSshKey, passphrases, realpath, executeFile, fsImpl, snapshotRoot, }?: CredentialResolverOptions): Readonly<{
    resolve: (input: CredentialResolveInput) => Promise<Readonly<{
        mode: "system";
    }> | Readonly<{
        mode: "anonymous";
    }> | Readonly<{
        mode: "managed";
        transport: "ssh";
        key: Readonly<{
            privateKeyPath: string;
            snapshotIdentity: string;
            sourcePath: string;
            sourceIdentity: string;
            fingerprint: string;
            askpassEnv: NodeJS.ProcessEnv | undefined;
            cleanup: () => Promise<boolean>;
        }>;
        allowedEndpoint: Readonly<{
            protocol: string;
            host: string;
            port: number;
            path: string;
        }>;
    }> | Readonly<{
        mode: "managed";
        transport: "https";
        username: string;
        password: string;
        actor: Readonly<{
            provider: string;
            instance: string;
            accountId: string;
            login: string | null;
        }>;
        allowedEndpoint: Readonly<{
            protocol: string;
            host: string;
            port: number;
            path: string;
        }>;
    }>>;
}>;
