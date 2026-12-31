import { z } from 'zod';
import type { JsonObject } from '../shared/json-values.js';
export type ProvisionCall = (method: 'GET' | 'POST' | 'DELETE', path: string, body?: JsonObject) => Promise<{
    status: number;
    body: unknown;
}>;
declare const loginSchema: z.ZodObject<{
    provider: z.ZodString;
    account: z.ZodString;
    label: z.ZodString;
    instance: z.ZodNullable<z.ZodString>;
}, z.core.$strip>;
export type ProvisionLogin = z.infer<typeof loginSchema>;
export type ProvisionProgress = {
    step: 'consent';
} | {
    step: 'consented';
} | {
    step: 'sign-in';
    userCode: string;
    verificationUri: string;
    verificationUriComplete: string | null;
    expiresAt: number;
} | {
    step: 'signed-in';
    accountId: string;
    email: string;
} | {
    step: 'storage-not-set-up';
} | {
    step: 'enrolment';
    code: string;
    link: string;
    check: string | null;
    expiresAt: number;
    match: string | null;
} | {
    step: 'keys-ready';
} | {
    step: 'syncing';
    waiting: string[];
} | {
    step: 'synced';
    kinds: string[];
    held: number;
} | {
    step: 'done';
    accountId: string;
    email: string;
    logins: ProvisionLogin[];
    syncOff: boolean;
};
export type ProvisionErrorCode = 'accounts_unavailable' | 'enterprise_mode' | 'unreachable' | 'sign_in_ended' | 'other_account_syncs' | 'other_account' | 'enrolment_ended' | 'keys_broken' | 'sync_failed' | 'cancelled' | 'request_failed' | 'consent_declined' | 'consent_timeout' | 'consent_required' | 'needs_update';
export declare class ProvisionError extends Error {
    readonly code: ProvisionErrorCode;
    constructor(code: ProvisionErrorCode, message: string);
}
export interface ProvisionOptions {
    call: ProvisionCall;
    onProgress: (progress: ProvisionProgress) => void;
    consent?: {
        email: string | null;
    };
    invitationFor?: (accountId: string) => Promise<string | null>;
    acceptAccount?: (accountId: string) => boolean;
    confirmMatch?: (match: string) => Promise<void>;
    firstSync?: 'account' | 'local';
    signal?: AbortSignal;
    pollMs?: number;
    sleep?: (ms: number) => Promise<void>;
}
export declare function provisionWithAccount({ call, onProgress, consent, invitationFor, acceptAccount, confirmMatch, firstSync, signal, pollMs, sleep }: ProvisionOptions): Promise<{
    accountId: string;
    email: string;
    logins: {
        provider: string;
        account: string;
        label: string;
        instance: string | null;
    }[];
    syncOff: boolean;
}>;
export {};
