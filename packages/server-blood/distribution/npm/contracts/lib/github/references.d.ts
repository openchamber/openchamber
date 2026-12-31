import type { Octokit } from '@octokit/rest';
export interface GitHubReferenceLink {
    kind: 'issue' | 'pull';
    number: number;
    url: string;
    createdAt: string | null;
    author: {
        login: string;
        avatarUrl?: string;
    } | null;
    title?: string;
    repo?: string;
    willCloseTarget?: boolean;
}
export declare function fetchReferenceLinks({ octokit, owner, repo, number }: {
    octokit: Octokit;
    owner: string;
    repo: string;
    number: number;
}): Promise<GitHubReferenceLink[]>;
export declare const referencesField: (octokit: Octokit, owner: string, repo: string, number: number) => Promise<{
    references?: GitHubReferenceLink[];
}>;
