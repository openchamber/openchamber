import type { SyncAdapter } from '../contracts.js';
import type { AccountSyncServices } from './services.js';
type FoldersAdapterServices = Pick<AccountSyncServices, 'sessionFoldersStore' | 'projectIdentityRuntime' | 'dataDir' | 'deviceId' | 'sessionIndex' | 'machineIdentity' | 'projectWorktrees'>;
export declare const createFoldersAdapter: ({ sessionFoldersStore: store, projectIdentityRuntime, dataDir, deviceId, sessionIndex, machineIdentity, projectWorktrees }: FoldersAdapterServices, keyspace: string) => SyncAdapter;
export {};
