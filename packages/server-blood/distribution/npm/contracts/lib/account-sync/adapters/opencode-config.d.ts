import type { SyncAdapter } from '../contracts.js';
import { type ConfigSyncStore } from './config-values.js';
export declare const createOpenCodeConfigAdapter: (store: ConfigSyncStore) => SyncAdapter & {
    machineBound(): string[];
};
