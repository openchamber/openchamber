import type { ItemBody, SyncAdapter } from '../contracts.js';
import type { AccountSyncServices } from './services.js';
export declare const planDiff: ({ base, local, remote }: {
    base: ItemBody | null;
    local: ItemBody | null;
    remote: ItemBody | null;
}) => ({
    clean: true;
    text: string;
} | {
    clean: false;
    chunks: ({
        type: 'ok';
        lines: string[];
    } | ({
        type: 'conflict';
    } & import("../../../vendor/account-core/index.js").ConflictRegion))[];
    regions: import("../../../vendor/account-core/index.js").ConflictRegion[];
}) | null;
export declare const createPlansSyncAdapter: ({ projectContextRuntime: store, projectIdentityRuntime: identity }: Pick<AccountSyncServices, 'projectContextRuntime' | 'projectIdentityRuntime'>) => SyncAdapter;
