export interface RealpathCacheOptions {
    realpath?: ((value: string) => Promise<string>) | undefined;
    successTtlMs?: number;
    failureTtlMs?: number;
    maxEntries?: number;
    fallbackOnError?: boolean;
    now?: () => number;
}
export declare const createRealpathCache: ({ realpath, successTtlMs, failureTtlMs, maxEntries, fallbackOnError, now, }?: RealpathCacheOptions) => {
    resolve: (value: string) => Promise<string>;
    clear: () => void;
    size: () => number;
};
