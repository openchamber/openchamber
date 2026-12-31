import type { SyncAdapter } from '../contracts.js';
import type { AccountSyncServices } from './services.js';
export declare const createDraftsAdapter: ({ sessionDraftsStore: store, projectIdentityRuntime, dataDir }: Pick<AccountSyncServices, 'sessionDraftsStore' | 'projectIdentityRuntime' | 'dataDir'>) => SyncAdapter;
