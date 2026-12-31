import type { SyncAdapter } from '../contracts.js';
import type { AccountSyncServices } from './services.js';
export declare const createPluginsAdapter: ({ dataDir, openCodeConfigDir, pluginSwitchStore, refreshPluginSwitches }: Pick<AccountSyncServices, 'dataDir' | 'openCodeConfigDir' | 'pluginSwitchStore' | 'refreshPluginSwitches'>) => SyncAdapter;
