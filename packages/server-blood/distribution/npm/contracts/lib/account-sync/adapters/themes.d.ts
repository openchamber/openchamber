import type { SyncAdapter } from '../contracts.js';
import type { AccountSyncServices } from './services.js';
export declare const createThemesAdapter: ({ dataDir, themeRuntime }: Pick<AccountSyncServices, 'dataDir' | 'themeRuntime'>) => SyncAdapter;
