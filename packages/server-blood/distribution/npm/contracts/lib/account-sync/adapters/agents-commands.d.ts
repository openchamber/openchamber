import type { SyncAdapter } from '../contracts.js';
import type { AccountSyncServices } from './services.js';
export declare const createAgentCommandAdapters: ({ openCodeConfigDir }: Pick<AccountSyncServices, 'openCodeConfigDir'>) => [SyncAdapter, SyncAdapter];
