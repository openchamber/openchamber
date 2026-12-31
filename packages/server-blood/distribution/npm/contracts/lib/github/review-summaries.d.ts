import { z } from 'zod';
import { type ContextReviewFields } from './context-reviewers.js';
import type { Octokit } from './contracts.js';
import { toReviewers, type GitHubReviewerState } from './reviewer-states.js';
import type { ReferenceReview } from './contracts.js';
export type { ContextReviewFields } from './context-reviewers.js';
declare const reviewNodeSchema: z.ZodObject<{
    databaseId: z.ZodOptional<z.ZodNullable<z.ZodNumber>>;
    author: z.ZodNullable<z.ZodObject<{
        login: z.ZodString;
        avatarUrl: z.ZodOptional<z.ZodNullable<z.ZodString>>;
    }, z.core.$strip>>;
    body: z.ZodString;
    state: z.ZodString;
    createdAt: z.ZodNullable<z.ZodString>;
    url: z.ZodString;
}, z.core.$strip>;
type ReviewNode = z.infer<typeof reviewNodeSchema>;
export declare const readReferenceReviews: (octokit: Octokit, owner: string, repo: string, number: number) => Promise<ReviewNode[] | undefined>;
export declare const readReviewContext: (octokit: Octokit, route: {
    owner: string;
    repo: string;
}, number: number, requested: readonly {
    login?: string | undefined;
    avatar_url?: string | undefined;
}[] | undefined, identity: {
    provider: string;
    instance: string;
}) => Promise<ContextReviewFields>;
type ReviewRequests = Parameters<typeof toReviewers>[0];
type PullReviewSurface = {
    reviewers: ReturnType<typeof toReviewers>;
    reviews?: ReferenceReview[];
    reviewerStates?: GitHubReviewerState[];
    canDismissReviews?: boolean;
};
export declare const readPullReviewSurface: (rosterRead: Promise<ReviewNode[] | undefined>, requests: ReviewRequests, viewer: {
    permission: string | null | undefined;
    state: string;
}) => Promise<PullReviewSurface>;
