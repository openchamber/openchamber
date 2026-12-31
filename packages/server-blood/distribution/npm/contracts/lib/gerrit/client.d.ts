import type { GerritJson, GerritQuery } from './contracts.js';
export type GerritFailure = 'invalid-token' | 'temporarily-unavailable' | 'provider-error' | 'unreachable';
export interface GerritClientOptions {
    origin: string;
    login?: string | null | undefined;
    password?: string | null | undefined;
    fetch?: typeof fetch | undefined;
    timeoutMs?: number | undefined;
    delay?: (ms: number) => Promise<void>;
}
export declare class GerritRequestError extends Error {
    kind: GerritFailure;
    status?: number;
    constructor(kind: GerritFailure, message: string, status?: number | null);
}
export declare function classifyGerritFailure(error: {
    name?: unknown;
    code?: unknown;
    cause?: unknown;
} | null | undefined): GerritFailure;
export declare function createGerritClient({ origin, login, password, fetch: fetchImpl, timeoutMs, delay, }: GerritClientOptions): Readonly<{
    get: (path: string, query?: GerritQuery) => Promise<import("zod").JSONType>;
    base64: (path: string, query?: GerritQuery) => Promise<Buffer<ArrayBuffer>>;
    post: (path: string, body?: GerritJson) => Promise<import("zod").JSONType>;
    put: (path: string, body?: GerritJson) => Promise<import("zod").JSONType>;
    delete: (path: string) => Promise<import("zod").JSONType>;
    page: (path: string, query: GerritQuery, { start, limit, changes }?: {
        start?: number;
        limit?: number;
        changes?: boolean;
    }) => Promise<{
        items: import("zod").JSONType[];
        hasMore: boolean;
    }>;
}>;
