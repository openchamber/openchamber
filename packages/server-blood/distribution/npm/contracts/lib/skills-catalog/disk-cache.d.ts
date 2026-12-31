type JsonValue = string | number | boolean | null | JsonValue[] | {
    [key: string]: JsonValue;
};
export interface PersistedCacheEntry {
    expiresAt: number;
    value: object;
}
export declare const isPersistedCacheEntry: (value: unknown) => value is PersistedCacheEntry;
export declare const readDiskCache: (fileName: string) => {
    [key: string]: JsonValue;
} | null;
export declare const writeDiskCache: (fileName: string, data: Record<string, PersistedCacheEntry>) => boolean;
export declare const createDiskBackedEntries: (fileName: string) => {
    entries: Map<string, PersistedCacheEntry>;
    load: () => void;
    ignoreDisk: () => void;
    scheduleWrite: () => void;
};
export {};
