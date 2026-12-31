import type { FileStoreOptions } from './contracts.js';
import type { JsonValue } from '@opencode/client';
export declare const createArchiveStore: ({ dataDir, fsPromises, now, }: FileStoreOptions) => {
    load: () => Promise<{
        ok: boolean;
        entries: Record<string, number | null>;
    }>;
    getAll: ({ requireComplete }?: {
        requireComplete?: boolean;
    }) => Promise<{
        [k: string]: number | null;
    }>;
    entry: (id: JsonValue | undefined) => Promise<number | null | undefined>;
    forget: (ids: JsonValue | undefined) => Promise<{
        failedIds: string[];
    }>;
    filePath: string;
};
