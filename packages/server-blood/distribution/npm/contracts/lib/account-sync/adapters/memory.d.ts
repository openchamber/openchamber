import type { SyncAdapter } from '../contracts.js';
import type { AccountSyncServices } from './services.js';
export declare const createMemorySyncAdapter: ({ agentMemoryRuntime: store, projectIdentityRuntime: identity }: Pick<AccountSyncServices, 'agentMemoryRuntime' | 'projectIdentityRuntime'>) => SyncAdapter;
