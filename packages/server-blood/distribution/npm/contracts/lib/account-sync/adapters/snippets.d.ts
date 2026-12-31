import type { SyncAdapter } from '../contracts.js';
import type { AccountSyncServices } from './services.js';
export declare const createSnippetsAdapter: ({ openCodeConfigDir }: Pick<AccountSyncServices, 'openCodeConfigDir'>) => SyncAdapter;
