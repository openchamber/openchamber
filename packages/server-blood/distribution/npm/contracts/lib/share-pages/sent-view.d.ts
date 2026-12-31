import type { ShareGroup } from './store.js';
type ShareRecipient = ShareGroup['recipients'][number];
export declare const deadlineOf: (group: ShareGroup, recipient: ShareRecipient) => number;
export declare const sentAtOf: (group: ShareGroup, recipient: ShareRecipient) => number;
export declare const linkOf: (recipient: ShareRecipient) => {
    link: string | null;
    pin: string | null;
};
export declare const sentPageSummary: (group: ShareGroup) => {
    sessionId: string;
    callId: string;
    createdAt: number;
    archivedAt: number | null;
    title: string;
    kind: "message" | "page" | "plan" | "questionnaire";
    expectAnswer: boolean;
    expiresAt: number;
    documentReady: boolean;
    recipients: {
        delivery: "account" | "link";
        email: string | null;
        recipientId: string;
        label: string;
        status: "answered" | "cancelled" | "confirm" | "draft" | "expired" | "failed" | "locked" | "no-account" | "open" | "preparing";
        expiresAt: number;
        sentAt: number | null;
        openedAt: number | null;
        answeredAt: number | null;
        delivered: boolean | null;
    }[];
};
export declare const viewOf: (group: ShareGroup) => {
    sessionId: string;
    callId: string;
    createdAt: number;
    archivedAt: number | null;
    title: string;
    kind: "message" | "page" | "plan" | "questionnaire";
    expectAnswer: boolean;
    expiresAt: number;
    summary: string | null;
    documentState: "preparing" | "ready";
    message: string | null;
    plan: {
        id: string;
        title: string;
        detail: string | null;
    }[] | null;
    recipients: {
        delivery: "account" | "link";
        email: string | null;
        link: string | null;
        pin: string | null;
        recipientId: string;
        label: string;
        status: "answered" | "cancelled" | "confirm" | "draft" | "expired" | "failed" | "locked" | "no-account" | "open" | "preparing";
        expiresAt: number;
        sentAt: number | null;
        openedAt: number | null;
        answeredAt: number | null;
        delivered: boolean | null;
        dismissed: boolean | undefined;
        opens: number[];
        answer: {
            summary: string;
            data: unknown;
            submittedAt: number | null;
        } | null;
        answerSummary: string | null;
        error: string | null;
    }[];
};
export {};
