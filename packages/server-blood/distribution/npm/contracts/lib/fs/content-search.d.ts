import type nodePath from 'node:path';
import type { spawn as nodeSpawn } from 'node:child_process';
export interface ContentMatch {
    path: string;
    relativePath: string;
    line: number;
    column: number;
    text: string;
    ranges: [number, number][];
    cutStart: boolean;
}
export type ContentSearchResult = {
    status: 'ok';
    matches: ContentMatch[];
    stopped: 'limit' | 'deadline' | null;
} | {
    status: 'unavailable';
} | {
    status: 'invalid-pattern' | 'failed';
    message: string;
} | {
    status: 'aborted';
};
interface ContentSearchRuntimeOptions {
    spawn: typeof nodeSpawn;
    path: Pick<typeof nodePath, 'sep' | 'join'>;
    resolveRipgrepBinary: () => Promise<string | null>;
    deadlineMs?: number;
}
export interface ContentSearchOptions {
    query: string;
    regex: boolean;
    includeHidden?: boolean;
    respectGitignore?: boolean;
    resultRoot?: string | null | undefined;
    limit?: number;
    signal?: AbortSignal;
}
export declare const CONTENT_SEARCH_DEFAULT_LIMIT = 200;
export declare const CONTENT_SEARCH_MAX_LIMIT = 500;
export declare const CONTENT_SEARCH_MAX_QUERY_LENGTH = 1024;
export declare const createContentSearchRuntime: ({ spawn, path, resolveRipgrepBinary, deadlineMs, }: ContentSearchRuntimeOptions) => {
    searchFileContents: (rootPath: string, options: ContentSearchOptions) => Promise<ContentSearchResult>;
};
export {};
