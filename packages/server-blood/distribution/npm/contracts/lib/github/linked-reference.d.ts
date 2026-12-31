import { searchGitHubReferences } from './reference-search.js';
type SearchInput = Parameters<typeof searchGitHubReferences>[0];
export declare function searchLinkedReference({ octokit, instance, link, kind, state, people }: Pick<SearchInput, 'octokit' | 'kind' | 'state' | 'people'> & {
    instance: string;
    link: string;
}): Promise<{
    connected: boolean;
    repo: null;
    items: never[];
    cursor: null;
    hasMore: boolean;
    total: number;
} | {
    items: import("./contracts.js").Reference[];
    cursor: string | null;
    hasMore: boolean;
    total: number;
    connected: boolean;
    repo: {
        owner: string;
        repo: string;
        url: string;
    };
}>;
export {};
