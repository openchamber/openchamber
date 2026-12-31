import type { SyncAdapter } from '../contracts.js';
import type { AccountSyncServices } from './services.js';
export declare const createNotesTodosSyncAdapters: ({ projectContextRuntime: store, projectIdentityRuntime: identity }: Pick<AccountSyncServices, 'projectContextRuntime' | 'projectIdentityRuntime'>) => SyncAdapter[];
