import type { SyncAdapter } from '../contracts.js';
import type { AccountSyncServices } from './services.js';
export declare const createMagicPromptsAdapter: ({ dataDir, magicPromptRuntime }: Pick<AccountSyncServices, 'dataDir' | 'magicPromptRuntime'>) => SyncAdapter;
