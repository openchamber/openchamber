import { WALKTHROUGH_VERSION } from './schema.js';
import type { ModelJson, ModelJsonObject } from './schema.js';
import type { ReadContext } from './contracts.js';
interface CacheKeyInput {
    repoRoot: string;
    sourceKey: string;
    providerID: unknown;
    modelID: unknown;
    language?: string;
    files: {
        path: string;
        status: string;
        hunks: {
            id: string;
        }[];
    }[];
    readContext?: ReadContext | undefined;
}
interface StorePointer {
    repoRoot: string;
    cacheKey: string;
    sourceKey?: string;
    generatedAt?: ModelJson | undefined;
    readContext?: ReadContext;
}
interface StoredEntry extends ModelJsonObject {
    walkthroughVersion: typeof WALKTHROUGH_VERSION;
    walkthrough: ModelJson & {
        chapters: ModelJson[];
    };
}
export declare function canonicalReadContext(readContext: ReadContext): Omit<ReadContext, 'linked'>;
export declare function canonicalReadContext(readContext?: ReadContext): Omit<ReadContext, 'linked'> | undefined;
export declare function buildCacheKey({ repoRoot, sourceKey, providerID, modelID, language, files, readContext }: CacheKeyInput): string;
export declare function readCachedWalkthrough(cacheKey: string): StoredEntry | null;
export declare function writeCachedWalkthrough<T extends object>(cacheKey: string, entry: T): boolean;
export declare function readPointer(repoRoot: string, sourceKey: string, readContext?: ReadContext): (ModelJsonObject & {
    cacheKey: string;
}) | null;
export declare function writePointer(repoRoot: string, sourceKey: string, pointer: StorePointer, readContext?: ReadContext): boolean;
export declare function pruneMissingRepositories(): Promise<number>;
export declare const __testing: {
    WALKTHROUGH_DIR: string;
    ENTRIES_DIR: string;
    POINTERS_DIR: string;
    MAX_ENTRIES: number;
    MAX_TOTAL_BYTES: number;
};
export {};
