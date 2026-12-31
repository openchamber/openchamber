import type { createReviewSessions } from './review-session.js';
import type { LeadJournal } from './journal.js';
import type { createLeadOverview } from './overview.js';
import { type reviewRecords, type ReviewActivity } from './review.js';
interface Options {
    checkpointMembers?: (owner: string) => void;
    journal: LeadJournal;
    inputs: ReturnType<typeof createLeadOverview>['inputs'];
    brief: (owner: string) => Promise<string | null>;
    selection: (owner: string, signal: AbortSignal) => Promise<{
        directory: string;
        model: string;
        variant?: string | undefined;
        records: Awaited<ReturnType<typeof reviewRecords>>;
    } | null>;
    changed?: (owner: string) => void;
    notify: (owner: string, id: string, advice: string, reviewId: string, signal: AbortSignal) => Promise<void>;
    eligible: (owner: string) => boolean;
    now?: () => number;
    consult: ReturnType<typeof createReviewSessions>['run'];
    activity: (owner: string) => ReviewActivity;
}
export declare function createStrategy({ journal, inputs, brief, selection, notify, eligible, checkpointMembers, now, consult, activity, changed }: Options): {
    clock: (owner: string) => {
        active: boolean;
        activeMs: number;
    };
    state: (owner: string) => {
        enabled: boolean;
        activeMs: number;
        nextReviewInMs: number;
        running: boolean;
        lastReviewAt: number | null;
        error: "failed" | "trust" | "unavailable" | null;
        reason: "brief" | "delivery" | "no-response" | undefined;
    };
    start: (owner: string) => void;
    checkpoint: (owner: string) => void;
    pause: (owner: string) => void;
    stop: () => void;
    toggle: (owner: string, enabled: boolean) => void;
    recover: () => void;
    check: (owner: string) => void;
};
export {};
