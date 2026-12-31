import type { SyncAdapter } from '../contracts.js';
import type { AccountSyncServices } from './services.js';
export declare const PROFILE_NAMESPACE = "profile";
export declare const PROFILE_KEY = "preferences";
export declare const createProfileAdapter: (services: Pick<AccountSyncServices, 'settingsRuntime'>) => SyncAdapter;
