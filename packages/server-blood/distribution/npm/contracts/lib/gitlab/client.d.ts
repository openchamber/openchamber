/// <reference path="./gitbeaker.d.ts" />
import type { Gitlab } from '@gitbeaker/rest';
import type { JsonValue } from '../shared/json-values.js';
type RequestValue = JsonValue | Date | undefined | RequestValue[] | RequestFields;
interface RequestFields {
    [key: string]: RequestValue;
}
export interface GitLabClientOptions {
    origin: string;
    token: string | undefined;
    tokenType?: 'token' | 'oauth';
    fetch?: (request: Request) => Promise<Response>;
}
export interface GitLabRequesterService {
    headers: Record<string, string>;
    authHeaders?: Record<string, () => Promise<string>>;
    url: string;
}
export interface GitLabRequesterOptions {
    body?: FormData | RequestFields;
    searchParams?: RequestFields;
    sudo?: string | number;
    signal?: AbortSignal;
    asStream?: boolean;
}
export type GitLabRequester = ReturnType<ReturnType<typeof createRequesterFn>>;
declare function createRequesterFn(fetchImpl: NonNullable<GitLabClientOptions['fetch']>): (serviceOptions: GitLabRequesterService) => {
    get: (endpoint: string, options?: GitLabRequesterOptions) => Promise<{
        body: Blob | ReadableStream<Uint8Array<ArrayBufferLike>> | JsonValue;
        headers: {
            [k: string]: string;
        };
        status: number;
    }>;
    post: (endpoint: string, options?: GitLabRequesterOptions) => Promise<{
        body: Blob | ReadableStream<Uint8Array<ArrayBufferLike>> | JsonValue;
        headers: {
            [k: string]: string;
        };
        status: number;
    }>;
    put: (endpoint: string, options?: GitLabRequesterOptions) => Promise<{
        body: Blob | ReadableStream<Uint8Array<ArrayBufferLike>> | JsonValue;
        headers: {
            [k: string]: string;
        };
        status: number;
    }>;
    patch: (endpoint: string, options?: GitLabRequesterOptions) => Promise<{
        body: Blob | ReadableStream<Uint8Array<ArrayBufferLike>> | JsonValue;
        headers: {
            [k: string]: string;
        };
        status: number;
    }>;
    delete: (endpoint: string, options?: GitLabRequesterOptions) => Promise<{
        body: Blob | ReadableStream<Uint8Array<ArrayBufferLike>> | JsonValue;
        headers: {
            [k: string]: string;
        };
        status: number;
    }>;
};
export interface GitLabDownloadOptions {
    range?: string | undefined;
    signal?: AbortSignal | undefined;
}
export declare function createGitLabDownloader({ origin, token, tokenType, fetch: fetchImpl }: GitLabClientOptions): (apiPath: string, { range, signal }?: GitLabDownloadOptions) => Promise<Response>;
export declare function createGitLabClient({ origin, token, tokenType, fetch: fetchImpl }: GitLabClientOptions): Gitlab;
export {};
