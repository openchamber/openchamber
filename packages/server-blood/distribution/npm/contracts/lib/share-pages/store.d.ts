import { z } from 'zod';
import type { ShareStoreOptions } from './contracts.js';
export declare const planStepSchema: z.ZodObject<{
    id: z.ZodString;
    title: z.ZodString;
    detail: z.ZodNullable<z.ZodString>;
}, z.core.$strip>;
export declare const documentSourceSchema: z.ZodObject<{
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
}, z.core.$strip>;
declare const groupSchema: z.ZodObject<{
    version: z.ZodLiteral<1>;
    id: z.ZodString;
    sessionId: z.ZodString;
    callId: z.ZodString;
    title: z.ZodString;
    kind: z.ZodEnum<{
        message: "message";
        page: "page";
        plan: "plan";
        questionnaire: "questionnaire";
    }>;
    expectAnswer: z.ZodBoolean;
    summary: z.ZodNullable<z.ZodString>;
    createdAt: z.ZodNumber;
    archivedAt: z.ZodOptional<z.ZodNullable<z.ZodNumber>>;
    expiresAt: z.ZodNumber;
    relayBase: z.ZodString;
    documentState: z.ZodEnum<{
        preparing: "preparing";
        ready: "ready";
    }>;
    documentSource: z.ZodOptional<z.ZodNullable<z.ZodObject<{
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
    }, z.core.$strip>>>;
    message: z.ZodOptional<z.ZodNullable<z.ZodString>>;
    plan: z.ZodOptional<z.ZodNullable<z.ZodArray<z.ZodObject<{
        id: z.ZodString;
        title: z.ZodString;
        detail: z.ZodNullable<z.ZodString>;
    }, z.core.$strip>>>>;
    recipients: z.ZodArray<z.ZodPipe<z.ZodObject<{
        recipientId: z.ZodString;
        label: z.ZodString;
        pin: z.ZodString;
        linkKey: z.ZodString;
        shareId: z.ZodNullable<z.ZodString>;
        url: z.ZodNullable<z.ZodString>;
        status: z.ZodEnum<{
            answered: "answered";
            cancelled: "cancelled";
            confirm: "confirm";
            draft: "draft";
            expired: "expired";
            failed: "failed";
            locked: "locked";
            "no-account": "no-account";
            open: "open";
            preparing: "preparing";
        }>;
        opens: z.ZodArray<z.ZodNumber>;
        answeredAt: z.ZodNullable<z.ZodNumber>;
        answer: z.ZodNullable<z.ZodObject<{
            summary: z.ZodString;
            data: z.ZodUnknown;
            submittedAt: z.ZodNullable<z.ZodNumber>;
            via: z.ZodOptional<z.ZodEnum<{
                account: "account";
                link: "link";
            }>>;
        }, z.core.$strip>>;
        delivery: z.ZodNullable<z.ZodObject<{
            messageId: z.ZodString;
            delivered: z.ZodBoolean;
        }, z.core.$strip>>;
        relayClosed: z.ZodBoolean;
        error: z.ZodNullable<z.ZodString>;
        sentAt: z.ZodOptional<z.ZodNumber>;
        expiresAt: z.ZodOptional<z.ZodNumber>;
        dismissed: z.ZodOptional<z.ZodBoolean>;
        reached: z.ZodOptional<z.ZodBoolean>;
        via: z.ZodOptional<z.ZodEnum<{
            account: "account";
            link: "link";
        }>>;
        email: z.ZodOptional<z.ZodNullable<z.ZodString>>;
        account: z.ZodOptional<z.ZodNullable<z.ZodObject<{
            ownAccountId: z.ZodNullable<z.ZodString>;
            contactAccountId: z.ZodNullable<z.ZodString>;
            shareId: z.ZodNullable<z.ZodString>;
            pageKey: z.ZodNullable<z.ZodString>;
            context: z.ZodNullable<z.ZodString>;
            manifest: z.ZodNullable<z.ZodString>;
            wrappedDeviceIds: z.ZodArray<z.ZodString>;
            wraps: z.ZodRecord<z.ZodString, z.ZodString>;
            signature: z.ZodNullable<z.ZodString>;
            posted: z.ZodBoolean;
            attempted: z.ZodBoolean;
            sealedOnDisk: z.ZodBoolean;
            confirm: z.ZodOptional<z.ZodNullable<z.ZodObject<{
                reason: z.ZodEnum<{
                    "first-contact": "first-contact";
                    "keys-changed": "keys-changed";
                }>;
            }, z.core.$strip>>>;
        }, z.core.$strip>>>;
        withdrawing: z.ZodOptional<z.ZodArray<z.ZodObject<{
            shareId: z.ZodString;
            ownAccountId: z.ZodString;
            contactAccountId: z.ZodString;
            pageKey: z.ZodString;
            context: z.ZodString;
            manifest: z.ZodString;
            wrappedDeviceIds: z.ZodArray<z.ZodString>;
            deadline: z.ZodNumber;
        }, z.core.$strip>>>;
    }, z.core.$strip>, z.ZodTransform<{
        recipientId: string;
        label: string;
        pin: string;
        linkKey: string;
        shareId: string | null;
        url: string | null;
        status: "answered" | "cancelled" | "confirm" | "draft" | "expired" | "failed" | "locked" | "no-account" | "open" | "preparing";
        opens: number[];
        answeredAt: number | null;
        answer: {
            summary: string;
            data: unknown;
            submittedAt: number | null;
            via?: "account" | "link" | undefined;
        } | null;
        delivery: {
            messageId: string;
            delivered: boolean;
        } | null;
        relayClosed: boolean;
        error: string | null;
        sentAt?: number | undefined;
        expiresAt?: number | undefined;
        dismissed?: boolean | undefined;
        reached?: boolean | undefined;
        via?: "account" | "link" | undefined;
        email?: string | null | undefined;
        account?: {
            ownAccountId: string | null;
            contactAccountId: string | null;
            shareId: string | null;
            pageKey: string | null;
            context: string | null;
            manifest: string | null;
            wrappedDeviceIds: string[];
            wraps: Record<string, string>;
            signature: string | null;
            posted: boolean;
            attempted: boolean;
            sealedOnDisk: boolean;
            confirm?: {
                reason: "first-contact" | "keys-changed";
            } | null | undefined;
        } | null | undefined;
        withdrawing?: {
            shareId: string;
            ownAccountId: string;
            contactAccountId: string;
            pageKey: string;
            context: string;
            manifest: string;
            wrappedDeviceIds: string[];
            deadline: number;
        }[] | undefined;
    }, {
        recipientId: string;
        label: string;
        pin: string;
        linkKey: string;
        shareId: string | null;
        url: string | null;
        status: "answered" | "cancelled" | "confirm" | "draft" | "expired" | "failed" | "locked" | "no-account" | "open" | "preparing";
        opens: number[];
        answeredAt: number | null;
        answer: {
            summary: string;
            data: unknown;
            submittedAt: number | null;
            via?: "account" | "link" | undefined;
        } | null;
        delivery: {
            messageId: string;
            delivered: boolean;
        } | null;
        relayClosed: boolean;
        error: string | null;
        sentAt?: number | undefined;
        expiresAt?: number | undefined;
        dismissed?: boolean | undefined;
        reached?: boolean | undefined;
        via?: "account" | "link" | undefined;
        email?: string | null | undefined;
        account?: {
            ownAccountId: string | null;
            contactAccountId: string | null;
            shareId: string | null;
            pageKey: string | null;
            context: string | null;
            manifest: string | null;
            wrappedDeviceIds: string[];
            wraps: Record<string, string>;
            signature: string | null;
            posted: boolean;
            attempted: boolean;
            sealedOnDisk: boolean;
            confirm?: {
                reason: "first-contact" | "keys-changed";
            } | null | undefined;
        } | null | undefined;
        withdrawing?: {
            shareId: string;
            ownAccountId: string;
            contactAccountId: string;
            pageKey: string;
            context: string;
            manifest: string;
            wrappedDeviceIds: string[];
            deadline: number;
        }[] | undefined;
    }>>>;
}, z.core.$strip>;
export type ShareGroup = z.infer<typeof groupSchema>;
export declare const shareGroupId: (crypto: typeof import('node:crypto'), sessionId: string, callId: string) => string;
export declare const createSharePageStore: ({ fsPromises, path, dataDir, now }: ShareStoreOptions) => {
    load: () => Promise<void>;
    save: (group: ShareGroup, archive?: {
        archivedAt: number | null;
    }) => Promise<void>;
    saveDocument: (id: string, html: string) => Promise<void>;
    readDocument: (id: string) => Promise<string | null>;
    saveSealed: (id: string, recipientId: string, blob: Uint8Array) => Promise<void>;
    readSealed: (id: string, recipientId: string) => Promise<Uint8Array<ArrayBuffer> | null>;
    removeSealed: (id: string, recipientId: string) => Promise<void>;
    get: (id: string) => Promise<{
        version: 1;
        id: string;
        sessionId: string;
        callId: string;
        title: string;
        kind: "message" | "page" | "plan" | "questionnaire";
        expectAnswer: boolean;
        summary: string | null;
        createdAt: number;
        archivedAt?: number | null | undefined;
        expiresAt: number;
        relayBase: string;
        documentState: "preparing" | "ready";
        documentSource?: {
            format: "html" | "message" | "plan" | "ui";
            text: string;
            summary: string | null;
            steps?: {
                id: string;
                title: string;
                detail: string | null;
            }[] | undefined;
        } | null | undefined;
        message?: string | null | undefined;
        plan?: {
            id: string;
            title: string;
            detail: string | null;
        }[] | null | undefined;
        recipients: {
            recipientId: string;
            label: string;
            pin: string;
            linkKey: string;
            shareId: string | null;
            url: string | null;
            status: "answered" | "cancelled" | "confirm" | "draft" | "expired" | "failed" | "locked" | "no-account" | "open" | "preparing";
            opens: number[];
            answeredAt: number | null;
            answer: {
                summary: string;
                data: unknown;
                submittedAt: number | null;
                via?: "account" | "link" | undefined;
            } | null;
            delivery: {
                messageId: string;
                delivered: boolean;
            } | null;
            relayClosed: boolean;
            error: string | null;
            sentAt?: number | undefined;
            expiresAt?: number | undefined;
            dismissed?: boolean | undefined;
            reached?: boolean | undefined;
            via?: "account" | "link" | undefined;
            email?: string | null | undefined;
            account?: {
                ownAccountId: string | null;
                contactAccountId: string | null;
                shareId: string | null;
                pageKey: string | null;
                context: string | null;
                manifest: string | null;
                wrappedDeviceIds: string[];
                wraps: Record<string, string>;
                signature: string | null;
                posted: boolean;
                attempted: boolean;
                sealedOnDisk: boolean;
                confirm?: {
                    reason: "first-contact" | "keys-changed";
                } | null | undefined;
            } | null | undefined;
            withdrawing?: {
                shareId: string;
                ownAccountId: string;
                contactAccountId: string;
                pageKey: string;
                context: string;
                manifest: string;
                wrappedDeviceIds: string[];
                deadline: number;
            }[] | undefined;
        }[];
    } | null>;
    list: () => Promise<{
        version: 1;
        id: string;
        sessionId: string;
        callId: string;
        title: string;
        kind: "message" | "page" | "plan" | "questionnaire";
        expectAnswer: boolean;
        summary: string | null;
        createdAt: number;
        archivedAt?: number | null | undefined;
        expiresAt: number;
        relayBase: string;
        documentState: "preparing" | "ready";
        documentSource?: {
            format: "html" | "message" | "plan" | "ui";
            text: string;
            summary: string | null;
            steps?: {
                id: string;
                title: string;
                detail: string | null;
            }[] | undefined;
        } | null | undefined;
        message?: string | null | undefined;
        plan?: {
            id: string;
            title: string;
            detail: string | null;
        }[] | null | undefined;
        recipients: {
            recipientId: string;
            label: string;
            pin: string;
            linkKey: string;
            shareId: string | null;
            url: string | null;
            status: "answered" | "cancelled" | "confirm" | "draft" | "expired" | "failed" | "locked" | "no-account" | "open" | "preparing";
            opens: number[];
            answeredAt: number | null;
            answer: {
                summary: string;
                data: unknown;
                submittedAt: number | null;
                via?: "account" | "link" | undefined;
            } | null;
            delivery: {
                messageId: string;
                delivered: boolean;
            } | null;
            relayClosed: boolean;
            error: string | null;
            sentAt?: number | undefined;
            expiresAt?: number | undefined;
            dismissed?: boolean | undefined;
            reached?: boolean | undefined;
            via?: "account" | "link" | undefined;
            email?: string | null | undefined;
            account?: {
                ownAccountId: string | null;
                contactAccountId: string | null;
                shareId: string | null;
                pageKey: string | null;
                context: string | null;
                manifest: string | null;
                wrappedDeviceIds: string[];
                wraps: Record<string, string>;
                signature: string | null;
                posted: boolean;
                attempted: boolean;
                sealedOnDisk: boolean;
                confirm?: {
                    reason: "first-contact" | "keys-changed";
                } | null | undefined;
            } | null | undefined;
            withdrawing?: {
                shareId: string;
                ownAccountId: string;
                contactAccountId: string;
                pageKey: string;
                context: string;
                manifest: string;
                wrappedDeviceIds: string[];
                deadline: number;
            }[] | undefined;
        }[];
    }[]>;
};
export {};
