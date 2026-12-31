import { OpenChamberControlError } from '../openchamber-control/error.js';
import type { SyntheticMessage } from '../workflows/contracts.js';
import type { createSharePageStore, ShareGroup } from './store.js';
import type { createShareRelayClient } from './relay-client.js';
import { type AccountSender } from './account-send.js';
import { parseShareRequest, type ShareRequest } from './share-input.js';
import { type ShareDocumentInput } from './group-document.js';
export declare class SharingOffError extends OpenChamberControlError {
    readonly sent: boolean;
    constructor(sent: boolean);
}
type ShareRecipient = ShareGroup['recipients'][number];
export interface ContactChoiceInput {
    action?: unknown;
}
export interface MessageDraftInput {
    message?: unknown;
}
export interface SharePagesOptions {
    crypto: typeof import('node:crypto');
    store: ReturnType<typeof createSharePageStore>;
    relay: Pick<ReturnType<typeof createShareRelayClient>, 'create' | 'states' | 'close'>;
    postSynthetic: (sessionId: string, message: SyntheticMessage) => Promise<void>;
    onAnswerDelivered?: (answer: {
        sessionId: string;
        label: string;
        title: string;
        summary: string;
    }) => void;
    broadcast?: (event: {
        type: 'openchamber:share-page';
        properties: {
            sessionId: string;
            callId: string;
        };
    }) => void;
    isAvailable: () => boolean;
    isRelayBaseAllowed: (base: string) => boolean;
    resolveRelayBase: () => Promise<string>;
    accounts?: AccountSender | null;
    now?: () => number;
    sleep?: (duration: number) => Promise<void>;
    setIntervalImpl?: typeof setInterval;
    clearIntervalImpl?: typeof clearInterval;
    logger?: Pick<Console, 'warn'>;
}
export interface CreateShareGroupInput {
    sessionId: string | null | undefined;
    callId: string | null | undefined;
    title: string;
    share: ShareRequest;
}
export declare const createSharePagesRuntime: ({ crypto, store, relay, postSynthetic, onAnswerDelivered, broadcast, isAvailable, isRelayBaseAllowed, resolveRelayBase, accounts, now, sleep, setIntervalImpl, clearIntervalImpl, logger, }: SharePagesOptions) => {
    isAvailable: () => boolean;
    parseRequest: typeof parseShareRequest;
    createGroup: ({ sessionId, callId, title, share }: CreateShareGroupInput) => Promise<{
        expiresAt: number;
        recipients: ({
            label: string;
            status: "cancelled" | "confirm" | "draft" | "expired" | "failed" | "link-ready" | "preparing" | "sent";
        } | {
            label: string;
            status: 'no-account';
            email: string;
        })[];
    }>;
    getGroup: (sessionId: string | undefined, callId: string | undefined) => Promise<{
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
    }>;
    hasPendingAnswer: (sessionId: string) => Promise<boolean>;
    listWaiting: () => Promise<{
        pages: {
            sessionId: string;
            callId: string;
            title: string;
            documentReady: boolean;
            recipients: {
                delivery: "account" | "link";
                email: string | null;
                link: string | null;
                pin: string | null;
                recipientId: string;
                label: string;
                status: "answered" | "cancelled" | "confirm" | "draft" | "expired" | "failed" | "locked" | "no-account" | "open" | "preparing";
                sentAt: number;
                expiresAt: number;
                opens: number[];
                error: string | null;
            }[];
        }[];
    }>;
    listSent: () => Promise<{
        pages: {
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
        }[];
    }>;
    setArchived: (sessionId: string | undefined, callId: string | undefined, archived: boolean) => Promise<{
        archived: boolean;
    }>;
    uploadDocument: (sessionId: string | undefined, callId: string | undefined, input?: ShareDocumentInput) => Promise<{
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
    }>;
    cancelRecipient: (sessionId: string | undefined, callId: string | undefined, recipientId: string | undefined) => Promise<{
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
    }>;
    dismissRecipient: (sessionId: string | undefined, callId: string | undefined, recipientId: string | undefined) => Promise<{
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
    }>;
    resendRecipient: (sessionId: string | undefined, callId: string | undefined, recipientId: string | undefined) => Promise<{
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
    }>;
    chooseContact: (sessionId: string | undefined, callId: string | undefined, recipientId: string | undefined, { action }?: ContactChoiceInput) => Promise<{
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
    }>;
    sendMessage: (sessionId: string | undefined, callId: string | undefined, { message }?: MessageDraftInput) => Promise<{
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
    }>;
    preview: (sessionId: string | undefined, callId: string | undefined) => Promise<{
        html: string;
    }>;
    poll: () => Promise<void>;
    handleShareState: (shareId: ShareRecipient['shareId']) => Promise<void>;
    start: () => Promise<void>;
};
export {};
