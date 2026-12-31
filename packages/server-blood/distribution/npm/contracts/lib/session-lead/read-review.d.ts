import type { LeadJournal } from './journal.js';
export declare function readReview(journal: LeadJournal, owner: string): {
    at: number;
    model: string;
    variant: string | null;
    recommendations: {
        action: string;
        reason: string;
        check: string;
        sources: ({
            kind: "board" | "question" | "reply" | "squad";
            text: string | undefined;
            title?: undefined;
            sessionId?: undefined;
            nodeId?: undefined;
        } | {
            kind: string;
            text: string;
            title: string | undefined;
            sessionId: string | undefined;
            nodeId: string | undefined;
        } | {
            title?: undefined;
            sessionId?: undefined;
            nodeId?: undefined;
            kind: string;
            text: string;
        } | {
            title?: undefined;
            sessionId?: undefined;
            nodeId?: undefined;
            text?: undefined;
            kind: string;
        })[];
    }[];
} | null;
