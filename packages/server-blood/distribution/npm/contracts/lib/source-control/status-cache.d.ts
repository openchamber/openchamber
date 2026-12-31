import type { SourceControlJsonObject } from '@openchamber/sdk';
export interface StatusCacheContext {
    instance: string;
    accountId: string;
    credentialRevision: number | null;
    repositoryId: string;
    bindingRevision: number;
    directory: string;
    branch: string;
    remote: string;
    localTip?: string | null;
}
export interface StatusCacheOptions {
    ttlMs: number;
    maxEntries?: number;
    now?: () => number;
}
interface StatusCacheScope {
    instance?: unknown;
    accountId?: unknown;
    repositoryId?: unknown;
    directory?: unknown;
    branch?: unknown;
}
type StampedStatus<Status> = Status & {
    fetchedAt: number;
};
export declare const createChangeRequestStatusCache: <Status extends {
    fetchedAt?: unknown;
} = SourceControlJsonObject>({ ttlMs, maxEntries, now }: StatusCacheOptions) => Readonly<{
    fresh: (context: StatusCacheContext) => StampedStatus<Status> | null;
    last: (context: StatusCacheContext) => StampedStatus<Status> | null;
    begin: () => number;
    store: (context: StatusCacheContext, data: Status, started?: number) => Status & {
        fetchedAt: number;
    };
    invalidate: (scope: StatusCacheScope) => void;
}>;
export {};
