import fs from 'node:fs/promises';
import type { BindingDraft, BindingStorageSnapshot, StoredBinding } from './binding-contract.js';
import type { AccountIdentity } from './provider-contract.js';
interface BindingStoreOptions {
    filePath: string;
    fsImpl?: typeof fs;
    lockWaitMs?: number;
}
type BindingRecord = BindingStorageSnapshot['repositories'][string];
type AdoptedAccount = AccountIdentity & {
    credentialRevision: number;
    providerUserId: string;
};
export declare function createBindingStore({ filePath, fsImpl, lockWaitMs }: BindingStoreOptions): {
    read: (repositoryId: string) => Promise<{
        revision: number;
        binding: StoredBinding | null;
    }>;
    compareAndSwap: {
        (repositoryId: string, expectedRevision: number, binding: BindingDraft): Promise<{
            revision: number;
            binding: StoredBinding;
        }>;
        (repositoryId: string, expectedRevision: number, binding: null): Promise<{
            revision: number;
            binding: null;
        }>;
        (repositoryId: string, expectedRevision: number, binding: BindingDraft | null): Promise<BindingRecord>;
    };
    reconcileAccount: ({ provider, instance, accountId }: AccountIdentity) => Promise<{
        revision: number;
        binding: StoredBinding | null;
    }[]>;
    adoptAccount: ({ provider, instance, accountId, credentialRevision, providerUserId }: AdoptedAccount) => Promise<{
        revision: number;
        binding: StoredBinding | null;
    }[]>;
};
export {};
