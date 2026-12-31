import type { createGitLabClient } from './client.js';
type Client = ReturnType<typeof createGitLabClient>;
type NumberedTarget = {
    projectId: string;
    number: number;
};
export declare function reconcileReviewDismiss(client: Client, providerTarget: NumberedTarget): Promise<{
    state: string;
    result?: object;
}>;
export declare function dismissReview(client: Client, providerTarget: NumberedTarget): Promise<{}>;
export {};
