import type { Request } from '../shared/http-contracts.js';
import type { createReceivedPageStore } from './received-store.js';
import type { createShareViewerClient } from './relay-client.js';
import { type AccountInbox } from './account-inbox.js';
export interface ReceivedPagesOptions {
    crypto: typeof import('node:crypto');
    store: ReturnType<typeof createReceivedPageStore>;
    relay: ReturnType<typeof createShareViewerClient>;
    isAvailable: () => boolean;
    isEnterpriseMode: () => boolean;
    allowedBases: () => Promise<string[]>;
    broadcast?: (event: {
        type: 'openchamber:received-page';
        properties: {
            receivedId: string;
        };
    }) => void;
    inbox?: AccountInbox | null;
    now?: () => number;
    logger?: Pick<Console, 'warn'>;
}
export declare const createReceivedPagesRuntime: ({ crypto, store, relay, isAvailable, isEnterpriseMode, allowedBases, broadcast, inbox, now, logger, }: ReceivedPagesOptions) => {
    config: () => Promise<{
        available: boolean;
        bases: string[];
    }>;
    register: (url: Request['body']) => Promise<{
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
    open: (id: string | undefined, pin: Request['body']) => Promise<{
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
    answer: (id: string | undefined, input: Request['body']) => Promise<{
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
