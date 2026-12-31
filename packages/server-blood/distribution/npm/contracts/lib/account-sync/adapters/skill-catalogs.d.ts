import type { SyncAdapter } from '../contracts.js';
import type { AccountSyncServices } from './services.js';
export declare const createSkillCatalogsAdapter: ({ dataDir, settingsRuntime }: Pick<AccountSyncServices, 'dataDir' | 'settingsRuntime'>) => SyncAdapter;
