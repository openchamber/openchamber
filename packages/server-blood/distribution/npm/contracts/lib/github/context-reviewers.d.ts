import type { SourceControlReviewSummary } from '@openchamber/sdk';
type Identity = {
    provider: string;
    instance: string;
};
type RequestedReviewer = {
    login?: string | undefined;
    avatar_url?: string | undefined;
};
type ReviewerStateValue = 'pending' | 'approved' | 'changes_requested' | 'commented' | 'dismissed';
export type ContextReviewer = {
    provider: string;
    instance: string;
    id: string;
    username: string;
    avatarUrl?: string;
};
export type ContextReviewerState = {
    user: ContextReviewer;
    state: ReviewerStateValue;
};
export type ContextReviewFields = {
    reviews?: SourceControlReviewSummary[];
    reviewers: ContextReviewer[];
    reviewerStates?: ContextReviewerState[];
};
export declare const contextReviewFields: (reviews: SourceControlReviewSummary[], requested: readonly RequestedReviewer[] | undefined, identity: Identity) => ContextReviewFields;
export {};
