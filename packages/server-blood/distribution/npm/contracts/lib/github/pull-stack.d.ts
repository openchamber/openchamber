import type { Octokit } from '@octokit/rest';
type PullRequestQuery = {
    octokit: Octokit;
    owner: string;
    repo: string;
    number: number;
};
export declare function fetchPullStack({ octokit, owner, repo, number }: PullRequestQuery): Promise<{
    number: number;
    base: string;
    layers: {
        number: number;
        title: string;
        url: string;
        state: "closed" | "merged" | "open";
        draft: boolean;
        head: string;
    }[];
} | null>;
export {};
