interface FetchOptions {
    directory?: string | undefined;
    method?: string;
    body?: object;
    query?: Record<string, string>;
}
export declare function resolveQueuedSlashCommand<Result>(text: string, directory: string | undefined, openCodeFetch: (fetchPath: string, options?: FetchOptions) => Promise<Result>): Promise<{
    name: string;
    arguments: string;
} | null>;
export {};
