import fs from 'node:fs/promises';
export interface ManagedSshCredentialRecord {
    id: string;
    privateKeyPath: string;
    fingerprint: string;
    passphraseCredentialId?: string;
}
export declare function createManagedSshCredentialStore({ filePath, fsImpl, lockWaitMs }?: {
    filePath?: string;
    fsImpl?: typeof fs;
    lockWaitMs?: number;
}): Readonly<{
    read: () => Promise<Readonly<{
        version: 1;
        keys: readonly Readonly<ManagedSshCredentialRecord>[];
    }>>;
    lookup: (id: string) => Promise<Readonly<ManagedSshCredentialRecord> | null>;
    replace: (keys: readonly ManagedSshCredentialRecord[]) => Promise<Readonly<{
        version: 1;
        keys: readonly Readonly<ManagedSshCredentialRecord>[];
    }>>;
    append: (record: ManagedSshCredentialRecord, { maxKeys }?: {
        maxKeys?: number | undefined;
    }) => Promise<Readonly<{
        version: 1;
        keys: readonly Readonly<ManagedSshCredentialRecord>[];
    }>>;
    importCredential: <Result>(fingerprint: string, change: (current: ManagedSshCredentialRecord | null) => Promise<{
        result: Result;
        next?: ManagedSshCredentialRecord | null;
        rollback?: () => Promise<void>;
    }>) => Promise<Result>;
}>;
