import type { JsonValue } from '../shared/json-values.js';
export interface GiteaFailure {
    kind?: unknown;
    code?: unknown;
    cause?: unknown;
    name?: unknown;
}
export type GiteaFetch = (input: string, init: Omit<RequestInit, 'body'> & {
    body?: string | undefined;
}) => Promise<Response>;
export type GiteaQuery = Record<string, JsonValue | undefined>;
export type GiteaBody = null | boolean | number | string | GiteaBody[] | {
    [key: string]: GiteaBody | undefined;
};
export interface GiteaClientOptions {
    origin: string;
    token?: string | null | undefined;
    fetch?: GiteaFetch | undefined;
    timeoutMs?: number | undefined;
    delay?: (ms: number) => Promise<void>;
    label?: string | undefined;
    namespace?: string | null;
}
interface PageOptions {
    page?: number;
    limit?: number;
}
interface CollectionOptions {
    limit?: number;
    maxItems?: number;
    message?: string;
}
export declare class GiteaRequestError extends Error {
    kind: string;
    status?: number;
    constructor(kind: string, message: string, status?: number | null);
}
export declare function classifyGiteaFailure(error: GiteaFailure | null | undefined): string;
export declare function createGiteaClient({ origin, token, fetch: fetchImpl, timeoutMs, delay, label, namespace, }: GiteaClientOptions): Readonly<{
    get: (path: string, query?: GiteaQuery) => Promise<JsonValue>;
    text: (path: string, query?: GiteaQuery) => Promise<string | null>;
    bytes: (path: string, query?: GiteaQuery) => Promise<Buffer<ArrayBufferLike> | null>;
    post: (path: string, body?: GiteaBody) => Promise<JsonValue>;
    patch: (path: string, body?: GiteaBody) => Promise<JsonValue>;
    put: (path: string, body?: GiteaBody) => Promise<JsonValue>;
    delete: (path: string, body?: GiteaBody) => Promise<JsonValue>;
    page: (path: string, query?: GiteaQuery, { page: number, limit }?: PageOptions) => Promise<{
        items: JsonValue[];
        hasMore: boolean;
        total: number | null;
    }>;
    collection: (path: string, query?: GiteaQuery, { limit, maxItems, message }?: CollectionOptions) => Promise<JsonValue[]>;
}>;
export {};
