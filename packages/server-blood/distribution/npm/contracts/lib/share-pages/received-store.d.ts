import { z } from 'zod';
import type { JsonValue, ShareStoreOptions } from './contracts.js';
export declare const readReceivedDocument: (value: JsonValue) => {
    title: string | null;
    html: string;
    source: null;
} | {
    title: string | null;
    html: string;
    source: {
        format: "html" | "message" | "plan" | "ui";
        text: string;
        summary: string | null;
        steps?: {
            id: string;
            title: string;
            detail: string | null;
        }[] | undefined;
    };
};
declare const receivedSchema: z.ZodObject<{
    version: z.ZodLiteral<1>;
    id: z.ZodString;
    base: z.ZodString;
    shareId: z.ZodString;
    host: z.ZodString;
    linkKey: z.ZodString;
    secrets: z.ZodNullable<z.ZodObject<{
        auth: z.ZodString;
        enc: z.ZodString;
    }, z.core.$strip>>;
    createdAt: z.ZodNumber;
    archivedAt: z.ZodOptional<z.ZodNullable<z.ZodNumber>>;
    updatedAt: z.ZodNumber;
    status: z.ZodEnum<{
        answered: "answered";
        cancelled: "cancelled";
        expired: "expired";
        locked: "locked";
        missing: "missing";
        open: "open";
    }>;
    kind: z.ZodNullable<z.ZodString>;
    wantsAnswer: z.ZodBoolean;
    expiresAt: z.ZodNullable<z.ZodNumber>;
    attemptsLeft: z.ZodNullable<z.ZodNumber>;
    title: z.ZodNullable<z.ZodString>;
    source: z.ZodNullable<z.ZodObject<{
        format: z.ZodEnum<{
            html: "html";
            message: "message";
            plan: "plan";
            ui: "ui";
        }>;
        text: z.ZodString;
        summary: z.ZodNullable<z.ZodString>;
        steps: z.ZodOptional<z.ZodArray<z.ZodObject<{
            id: z.ZodString;
            title: z.ZodString;
            detail: z.ZodNullable<z.ZodString>;
        }, z.core.$strip>>>;
    }, z.core.$strip>>;
    answer: z.ZodNullable<z.ZodObject<{
        summary: z.ZodString;
        data: z.ZodUnknown;
        submittedAt: z.ZodNumber;
    }, z.core.$strip>>;
    via: z.ZodOptional<z.ZodEnum<{
        account: "account";
        link: "link";
    }>>;
    account: z.ZodOptional<z.ZodNullable<z.ZodObject<{
        ownAccountId: z.ZodString;
        deviceId: z.ZodString;
        fromAccountId: z.ZodString;
        senderLabel: z.ZodString;
        contact: z.ZodEnum<{
            confirmed: "confirmed";
            "keys-changed": "keys-changed";
            unconfirmed: "unconfirmed";
        }>;
        pageKey: z.ZodString;
        context: z.ZodString;
        manifest: z.ZodString;
    }, z.core.$strip>>>;
}, z.core.$strip>;
export type ReceivedPage = z.infer<typeof receivedSchema>;
export declare const receivedAccountPageId: (crypto: typeof import('node:crypto'), receiver: {
    accountId: string;
    deviceId: string;
}, base: string, shareId: string) => string;
export declare const receivedPageId: (crypto: typeof import('node:crypto'), base: string, shareId: string) => string;
export declare const createReceivedPageStore: ({ fsPromises, path, dataDir, now }: ShareStoreOptions) => {
    load: () => Promise<void>;
    save: (record: ReceivedPage, archive?: {
        archivedAt: number | null;
    }) => Promise<void>;
    saveDocument: (id: string, html: string) => Promise<void>;
    readDocument: (id: string) => Promise<string | null>;
    get: (id: string) => Promise<{
        version: 1;
        id: string;
        base: string;
        shareId: string;
        host: string;
        linkKey: string;
        secrets: {
            auth: string;
            enc: string;
        } | null;
        createdAt: number;
        archivedAt?: number | null | undefined;
        updatedAt: number;
        status: "answered" | "cancelled" | "expired" | "locked" | "missing" | "open";
        kind: string | null;
        wantsAnswer: boolean;
        expiresAt: number | null;
        attemptsLeft: number | null;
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
        via?: "account" | "link" | undefined;
        account?: {
            ownAccountId: string;
            deviceId: string;
            fromAccountId: string;
            senderLabel: string;
            contact: "confirmed" | "keys-changed" | "unconfirmed";
            pageKey: string;
            context: string;
            manifest: string;
        } | null | undefined;
    } | null>;
    list: () => Promise<{
        version: 1;
        id: string;
        base: string;
        shareId: string;
        host: string;
        linkKey: string;
        secrets: {
            auth: string;
            enc: string;
        } | null;
        createdAt: number;
        archivedAt?: number | null | undefined;
        updatedAt: number;
        status: "answered" | "cancelled" | "expired" | "locked" | "missing" | "open";
        kind: string | null;
        wantsAnswer: boolean;
        expiresAt: number | null;
        attemptsLeft: number | null;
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
        via?: "account" | "link" | undefined;
        account?: {
            ownAccountId: string;
            deviceId: string;
            fromAccountId: string;
            senderLabel: string;
            contact: "confirmed" | "keys-changed" | "unconfirmed";
            pageKey: string;
            context: string;
            manifest: string;
        } | null | undefined;
    }[]>;
    remove: (id: string) => Promise<void>;
};
export {};
