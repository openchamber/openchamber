import type { SourceControlProjectRef, SourceControlReviewSummary } from '@openchamber/sdk';
import type { createGitLabClient } from './client.js';
type Client = ReturnType<typeof createGitLabClient>;
export declare const readReviewSummaries: (client: Client, project: SourceControlProjectRef, number: number) => Promise<SourceControlReviewSummary[] | undefined>;
export declare const toReviewPerson: (value: Awaited<ReturnType<Client['Users']['showCurrentUser']>> | undefined) => {
    login: string;
    avatarUrl: string | undefined;
} | null;
export declare const gitlabReviewMethods: <Target extends {
    projectId: string;
    number: number;
}>(client: Client) => {
    dismissReview: (payload: {
        providerTarget: Target;
    }) => Promise<{}>;
    reconcileReviewDismiss: (providerTarget: Target) => Promise<{
        state: string;
        result?: object;
    }>;
};
export declare const reviewField: (reviews: SourceControlReviewSummary[] | undefined) => {} | {
    reviews: SourceControlReviewSummary[];
};
export {};
