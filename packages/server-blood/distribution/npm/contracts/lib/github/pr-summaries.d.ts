import { z } from 'zod';
import type { Octokit } from '@octokit/rest';
export type SummaryRef = z.infer<typeof summaryRefsSchema>[number];
type CheckContext = z.infer<typeof checkContextSchema>;
type PrNode = z.infer<typeof prNodeSchema>;
export type PullSummaryRef = SummaryRef & {
    queueRemoval?: boolean;
};
type QueueRemoval = {
    id: string;
    createdAt: string;
    reason?: string | null;
};
export interface PullSummary {
    owner: string;
    repo: string;
    number: number;
    state: string;
    draft: boolean;
    title: string;
    headSha: string;
    head?: string;
    headRepository?: string;
    base: string;
    mergeable: boolean | null;
    mergeableState: string | null;
    isInMergeQueue: boolean;
    mergeQueueEntry: PrNode['mergeQueueEntry'];
    autoMergeRequest: PrNode['autoMergeRequest'];
    latestQueueRemoval?: QueueRemoval | null;
    checks: ReturnType<typeof summarizeCheckContexts> | null;
    activity?: number;
    failedChecks?: string[];
    recentActivity?: ReturnType<typeof recentActivityOf>;
}
export declare const MAX_SUMMARY_REFS = 100;
declare const summaryRefsSchema: z.ZodArray<z.ZodObject<{
    owner: z.ZodString;
    repo: z.ZodString;
    number: z.ZodNumber;
    host: z.ZodOptional<z.ZodString>;
}, z.core.$strip>>;
export declare function parseSummaryRefs(value: z.input<typeof summaryRefsSchema>): {
    owner: string;
    repo: string;
    number: number;
    host?: string | undefined;
}[] | null;
export declare const checkContextSchema: z.ZodDiscriminatedUnion<[z.ZodObject<{
    __typename: z.ZodLiteral<"CheckRun">;
    databaseId: z.ZodNullable<z.ZodNumber>;
    name: z.ZodString;
    status: z.ZodString;
    conclusion: z.ZodNullable<z.ZodString>;
    startedAt: z.ZodNullable<z.ZodString>;
    checkSuite: z.ZodNullable<z.ZodObject<{
        app: z.ZodNullable<z.ZodObject<{
            databaseId: z.ZodNullable<z.ZodNumber>;
        }, z.core.$strip>>;
    }, z.core.$strip>>;
}, z.core.$strip>, z.ZodObject<{
    __typename: z.ZodLiteral<"StatusContext">;
    context: z.ZodString;
    state: z.ZodString;
}, z.core.$strip>], "__typename">;
declare const prNodeSchema: z.ZodObject<{
    number: z.ZodNumber;
    title: z.ZodString;
    state: z.ZodEnum<{
        CLOSED: "CLOSED";
        MERGED: "MERGED";
        OPEN: "OPEN";
    }>;
    isDraft: z.ZodBoolean;
    mergeable: z.ZodNullable<z.ZodString>;
    mergeStateStatus: z.ZodNullable<z.ZodString>;
    isInMergeQueue: z.ZodOptional<z.ZodBoolean>;
    mergeQueueEntry: z.ZodOptional<z.ZodNullable<z.ZodObject<{
        state: z.ZodString;
        position: z.ZodNumber;
    }, z.core.$strip>>>;
    autoMergeRequest: z.ZodOptional<z.ZodNullable<z.ZodObject<{
        enabledAt: z.ZodString;
        mergeMethod: z.ZodString;
    }, z.core.$strip>>>;
    headRefOid: z.ZodString;
    headRefName: z.ZodOptional<z.ZodString>;
    headRepository: z.ZodOptional<z.ZodNullable<z.ZodObject<{
        nameWithOwner: z.ZodString;
    }, z.core.$strip>>>;
    baseRefName: z.ZodString;
    comments: z.ZodOptional<z.ZodNullable<z.ZodObject<{
        totalCount: z.ZodNumber;
    }, z.core.$strip>>>;
    reviews: z.ZodOptional<z.ZodNullable<z.ZodObject<{
        totalCount: z.ZodNumber;
    }, z.core.$strip>>>;
    recentComments: z.ZodOptional<z.ZodNullable<z.ZodObject<{
        nodes: z.ZodArray<z.ZodNullable<z.ZodObject<{
            [x: string]: z.ZodNullable<z.ZodObject<{
                __typename: z.ZodString;
                login: z.ZodString;
            }, z.core.$strip>> | z.ZodNullable<z.ZodString>;
            author: z.ZodNullable<z.ZodObject<{
                __typename: z.ZodString;
                login: z.ZodString;
            }, z.core.$strip>>;
        }, z.core.$strip>>>;
    }, z.core.$strip>>>;
    recentReviews: z.ZodOptional<z.ZodNullable<z.ZodObject<{
        nodes: z.ZodArray<z.ZodNullable<z.ZodObject<{
            [x: string]: z.ZodNullable<z.ZodObject<{
                __typename: z.ZodString;
                login: z.ZodString;
            }, z.core.$strip>> | z.ZodNullable<z.ZodString>;
            author: z.ZodNullable<z.ZodObject<{
                __typename: z.ZodString;
                login: z.ZodString;
            }, z.core.$strip>>;
        }, z.core.$strip>>>;
    }, z.core.$strip>>>;
    commits: z.ZodObject<{
        nodes: z.ZodArray<z.ZodObject<{
            commit: z.ZodObject<{
                statusCheckRollup: z.ZodNullable<z.ZodObject<{
                    contexts: z.ZodObject<{
                        nodes: z.ZodArray<z.ZodDiscriminatedUnion<[z.ZodObject<{
                            __typename: z.ZodLiteral<"CheckRun">;
                            databaseId: z.ZodNullable<z.ZodNumber>;
                            name: z.ZodString;
                            status: z.ZodString;
                            conclusion: z.ZodNullable<z.ZodString>;
                            startedAt: z.ZodNullable<z.ZodString>;
                            checkSuite: z.ZodNullable<z.ZodObject<{
                                app: z.ZodNullable<z.ZodObject<{
                                    databaseId: z.ZodNullable<z.ZodNumber>;
                                }, z.core.$strip>>;
                            }, z.core.$strip>>;
                        }, z.core.$strip>, z.ZodObject<{
                            __typename: z.ZodLiteral<"StatusContext">;
                            context: z.ZodString;
                            state: z.ZodString;
                        }, z.core.$strip>], "__typename">>;
                    }, z.core.$strip>;
                }, z.core.$strip>>;
            }, z.core.$strip>;
        }, z.core.$strip>>;
    }, z.core.$strip>;
}, z.core.$strip>;
export declare function summarizeCheckContexts(contexts: CheckContext[]): import("./checks-summary.js").ChecksSummary;
export declare function unpassedCheckNames(contexts: CheckContext[]): string[];
declare function recentActivityOf(node: PrNode): {
    author: string;
    at: string;
}[];
export declare const toDiscussionState: (node: {
    closed: boolean;
    stateReason: string | null;
}) => string;
export declare const isGraphqlRateLimitError: (error: unknown) => error is {
    errors: unknown[];
};
export declare function fetchPrSummaries({ octokit, refs, issueRefs, discussionRefs, details }: {
    octokit: Octokit;
    refs: PullSummaryRef[];
    issueRefs?: SummaryRef[];
    discussionRefs?: SummaryRef[];
    details?: boolean;
}): Promise<{
    summaries: PullSummary[];
    issueSummaries: {
        owner: string;
        repo: string;
        number: number;
        title: string;
        state: string;
    }[];
    discussionSummaries: {
        owner: string;
        repo: string;
        number: number;
        title: string;
        state: string;
        answered: boolean | null;
    }[];
}>;
export {};
