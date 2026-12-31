import type { LeadJournal } from './journal.js';
import type { PageRequest } from './review-contract.js';
export declare const REVIEW_PAGE_LIMIT = 6500;
export declare function reviewWindow(journal: LeadJournal, owner: string, through: number, end: number): {
    snapshot: {
        since: number | null;
        until: number;
        counts: {
            [x: string]: import("node:sqlite").SQLOutputValue;
        }[];
        sessions: {
            [x: string]: import("node:sqlite").SQLOutputValue;
        } | null;
        queue: {
            [x: string]: import("node:sqlite").SQLOutputValue;
        } | null;
        waits: {
            episodes: import("node:sqlite").SQLOutputValue;
            maxReportsInOneEpisode: import("node:sqlite").SQLOutputValue;
            longestSpanBetweenWaitingReportsMs: import("node:sqlite").SQLOutputValue;
            longestClosedStatusMs: import("node:sqlite").SQLOutputValue;
            oldestUnresolvedStatusAgeMs: import("node:sqlite").SQLOutputValue;
        };
        interpretation: string;
    };
    read: ({ read, order, offset }: PageRequest) => {
        rows: {
            id: import("node:sqlite").SQLOutputValue;
            at: import("node:sqlite").SQLOutputValue;
            excerpt: string;
        }[];
        next: number | null;
        reports: never[];
    } | {
        rows?: undefined;
        reports: {
            id: string;
            source: string;
            state: string;
            at: number;
            sessionId: string | undefined;
            machineId: string | undefined;
            text: string;
            squadId: string | undefined;
        }[];
        next: number | null;
    };
    starts: {
        id: string;
        source: string;
        state: string;
        at: number;
        sessionId: string | undefined;
        machineId: string | undefined;
        squadId: string | undefined;
        text: string;
        first: import("node:sqlite").SQLOutputValue;
        last: import("node:sqlite").SQLOutputValue;
        closed: import("node:sqlite").SQLOutputValue;
        repeats: import("node:sqlite").SQLOutputValue;
    }[];
};
