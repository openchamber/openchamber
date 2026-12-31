import type { Octokit } from './contracts.js';
type Project = {
    owner: string;
    name: string;
};
type MutationError = (message: string, code?: string, status?: number) => Error;
export declare function readReviewThread(octokit: Octokit, threadId: string, project: Project, number: number, mutationError: MutationError): Promise<{
    isResolved: unknown;
}>;
export declare function replyToReviewThread<Rejection>(octokit: Octokit, threadId: string, body: string, graphqlRejection: (cause: unknown) => Rejection): Promise<{}>;
export declare function setReviewThreadResolved<Rejection>(octokit: Octokit, threadId: string, resolved: boolean, graphqlRejection: (cause: unknown) => Rejection): Promise<{}>;
export {};
