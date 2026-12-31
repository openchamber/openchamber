import { z } from 'zod';
import { type AccountCredential, type SignedHead } from '../../vendor/account-core/index.js';
import { OpenChamberControlError } from '../openchamber-control/error.js';
export declare const accountEnterpriseRefusal: () => OpenChamberControlError;
export declare const accountDeliveryRefusal: () => OpenChamberControlError;
export declare const RECIPIENT_DELIVERY_REFUSAL = "Pages can't go to this person's account; share a link with a PIN instead";
export declare const recipientDeliveryRefusal: () => OpenChamberControlError;
declare const statusSchema: z.ZodEnum<{
    answered: "answered";
    cancelled: "cancelled";
    expired: "expired";
    missing: "missing";
    open: "open";
}>;
declare const refusalSchema: z.ZodObject<{
    error: z.ZodOptional<z.ZodString>;
    code: z.ZodOptional<z.ZodString>;
    status: z.ZodOptional<z.ZodString>;
    state: z.ZodOptional<z.ZodUnknown>;
}, z.core.$strip>;
type Refusal = z.infer<typeof refusalSchema>;
export declare class AccountPagesError extends Error {
    status: number;
    code: string | null;
    refusal: Refusal;
    constructor(message: string, status: number, refusal: Refusal);
}
export type AccountShareStatus = z.infer<typeof statusSchema>;
export type SignedAnswer = {
    answer: Uint8Array;
    signature: Uint8Array;
    deviceId: string;
};
export type AccountShareState = {
    shareId: string;
    status: AccountShareStatus;
    opens: {
        deviceId: string;
        at: number;
    }[] | null;
    answeredAt: number | null;
    answer: SignedAnswer | null;
};
export type AccountShareUpload = {
    shareId: string;
    recipientAccountId: string;
    kind: string;
    wantsAnswer: boolean;
    expiresAt: number;
    document: Uint8Array;
    wraps: Record<string, string>;
    manifest: {
        context: Uint8Array;
        digest: Uint8Array;
        signature: Uint8Array;
        deviceId: string;
    };
};
export interface AccountPagesClientOptions {
    relayFor: (apiUrl: string) => string | null;
    isEnterpriseMode: () => boolean;
    fetchImpl?: typeof fetch;
}
export declare const createAccountPagesClient: ({ relayFor, isEnterpriseMode, fetchImpl }: AccountPagesClientOptions) => {
    relayOf: (credential: AccountCredential) => string;
    lookup: (credential: AccountCredential, email: string) => Promise<{
        accountId: string;
        name: string | null;
        incarnation: string;
        heads: SignedHead[];
    } | null>;
    heads: (credential: AccountCredential, accountId: string) => Promise<{
        heads: SignedHead[];
    }>;
    deliveryAvailable: (credential: AccountCredential) => Promise<boolean>;
    send: (credential: AccountCredential, upload: AccountShareUpload) => Promise<{
        shareId: string;
        expiresAt: number;
    }>;
    inbox: (credential: AccountCredential) => Promise<{
        shareId: string;
        fromAccountId: string;
        kind: string;
        wantsAnswer: boolean;
        expiresAt: number;
        createdAt: number;
        status: "answered" | "cancelled" | "expired" | "missing" | "open";
    }[]>;
    share: (credential: AccountCredential, shareId: string) => Promise<import("../../vendor/account-core/index.js").PageGone | import("../../vendor/account-core/index.js").PageShare>;
    answer: (credential: AccountCredential, shareId: string, signed: SignedAnswer) => Promise<{
        ok: true;
    } | {
        ok: false;
        status: "answered" | "cancelled" | "expired";
    }>;
    states: (credential: AccountCredential, ids: string[]) => Promise<AccountShareState[]>;
    close: (credential: AccountCredential, shareId: string) => Promise<AccountShareState>;
    closeIfUnanswered: (credential: AccountCredential, shareId: string) => Promise<{
        closed: AccountShareState;
        answered: null;
    } | {
        closed: null;
        answered: AccountShareState;
    }>;
};
export type AccountPagesClient = ReturnType<typeof createAccountPagesClient>;
export {};
