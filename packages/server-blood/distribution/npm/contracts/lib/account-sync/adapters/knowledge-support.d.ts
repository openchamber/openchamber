import { type JsonObject } from '../../../vendor/account-core/index.js';
import { z } from 'zod';
import type { ApplyOp, ApplyResult, DirtyHint, ItemBody, Listing, MergeInput, MergeResult, SyncAdapter } from '../contracts.js';
import type { AccountSyncServices } from './services.js';
export declare const idleUpload: {
    readonly mode: 'idle';
    readonly maxWaitMs: number;
};
export declare const knowledgeDefaults: {
    readonly schemaVersion: 1;
    readonly keepBase: 'body';
    readonly compress: true;
    readonly pad: false;
    readonly available: () => {
        readonly ok: true;
    };
};
export declare const entryId: z.ZodString;
export declare const timestamp: z.ZodNumber;
export declare const revision: (item: ItemBody) => string;
export declare const withRevision: (item: ItemBody) => {
    item: ItemBody;
    revision: string;
};
export declare const keyParts: (key: string) => string[];
export declare const mergeRecords: (input: MergeInput, valueOf: (item: ItemBody) => JsonObject) => Record<string, import("../../../vendor/account-core/index.js").JsonValue> | null;
export declare const mergeJsonFields: (input: MergeInput) => MergeResult;
export declare const portableProject: (scope: string) => boolean;
export declare const projectsFor: (identity: AccountSyncServices['projectIdentityRuntime'], scope: string) => string[];
export declare const listedScope: <Entry>(listing: Listing, scope: string, load: () => Promise<Entry[] | null>, describe: (entry: Entry) => {
    id: string;
    fingerprint: string;
    machineBound?: boolean;
} | null) => Promise<void>;
export declare const applyEntries: (ops: ApplyOp[], apply: (op: ApplyOp) => Promise<ApplyResult>) => Promise<ApplyResult[]>;
export declare const entryResult: (op: ApplyOp, result: 'applied' | 'changed' | 'invalid' | 'missing-dependency' | 'unavailable') => ApplyResult;
export declare const watchTogether: (markDirty: (hint?: DirtyHint) => void, ...watches: SyncAdapter['watch'][]) => () => void;
export declare const snapshotItems: (adapter: Pick<SyncAdapter, 'list' | 'read'>, dir: string) => Promise<void>;
