import type { JsonValue } from '../shared/json-values.js';
import type { NetworkOperationStoreOptions, StoredNetworkSnapshot } from './network-storage-contracts.js';
export declare function createGitNetworkOperationStore({ filePath, fsImpl, now, maxRecords, terminalRetentionMs, maxBytes, lockWaitMs, }?: NetworkOperationStoreOptions): Readonly<{
    claim: (snapshot: JsonValue) => Promise<StoredNetworkSnapshot>;
    update: (operationId: string, input: JsonValue) => Promise<StoredNetworkSnapshot>;
    recover: () => Promise<StoredNetworkSnapshot[]>;
    read: (operationId: string) => Promise<StoredNetworkSnapshot | null>;
}>;
