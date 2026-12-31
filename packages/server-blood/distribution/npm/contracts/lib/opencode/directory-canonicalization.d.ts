import { directoryReachability } from '../directory-reachability/index.js';
import type { SessionClient } from '../openchamber-sessions/opencode-client-contract.js';
import type { RealpathCacheOptions } from '../path-realpath-cache.js';
export type CanonicalizeDirectory = (directory: string) => Promise<string>;
export type SessionDirectoryCanonicalizer = () => CanonicalizeDirectory | null;
export declare const isInsideDirectory: (directory: string, root: string | null | undefined) => boolean;
export declare const createSessionDirectoryCanonicalizer: ({ sharesFilesystem, realpath, }: {
    sharesFilesystem: () => boolean;
    realpath?: CanonicalizeDirectory;
}) => SessionDirectoryCanonicalizer;
export declare const canonicalizeWith: (canonicalize: CanonicalizeDirectory | null | undefined, directory: string) => Promise<string>;
export declare const relocateSessionsFromDriveTargets: ({ projects, client, platform, resolve, resolveTarget, checkDirectory, }: {
    projects: readonly string[];
    client: SessionClient;
    platform?: string;
    resolve?: CanonicalizeDirectory;
    resolveTarget?: CanonicalizeDirectory;
    checkDirectory?: typeof directoryReachability.check;
}) => Promise<number>;
export declare const canonicalizeMoveBodyDirectory: <Body>(body: Body, canonicalize: CanonicalizeDirectory) => Promise<Body>;
export declare const canonicalizeCreateBodyDirectory: <Body>(body: Body, canonicalize: CanonicalizeDirectory, chatsRoot: string | null | undefined) => Promise<Body>;
type CreateBodyRefusal = {
    status: 400 | 413;
    body: {
        error: string;
    };
};
export declare const readCanonicalCreateBody: <Body>(readBody: () => Promise<Body>, canonicalize: CanonicalizeDirectory, chatsRoot: string | null | undefined) => Promise<{
    body: Body;
    refusal?: never;
} | {
    refusal: CreateBodyRefusal;
    body?: never;
}>;
export declare const createDirectoryQueryCanonicalizer: ({ realpath, checkDirectory, ...cacheOptions }?: RealpathCacheOptions & {
    checkDirectory?: typeof directoryReachability.check;
}) => (requestUrl: string) => Promise<string>;
export {};
