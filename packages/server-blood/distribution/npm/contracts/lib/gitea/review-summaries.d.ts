import type { SourceControlReviewSummary } from '@openchamber/sdk';
import type { JsonValue } from '../shared/json-values.js';
import type { GiteaIdentity } from './mappers.js';
import type { createGiteaClient } from './client.js';
export declare const readReviewContext: (reviews: JsonValue[], requested: JsonValue | undefined, identity: GiteaIdentity, fallbackUrl: string) => {
    reviewers: import("./mappers.js").GiteaUser[];
    verdicts: import("./mappers.js").GiteaVerdict[];
} | {
    reviewers: import("./mappers.js").GiteaUser[];
    verdicts: import("./mappers.js").GiteaVerdict[];
    reviews: SourceControlReviewSummary[];
    reviewerStates: import("./mappers.js").GiteaReviewerState[];
};
export declare const canDismissReviews: (repository: JsonValue | undefined, state: string) => boolean | undefined;
type Client = ReturnType<typeof createGiteaClient>;
export declare const giteaReviewMethods: <Target extends {
    number: number;
}>(client: Client, reviewsPath: (target: Target) => string) => {
    dismissReview: (payload: {
        providerTarget: Target;
        reviewId: string;
        dismissed: boolean;
        message?: string | undefined;
    }) => Promise<{}>;
    reconcileReviewDismiss: (providerTarget: Target, reviewId: string, dismissed: boolean) => Promise<{
        state: string;
        result?: object;
    }>;
};
export {};
