import type { PullRequestQuery } from './contracts.js';
export declare function fetchReviewState({ octokit, owner, repo, number }: PullRequestQuery): Promise<{
    connected: boolean;
    viewerIsAuthor: boolean;
    headSha: string;
    draft: {
        id: string;
        body: string;
        comments: {
            id: string;
            path: string;
            side: "new" | "old";
            line: number | null;
            startLine: number | null;
            body: string;
            author: {
                login: string;
                avatarUrl: string | undefined;
            } | null;
        }[];
    } | null;
    threads: {
        id: string;
        path: string;
        side: "new" | "old";
        line: number | null;
        startLine: number | null;
        resolved: boolean;
        outdated: boolean;
        canReply: boolean;
        canResolve: boolean;
        comments: {
            id: string;
            body: string;
            createdAt: string;
            url: string;
            author: {
                login: string;
                avatarUrl: string | undefined;
            } | null;
        }[];
    }[];
    truncated: boolean;
}>;
export declare function readPendingReview({ octokit, owner, repo, number }: PullRequestQuery): Promise<{
    id: unknown;
    commit: {} | null;
} | null>;
