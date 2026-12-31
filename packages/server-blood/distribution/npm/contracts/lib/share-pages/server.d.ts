import type { AccountStatus } from '../openchamber-account/runtime.js';
import type { RelayKeyStore } from '../relay/key-store.js';
import type { AccountPageKeys, ShareRelaySettings } from './contracts.js';
import { type ReceivedPagesOptions } from './received-runtime.js';
import { type SharePagesOptions } from './runtime.js';
export declare const startSharePages: ({ crypto, fsPromises, path, dataDir, relayKeyStore, readSettings, postSynthetic, onAnswerDelivered, broadcast }: {
    crypto: typeof import('node:crypto');
    fsPromises: typeof import('node:fs/promises');
    path: typeof import('node:path');
    dataDir: string;
    relayKeyStore: RelayKeyStore;
    readSettings: () => Promise<ShareRelaySettings | null>;
    postSynthetic: SharePagesOptions['postSynthetic'];
    onAnswerDelivered: NonNullable<SharePagesOptions['onAnswerDelivered']>;
    broadcast: (event: Parameters<NonNullable<SharePagesOptions['broadcast']>>[0] | Parameters<NonNullable<ReceivedPagesOptions['broadcast']>>[0]) => void;
}) => {
    sharePages: {
        isAvailable: () => boolean;
        parseRequest: typeof import("./share-input.js").parseShareRequest;
        createGroup: ({ sessionId, callId, title, share }: import("./runtime.js").CreateShareGroupInput) => Promise<{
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
        uploadDocument: (sessionId: string | undefined, callId: string | undefined, input?: import("./group-document.js").ShareDocumentInput) => Promise<{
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
        chooseContact: (sessionId: string | undefined, callId: string | undefined, recipientId: string | undefined, { action }?: import("./runtime.js").ContactChoiceInput) => Promise<{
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
        sendMessage: (sessionId: string | undefined, callId: string | undefined, { message }?: import("./runtime.js").MessageDraftInput) => Promise<{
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
        handleShareState: (shareId: string | null) => Promise<void>;
        start: () => Promise<void>;
        publications: ({ scope: target, input }: {
            scope: string;
            input: import("zod").infer<import("zod").ZodDiscriminatedUnion<[import("zod").ZodObject<{
                action: import("zod").ZodLiteral<"read">;
            }, import("zod/v4/core").$strip>, import("zod").ZodObject<{
                title: import("zod").ZodString;
                html: import("zod").ZodString;
                action: import("zod").ZodLiteral<"create">;
                access: import("zod").ZodEnum<{
                    pin: "pin";
                    public: "public";
                }>;
                hours: import("zod").ZodUnion<readonly [import("zod").ZodLiteral<1>, import("zod").ZodLiteral<24>, import("zod").ZodLiteral<168>]>;
            }, import("zod/v4/core").$strip>, import("zod").ZodObject<{
                title: import("zod").ZodString;
                html: import("zod").ZodString;
                action: import("zod").ZodLiteral<"update">;
                id: import("zod").ZodString;
            }, import("zod/v4/core").$strip>, import("zod").ZodObject<{
                action: import("zod").ZodLiteral<"revoke">;
                id: import("zod").ZodString;
            }, import("zod/v4/core").$strip>], "action">>;
        }) => Promise<{
            id: string;
            title: string;
            access: "pin" | "public";
            expiresAt: number;
            url: string;
            pin: string | null;
            locked: boolean;
        } | null>;
    };
    receivedPages: {
        config: () => Promise<{
            available: boolean;
            bases: string[];
        }>;
        register: (url: import("../shared/http-contracts.js").Request['body']) => Promise<{
            receivedId: string;
            archivedAt: number | null;
            host: string;
            status: "answered" | "cancelled" | "expired" | "locked" | "missing" | "open";
            kind: string | null;
            wantsAnswer: boolean;
            expiresAt: number | null;
            attemptsLeft: number | null;
            opened: boolean;
            title: string | null;
            source: {
                format: "html" | "message" | "plan" | "ui";
                text: string;
                summary: string | null;
                steps?: {
                    id: string;
                    title: string;
                    detail: string | null;
                }[] | undefined;
            } | null;
            answer: {
                summary: string;
                data: unknown;
                submittedAt: number;
            } | null;
            via: "account" | "link";
            shareId: string | null;
            sender: {
                label: string;
                contact: "confirmed" | "keys-changed" | "unconfirmed";
            } | null;
        }>;
        refreshStatus: (id: string | undefined) => Promise<{
            receivedId: string;
            archivedAt: number | null;
            host: string;
            status: "answered" | "cancelled" | "expired" | "locked" | "missing" | "open";
            kind: string | null;
            wantsAnswer: boolean;
            expiresAt: number | null;
            attemptsLeft: number | null;
            opened: boolean;
            title: string | null;
            source: {
                format: "html" | "message" | "plan" | "ui";
                text: string;
                summary: string | null;
                steps?: {
                    id: string;
                    title: string;
                    detail: string | null;
                }[] | undefined;
            } | null;
            answer: {
                summary: string;
                data: unknown;
                submittedAt: number;
            } | null;
            via: "account" | "link";
            shareId: string | null;
            sender: {
                label: string;
                contact: "confirmed" | "keys-changed" | "unconfirmed";
            } | null;
        }>;
        get: (id: string | undefined) => Promise<{
            receivedId: string;
            archivedAt: number | null;
            host: string;
            status: "answered" | "cancelled" | "expired" | "locked" | "missing" | "open";
            kind: string | null;
            wantsAnswer: boolean;
            expiresAt: number | null;
            attemptsLeft: number | null;
            opened: boolean;
            title: string | null;
            source: {
                format: "html" | "message" | "plan" | "ui";
                text: string;
                summary: string | null;
                steps?: {
                    id: string;
                    title: string;
                    detail: string | null;
                }[] | undefined;
            } | null;
            answer: {
                summary: string;
                data: unknown;
                submittedAt: number;
            } | null;
            via: "account" | "link";
            shareId: string | null;
            sender: {
                label: string;
                contact: "confirmed" | "keys-changed" | "unconfirmed";
            } | null;
        }>;
        list: () => Promise<{
            pages: {
                receivedId: string;
                archivedAt: number | null;
                host: string;
                status: "answered" | "cancelled" | "expired" | "locked" | "missing" | "open";
                kind: string | null;
                wantsAnswer: boolean;
                expiresAt: number | null;
                attemptsLeft: number | null;
                opened: boolean;
                title: string | null;
                via: "account" | "link";
                shareId: string | null;
                sender: {
                    label: string;
                    contact: "confirmed" | "keys-changed" | "unconfirmed";
                } | null;
                createdAt: number;
                answer: {
                    summary: string;
                    submittedAt: number;
                } | null;
            }[];
        }>;
        setArchived: (id: string | undefined, archived: boolean) => Promise<{
            archived: boolean;
        }>;
        document: (id: string | undefined) => Promise<{
            html: string;
        }>;
        open: (id: string | undefined, pin: import("../shared/http-contracts.js").Request['body']) => Promise<{
            receivedId: string;
            archivedAt: number | null;
            host: string;
            status: "answered" | "cancelled" | "expired" | "locked" | "missing" | "open";
            kind: string | null;
            wantsAnswer: boolean;
            expiresAt: number | null;
            attemptsLeft: number | null;
            opened: boolean;
            title: string | null;
            source: {
                format: "html" | "message" | "plan" | "ui";
                text: string;
                summary: string | null;
                steps?: {
                    id: string;
                    title: string;
                    detail: string | null;
                }[] | undefined;
            } | null;
            answer: {
                summary: string;
                data: unknown;
                submittedAt: number;
            } | null;
            via: "account" | "link";
            shareId: string | null;
            sender: {
                label: string;
                contact: "confirmed" | "keys-changed" | "unconfirmed";
            } | null;
        } | {
            receivedId: string;
            archivedAt: number | null;
            host: string;
            status: "answered" | "cancelled" | "expired" | "locked" | "missing" | "open";
            kind: string | null;
            wantsAnswer: boolean;
            expiresAt: number | null;
            attemptsLeft: number | null;
            opened: boolean;
            title: string | null;
            source: {
                format: "html" | "message" | "plan" | "ui";
                text: string;
                summary: string | null;
                steps?: {
                    id: string;
                    title: string;
                    detail: string | null;
                }[] | undefined;
            } | null;
            answer: {
                summary: string;
                data: unknown;
                submittedAt: number;
            } | null;
            via: "account" | "link";
            shareId: string | null;
            sender: {
                label: string;
                contact: "confirmed" | "keys-changed" | "unconfirmed";
            } | null;
            pinRejected: boolean;
        }>;
        answer: (id: string | undefined, input: import("../shared/http-contracts.js").Request['body']) => Promise<{
            receivedId: string;
            archivedAt: number | null;
            host: string;
            status: "answered" | "cancelled" | "expired" | "locked" | "missing" | "open";
            kind: string | null;
            wantsAnswer: boolean;
            expiresAt: number | null;
            attemptsLeft: number | null;
            opened: boolean;
            title: string | null;
            source: {
                format: "html" | "message" | "plan" | "ui";
                text: string;
                summary: string | null;
                steps?: {
                    id: string;
                    title: string;
                    detail: string | null;
                }[] | undefined;
            } | null;
            answer: {
                summary: string;
                data: unknown;
                submittedAt: number;
            } | null;
            via: "account" | "link";
            shareId: string | null;
            sender: {
                label: string;
                contact: "confirmed" | "keys-changed" | "unconfirmed";
            } | null;
        }>;
    };
    attachAccounts: ({ keys: source, account, onSignedOut }: {
        keys: AccountPageKeys;
        account: {
            status(): AccountStatus;
        };
        onSignedOut: (listener: (accountId: string) => void) => void;
    }) => void;
};
