import { z } from 'zod';
import type { JsonValue, ShareRelaySettings } from './contracts.js';
import type { createRelayKeyStore } from '../relay/key-store.js';
declare const shareStateSchema: z.ZodObject<{
    id: z.ZodString;
    status: z.ZodEnum<{
        answered: "answered";
        cancelled: "cancelled";
        expired: "expired";
        locked: "locked";
        missing: "missing";
        open: "open";
        unavailable: "unavailable";
    }>;
    opens: z.ZodOptional<z.ZodArray<z.ZodNumber>>;
    answer: z.ZodOptional<z.ZodNullable<z.ZodString>>;
    answeredAt: z.ZodOptional<z.ZodNullable<z.ZodNumber>>;
    closed: z.ZodOptional<z.ZodBoolean>;
}, z.core.$strip>;
export declare const isSharingAvailable: () => boolean;
export declare const resolveShareRelayBase: (settings: ShareRelaySettings | null | undefined) => string;
export declare const relayHttpBase: (relayUrl: string) => string;
export declare const isRelayBaseAllowed: (base: string) => boolean;
export interface ShareSigner {
    serverId: string;
    pk: string;
    bodyHash: (body: Uint8Array) => string;
    sign: (message: string) => string;
}
interface SignerOptions {
    crypto: typeof import('node:crypto');
    relayKeyStore: ReturnType<typeof createRelayKeyStore>;
}
export declare const createRelayShareSigner: ({ crypto, relayKeyStore }: SignerOptions) => () => Promise<ShareSigner>;
interface RelayClientOptions {
    getSigner: () => Promise<ShareSigner>;
    fetchImpl?: typeof fetch;
    now?: () => number;
}
interface ShareMetadata {
    kind: 'page' | 'questionnaire';
    wantsAnswer: boolean;
    expiresAt: number;
    authHash: string;
}
export type ShareState = z.infer<typeof shareStateSchema>;
export declare const createShareRelayClient: ({ getSigner, fetchImpl, now }: RelayClientOptions) => {
    create: (base: string, blob: Uint8Array, { kind, wantsAnswer, expiresAt, authHash }: ShareMetadata) => Promise<JsonValue>;
    states: (base: string, ids: string[]) => Promise<{
        id: string;
        status: "answered" | "cancelled" | "expired" | "locked" | "missing" | "open" | "unavailable";
        opens?: number[] | undefined;
        answer?: string | null | undefined;
        answeredAt?: number | null | undefined;
        closed?: boolean | undefined;
    }[]>;
    close: (base: string, id: string) => Promise<{
        id: string;
        status: "answered" | "cancelled" | "expired" | "locked" | "missing" | "open" | "unavailable";
        opens?: number[] | undefined;
        answer?: string | null | undefined;
        answeredAt?: number | null | undefined;
        closed?: boolean | undefined;
    } | null>;
    publish: (base: string, blob: Uint8Array, input: {
        access: 'public' | 'pin';
        expiresAt: number;
        authHash: string;
    }) => Promise<JsonValue>;
    update: (base: string, id: string, blob: Uint8Array) => Promise<JsonValue>;
};
declare const publicStateSchema: z.ZodObject<{
    status: z.ZodEnum<{
        answered: "answered";
        cancelled: "cancelled";
        expired: "expired";
        locked: "locked";
        missing: "missing";
        open: "open";
    }>;
    kind: z.ZodOptional<z.ZodString>;
    wantsAnswer: z.ZodOptional<z.ZodBoolean>;
    expiresAt: z.ZodOptional<z.ZodNumber>;
    answeredAt: z.ZodOptional<z.ZodNullable<z.ZodNumber>>;
    attemptsLeft: z.ZodOptional<z.ZodNumber>;
    error: z.ZodOptional<z.ZodString>;
}, z.core.$strip>;
export interface ViewerStateReply {
    ok: boolean;
    httpStatus: number;
    state: z.infer<typeof publicStateSchema>;
}
export type ViewerOpenReply = (ViewerStateReply & {
    ok: false;
}) | {
    ok: true;
    httpStatus: number;
    state: null;
    blob: Uint8Array<ArrayBuffer>;
};
export declare const createShareViewerClient: ({ fetchImpl }?: {
    fetchImpl?: typeof fetch;
}) => {
    status: (base: string, id: string) => Promise<ViewerStateReply>;
    open: (base: string, id: string, auth: string) => Promise<ViewerOpenReply>;
    answer: (base: string, id: string, auth: string, sealed: string) => Promise<ViewerStateReply>;
};
export {};
