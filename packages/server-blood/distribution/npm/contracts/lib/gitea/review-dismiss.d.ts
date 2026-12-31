import type { createGiteaClient } from './client.js';
type Client = ReturnType<typeof createGiteaClient>;
type DismissInput = {
    reviewId: string;
    dismissed: boolean;
    message?: string | undefined;
};
export declare function dismissReview(client: Client, reviewsUrl: string, { reviewId, dismissed, message }: DismissInput): Promise<{}>;
export declare function reconcileReviewDismiss(client: Client, reviewsUrl: string, reviewId: string, dismissed: boolean): Promise<{
    state: string;
    result?: object;
}>;
export {};
