import fs from 'node:fs';
import type { ProviderId } from '../source-control/provider-id.js';
declare const TRANSPORTS: readonly ['account', 'ssh', 'system', 'anonymous'];
export type GitIdentityTransport = typeof TRANSPORTS[number];
export type GitIdentityAccount = {
    provider: ProviderId;
    instance: string;
    accountId: string;
};
export type PublicGitIdentityProfile = {
    id: string;
    name: string;
    userName: string;
    userEmail: string;
    account: GitIdentityAccount | null;
    transport: GitIdentityTransport;
    sshCredentialId?: string;
    signCommits?: boolean | undefined;
    signingKey?: string | null | undefined;
    color?: string | null | undefined;
    icon?: string | null | undefined;
};
export type StoredGitIdentityProfile = {
    id: string;
    userName: string;
    userEmail: string;
    name?: unknown;
    account?: unknown;
    transport?: unknown;
    sshCredentialId?: unknown;
    signCommits?: unknown;
    signingKey?: unknown;
    color?: unknown;
    icon?: unknown;
    sshKey?: unknown;
};
export type GitIdentityState = {
    profiles: StoredGitIdentityProfile[];
};
export type GitIdentityStoreOptions = {
    dataDir?: string;
    filePath?: string;
    fsImpl?: typeof fs;
    lockWaitMs?: number;
    legacyFilePath?: string | undefined;
};
export declare const parsePublicGitIdentityProfile: <Value>(value: Value, expectedId?: string) => PublicGitIdentityProfile;
export declare const toPublicGitIdentityProfile: (value: StoredGitIdentityProfile) => PublicGitIdentityProfile;
export declare function createGitIdentityStore({ dataDir, filePath, fsImpl, lockWaitMs, legacyFilePath, }?: GitIdentityStoreOptions): Readonly<{
    saveProfiles: <Data>(data: Data) => GitIdentityState;
    getProfiles: () => StoredGitIdentityProfile[];
    getProfile: <Id>(id: Id) => StoredGitIdentityProfile | null;
    createProfile: <Input>(profileData: Input) => {
        id: string;
        name: string;
        userName: string;
        userEmail: string;
        account: GitIdentityAccount | null;
        transport: GitIdentityTransport;
        sshCredentialId?: string;
        signCommits?: boolean | undefined;
        signingKey?: string | null | undefined;
        color: string;
        icon: string;
    };
    updateProfile: <Updates>(id: string, updates: Updates) => {
        name: string;
        userName: string;
        userEmail: string;
        account: GitIdentityAccount | null;
        transport: GitIdentityTransport;
        sshCredentialId?: unknown;
        signCommits?: unknown;
        signingKey?: unknown;
        color?: unknown;
        icon?: unknown;
        sshKey?: unknown;
        id: string;
    };
    deleteProfile: (id: string) => boolean;
    importProfile: <Result>(id: string, change: (current: StoredGitIdentityProfile | null) => {
        result: Result;
        next?: PublicGitIdentityProfile | null;
    }) => Result;
    subscribeChanges: (notify: (hint?: {
        origin: 'user';
    }) => void) => () => void;
}>;
export declare const getGitIdentityStore: () => Readonly<{
    saveProfiles: <Data>(data: Data) => GitIdentityState;
    getProfiles: () => StoredGitIdentityProfile[];
    getProfile: <Id>(id: Id) => StoredGitIdentityProfile | null;
    createProfile: <Input>(profileData: Input) => {
        id: string;
        name: string;
        userName: string;
        userEmail: string;
        account: GitIdentityAccount | null;
        transport: GitIdentityTransport;
        sshCredentialId?: string;
        signCommits?: boolean | undefined;
        signingKey?: string | null | undefined;
        color: string;
        icon: string;
    };
    updateProfile: <Updates>(id: string, updates: Updates) => {
        name: string;
        userName: string;
        userEmail: string;
        account: GitIdentityAccount | null;
        transport: GitIdentityTransport;
        sshCredentialId?: unknown;
        signCommits?: unknown;
        signingKey?: unknown;
        color?: unknown;
        icon?: unknown;
        sshKey?: unknown;
        id: string;
    };
    deleteProfile: (id: string) => boolean;
    importProfile: <Result>(id: string, change: (current: StoredGitIdentityProfile | null) => {
        result: Result;
        next?: PublicGitIdentityProfile | null;
    }) => Result;
    subscribeChanges: (notify: (hint?: {
        origin: 'user';
    }) => void) => () => void;
}>;
export declare const getProfiles: () => StoredGitIdentityProfile[];
export declare const getProfile: <Id>(id: Id) => StoredGitIdentityProfile | null;
export declare const createProfile: <Input>(profileData: Input) => {
    id: string;
    name: string;
    userName: string;
    userEmail: string;
    account: GitIdentityAccount | null;
    transport: GitIdentityTransport;
    sshCredentialId?: string;
    signCommits?: boolean | undefined;
    signingKey?: string | null | undefined;
    color: string;
    icon: string;
};
export declare const updateProfile: <Updates>(id: string, updates: Updates) => {
    name: string;
    userName: string;
    userEmail: string;
    account: GitIdentityAccount | null;
    transport: GitIdentityTransport;
    sshCredentialId?: unknown;
    signCommits?: unknown;
    signingKey?: unknown;
    color?: unknown;
    icon?: unknown;
    sshKey?: unknown;
    id: string;
};
export declare const deleteProfile: (id: string) => boolean;
export {};
