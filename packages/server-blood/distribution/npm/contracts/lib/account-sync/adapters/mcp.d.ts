import type { SyncAdapter } from '../contracts.js';
import { type ConfigSyncStore } from './config-values.js';
export declare const createMcpAdapter: (store: ConfigSyncStore) => SyncAdapter & {
    machineBound(): string[];
};
