import type { Readable } from 'node:stream';
type FetchedAnswer = Readable & {
    statusCode?: number | undefined;
};
export interface SpaceFetchOptions {
    requestInside: (spaceId: string, request: {
        path: string;
        headers: Record<string, string>;
        timeoutMs: number;
    }) => Promise<FetchedAnswer>;
    maxBytes?: number;
    timeoutMs?: number;
}
export declare function createSpaceFetch({ requestInside, maxBytes, timeoutMs }: SpaceFetchOptions): (spaceId: string) => (url: string | URL, { method, signal }?: {
    method?: string;
    signal?: AbortSignal | null;
}) => Promise<Response>;
export {};
