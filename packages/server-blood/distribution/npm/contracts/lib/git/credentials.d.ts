import fsp from 'node:fs/promises';
import type { CredentialFileExecutor, SshPassphrases } from './credential-contracts.js';
import type { createManagedSshCredentialStore } from './ssh-credential-storage.js';
type SshStore = ReturnType<typeof createManagedSshCredentialStore>;
interface InventoryConfiguration {
    store: SshStore;
    snapshotRoot: string;
    discoveryRoot: string;
    managedKeyRoot: string;
}
type MissingInventoryConfiguration = {
    store?: undefined;
    snapshotRoot?: never;
    discoveryRoot?: never;
    managedKeyRoot?: never;
};
type InventoryOptions = (InventoryConfiguration | MissingInventoryConfiguration) & {
    fsImpl?: typeof fsp;
    executeFile?: CredentialFileExecutor;
    passphrases?: SshPassphrases;
    now?: () => number;
    idFactory?: () => string;
    candidateTtlMs?: number;
};
interface DiscoveredSshCandidate {
    candidateId?: string;
    label: string;
    fingerprint?: string;
    capability: {
        status: string;
        reason?: string;
    };
}
type ImportCandidateInput = ({
    candidateId: string;
    expectedFingerprint: string;
    confirmed: true;
} | {
    candidateId?: string;
    expectedFingerprint?: string;
    confirmed?: false;
}) & {
    passphrase?: string;
};
export declare function createManagedSshInventory({ store, snapshotRoot, discoveryRoot, managedKeyRoot, fsImpl, executeFile, passphrases, now, idFactory, candidateTtlMs, }?: InventoryOptions): Readonly<{
    inventory: () => Promise<{
        status: string;
        credentials: {
            credentialId: string;
            label: string;
            fingerprint: string;
            capability: {
                status: string;
                reason: string;
            } | {
                reason?: undefined;
                status: string;
            };
        }[];
    }>;
    discover: ({ passphrase }?: {
        passphrase?: string;
    }) => Promise<{
        status: string;
        candidates: DiscoveredSshCandidate[];
        truncated: boolean;
    }>;
    import: ({ candidateId, expectedFingerprint, confirmed, passphrase }?: ImportCandidateInput) => Promise<{
        status: string;
        reason: string;
        credentials?: undefined;
        selectedCredential?: undefined;
    } | {
        reason?: undefined;
        status: string;
        credentials: {
            credentialId: string;
            label: string;
            fingerprint: string;
            capability: {
                status: string;
                reason: string;
            } | {
                reason?: undefined;
                status: string;
            };
        }[];
        selectedCredential: {
            credentialId: string;
            label: string;
            fingerprint: string;
            capability: {
                status: string;
                reason: string;
            } | {
                reason?: undefined;
                status: string;
            };
        };
    }>;
    assertAvailable: (credentialId: string) => Promise<void>;
    presentation: (credentialId: string, deadline?: number) => Promise<Readonly<{
        fingerprint: string;
    }> | null>;
}>;
export {};
