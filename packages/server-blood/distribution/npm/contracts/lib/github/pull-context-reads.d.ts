import { mapComment } from './mappers.js';
import { readReviewContext } from './review-summaries.js';
import type { Octokit } from '@octokit/rest';
type Identity = Parameters<typeof mapComment>[1];
export declare const readPullContextParts: <Checks, Diff>({ octokit, route, number, identity, requestedReviewers, readChecks, readDiff }: {
    octokit: Octokit;
    route: {
        owner: string;
        repo: string;
    };
    number: number;
    identity: Identity;
    requestedReviewers: Parameters<typeof readReviewContext>[3];
    readChecks: () => Promise<Checks>;
    readDiff: () => Promise<Diff>;
}) => Promise<{
    issueComments: any;
    reviewComments: any;
    files: any;
    checks: Awaited<Checks>;
    diff: Awaited<Diff>;
    reviewFields: import("./context-reviewers.js").ContextReviewFields;
}>;
export {};
