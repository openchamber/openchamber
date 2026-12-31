import { z } from 'zod';
import type { SessionMetadata } from '../openchamber-sessions/session-metadata-store.js';
declare const workSchema: z.ZodObject<{
    state: z.ZodEnum<{
        done: "done";
        open: "open";
    }>;
    openedAt: z.ZodOptional<z.ZodNumber>;
    openedBy: z.ZodOptional<z.ZodEnum<{
        auto: "auto";
        jev: "jev";
        user: "user";
    }>>;
    doneAt: z.ZodOptional<z.ZodNumber>;
    suggestDoneAt: z.ZodOptional<z.ZodNumber>;
}, z.core.$strip>;
export type Work = z.infer<typeof workSchema>;
export interface WorkPatch {
    state?: Work['state'];
    openedAt?: number;
    openedBy?: NonNullable<Work['openedBy']>;
    doneAt?: number | null;
    suggestDoneAt?: number | null;
}
export type WorkMetadataPatch = {
    openchamber: {
        work?: WorkPatch;
        reviewOffer?: {
            at: number;
        } | null;
        turnSigns?: {
            forMessageID: string;
            at: number;
            waits_reader: true;
        } | null;
    };
};
interface PatchTime {
    now: number;
}
interface OpenRule {
    pinnedInWork: boolean;
}
export declare const isPinnedMetadata: (metadata: SessionMetadata | null | undefined) => boolean;
export declare const readWaitingSign: (metadata: SessionMetadata | null | undefined) => {
    forMessageID: string;
    at: number;
    waits_reader: true;
} | null;
export declare const renewWaitingSignPatch: (metadata: SessionMetadata | null | undefined, sign: {
    forMessageID: string;
    at: number;
}, { now }: PatchTime) => WorkMetadataPatch | null;
export declare const dropWaitingSignPatch: (metadata: SessionMetadata | null | undefined, { forMessageID }: {
    forMessageID: string;
}) => WorkMetadataPatch | null;
export declare const readWork: (metadata: SessionMetadata | null | undefined) => {
    state: "done" | "open";
    openedAt?: number | undefined;
    openedBy?: "auto" | "jev" | "user" | undefined;
    doneAt?: number | undefined;
    suggestDoneAt?: number | undefined;
} | null;
export declare const settleWorkClose: (patch: SessionMetadata, { now }: PatchTime) => SessionMetadata;
export declare const openPatch: (metadata: SessionMetadata | null | undefined, { requestAt, now, pinnedInWork }: PatchTime & OpenRule & {
    requestAt: number;
}) => WorkMetadataPatch | null;
export declare const userStatePatch: (metadata: SessionMetadata | null | undefined, { state, now, pinnedInWork }: PatchTime & OpenRule & {
    state: Work['state'];
}) => WorkMetadataPatch | null;
export declare const suggestDonePatch: (metadata: SessionMetadata | null | undefined, { now }: PatchTime) => WorkMetadataPatch | null;
export declare const offerReviewPatch: (_metadata: SessionMetadata | null | undefined, { now }: PatchTime) => WorkMetadataPatch;
export declare const waitingOnYouPatch: (metadata: SessionMetadata | null | undefined, { forMessageID, answeredAt, workBefore, now }: PatchTime & {
    forMessageID: string;
    answeredAt: number;
    workBefore: Work | null;
}) => WorkMetadataPatch | null;
export declare const clearSuggestionPatch: (metadata: SessionMetadata | null | undefined) => WorkMetadataPatch | null;
export {};
