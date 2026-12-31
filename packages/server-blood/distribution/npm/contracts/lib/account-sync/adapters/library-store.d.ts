import { jsonObjectSchema } from '../../../vendor/account-core/index.js';
import type { ItemBody, MergeInput, MergeResult } from '../contracts.js';
export declare const libraryDefaults: {
    schemaVersion: number;
    upload: {
        mode: "debounce";
        ms: number;
    };
    keepBase: "body";
    compress: true;
    pad: false;
    available: () => {
        ok: true;
    };
    scopeOf: () => string;
};
export declare const itemRevision: (item: ItemBody) => string;
export declare const globalListing: (items: Map<string, ItemBody>) => {
    scopes: {
        id: string;
        complete: boolean;
    }[];
    items: {
        key: string;
        scope: string;
        fingerprint: string;
    }[];
};
export declare const readLibraryItem: (items: Map<string, ItemBody>, key: string) => {
    item: ItemBody;
    revision: string;
};
export declare const snapshotLibrary: (dir: string, items: Map<string, ItemBody>) => Promise<void>;
export declare const mergeLibraryFields: ({ base, local, remote }: MergeInput, { sets, parse, }?: {
    sets?: string[];
    parse?: (item: ItemBody) => ReturnType<typeof jsonObjectSchema.parse>;
}) => MergeResult;
