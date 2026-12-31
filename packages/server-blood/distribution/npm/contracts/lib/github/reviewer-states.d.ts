type GitHubUser = {
    login: string;
    avatarUrl?: string | null | undefined;
};
type ReviewRequest = {
    requestedReviewer: {
        __typename: string;
        login?: string | undefined;
        avatarUrl?: string | null | undefined;
    } | null;
};
type ReviewNode = {
    author: GitHubUser | null;
    state: string;
    createdAt?: string | null | undefined;
};
export type GitHubReviewerState = {
    id: string;
    login: string;
    avatarUrl?: string | undefined;
    state: 'pending' | 'approved' | 'changes_requested' | 'commented' | 'dismissed';
};
export declare const toReviewers: (reviewRequests: ReviewRequest[]) => {
    login?: string | undefined;
    avatarUrl?: string | undefined;
    id: string;
}[];
export declare const toReviewerStates: (reviews: ReviewNode[], reviewRequests: ReviewRequest[]) => GitHubReviewerState[];
export {};
