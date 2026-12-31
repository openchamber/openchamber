export declare const PR_WATCH_SOURCE = "openchamber-pr-watch";
export declare const EVENT_TEXT: {
    merged: string;
    closed: string;
    'checks-failed': string;
    'checks-passed': string;
    conflict: string;
    behind: string;
    'queue-removed': string;
    activity: string;
    unreadable: string;
};
export type PrWatchEvent = keyof typeof EVENT_TEXT;
export declare const EVENTS: PrWatchEvent[];
export interface WakeSummary {
    events: PrWatchEvent[];
    failedChecks: string[];
    authors: string[];
    queueRemovalReason?: string | undefined;
}
export declare const buildWakeMessage: (watch: {
    url: string;
    wake: WakeSummary;
}, number: number) => {
    text: string;
    description: string;
    metadata: {
        source: string;
        url: string;
        events: ("activity" | "behind" | "checks-failed" | "checks-passed" | "closed" | "conflict" | "merged" | "queue-removed" | "unreadable")[];
        failedChecks: string[];
        authors: string[];
        queueRemovalReason: string | undefined;
    };
};
