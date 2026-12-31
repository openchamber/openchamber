import type { Octokit } from './contracts.js';
import type { SourceControlMutationTarget } from '@openchamber/sdk';
import type { MutationCompletion } from '../source-control/mutation-storage.js';
type Project = {
    owner: string;
    name: string;
};
type MutationError = (message: string, code?: string, status?: number) => Error;
type DismissInput = {
    reviewId?: string | number;
    dismissed?: boolean;
    message?: string;
};
type DismissDigest = {
    target: SourceControlMutationTarget;
    reviewId: number;
    message: string;
};
export declare function normalizeReviewDismiss(body: DismissInput, digestOf: (fields: DismissDigest) => string, limits: {
    commentMaxLength: number;
}, mutationError: MutationError): {
    input: {
        reviewId: number;
        message: string;
    };
    digest: (target: SourceControlMutationTarget) => string;
};
export declare function resolveReviewDismissTarget<Target extends {
    number?: number | null;
}>(octokit: Octokit, project: Project, target: Target, reviewId: number, mutationError: MutationError): Promise<{
    providerTarget: {};
    target: Target;
}>;
export declare function performReviewDismiss(octokit: Octokit, project: Project, number: number, reviewId: number, message: string): Promise<{}>;
export declare function reconcileReviewDismiss(octokit: Octokit, project: Project, number: number, reviewId: number): Promise<MutationCompletion>;
export {};
