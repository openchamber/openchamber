import { z } from 'zod';
import type { LeadJournal } from './journal.js';
import type { createLeadOverview } from './overview.js';
import { type PublishedMessage, type SummaryFacts } from './summary.js';
import { reviewResult, type PageRequest } from './review-contract.js';
type Inputs = ReturnType<ReturnType<typeof createLeadOverview>['inputs']>;
export type ReviewActivity = {
    waitingForHuman: number;
    executing: number;
    observedBackgroundOwners?: number;
    localJobSnapshot?: string;
    remoteJobs?: string;
};
export declare function reviewRecords({ board, published, questions }: SummaryFacts, rules: string | null | undefined, read: (id: string) => Promise<PublishedMessage>): Promise<{
    board: {
        id: string;
        at: number;
        text: string;
        spend: import("../work-board/contracts.js").Spend;
    };
    teamRules: string | null;
    openQuestions: {
        id: string;
        at: number;
        title: string;
        question: string;
    }[];
    publishedReplies: {
        id: string;
        at: number;
        text: string;
    }[];
    partialSources: boolean;
}>;
export declare function reviewContext(journal: LeadJournal, owner: string, brief: string | null, { evidence, pools, stale, through }: Inputs, end?: number, activity?: ReviewActivity, records?: Awaited<ReturnType<typeof reviewRecords>>): {
    readonly ids: string[];
    accept: (input: z.infer<typeof reviewResult>) => {
        recommendations: {
            kind: "capacity" | "method" | "waiting";
            action: string;
            reason: string;
            check: string;
            evidenceIds: string[];
            objectiveQuote?: string | undefined;
            taskKey?: string | undefined;
            feasibilityQuote?: string | undefined;
        }[];
    };
    evidence: (report: z.infer<typeof reviewResult>) => {
        ids: string[];
        sources: ({
            id: string;
            kind: string;
        } | {
            id: string;
            kind: string;
            text: string;
        })[];
    };
    read: (query: PageRequest) => string;
    prompt: string;
};
export {};
