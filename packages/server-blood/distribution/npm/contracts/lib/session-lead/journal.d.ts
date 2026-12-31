import { z } from 'zod';
import type { SqliteConnection } from '../message-search/sqlite.js';
import { type Lead } from './metadata.js';
export declare const decisionInput: z.ZodObject<{
    directionId: z.ZodOptional<z.ZodString>;
    topic: z.ZodString;
    decision: z.ZodString;
    reason: z.ZodString;
    supersedes: z.ZodOptional<z.ZodString>;
}, z.core.$strip>;
export declare const pageInput: z.ZodObject<{
    before: z.ZodOptional<z.ZodNumber>;
}, z.core.$strip>;
export declare const replySchema: z.ZodObject<{
    answers: z.ZodArray<z.ZodObject<{
        id: z.ZodString;
        at: z.ZodNumber;
        question: z.ZodString;
        answer: z.ZodOptional<z.ZodString>;
        note: z.ZodOptional<z.ZodString>;
    }, z.core.$strip>>;
    suggestions: z.ZodArray<z.ZodObject<{
        item: z.ZodString;
        accepted: z.ZodBoolean;
    }, z.core.$strip>>;
}, z.core.$strip>;
export declare const createLeadJournal: (dataDir: string, error: (message: string, status: number) => Error) => {
    database: () => SqliteConnection;
    publications: Set<string>;
    stagePublication: (owner: string, anchor: string, mark: number) => void;
    add: (owner: string, input: z.infer<typeof decisionInput>, at: number) => {
        directionId?: string | undefined;
        id: string;
        at: number;
        topic: string;
        decision: string;
        reason: string | null;
        authority: "lead" | "user";
        supersedes?: string | undefined;
        messageId?: string | undefined;
        questionRevision?: string | undefined;
        question?: string | undefined;
        note?: string | undefined;
    };
    page: (owner: string, before?: number, currentOnly?: boolean, directionId?: string) => {
        decisions: {
            directionId?: string | undefined;
            id: string;
            at: number;
            topic: string;
            decision: string;
            reason: string | null;
            authority: "lead" | "user";
            supersedes?: string | undefined;
            messageId?: string | undefined;
            questionRevision?: string | undefined;
            question?: string | undefined;
            note?: string | undefined;
            sequence: number;
            supersededBy: string | undefined;
        }[];
        nextBefore: number | null;
    };
    directionPages: (owner: string, ids: string[]) => Map<string, {
        directionId?: string | undefined;
        id: string;
        at: number;
        topic: string;
        decision: string;
        reason: string | null;
        authority: "lead" | "user";
        supersedes?: string | undefined;
        messageId?: string | undefined;
        questionRevision?: string | undefined;
        question?: string | undefined;
        note?: string | undefined;
        sequence: number;
        supersededBy: string | undefined;
    }[]>;
    index: (owner: string) => string;
    stage: (owner: string, lead: Lead, messageId: string, reply: z.infer<typeof replySchema>, at: number) => void;
    pending: () => {
        owner: string;
        id: string;
    }[];
    pendingDecisions: (owner: string, id: string) => {
        directionId?: string | undefined;
        id: string;
        at: number;
        topic: string;
        decision: string;
        reason: string | null;
        authority: "lead" | "user";
        supersedes?: string | undefined;
        messageId?: string | undefined;
        questionRevision?: string | undefined;
        question?: string | undefined;
        note?: string | undefined;
    }[] | null;
    matches: (owner: string, id: string, reply: z.infer<typeof replySchema>) => boolean;
    confirm: (owner: string, id: string) => void;
    confirmed: (owner: string, id: string) => boolean;
    discard: (owner: string, id: string) => void;
    remove: (owner: string) => void;
    rememberObjective: (owner: string, brief: string) => void;
    close: () => void;
};
export type LeadJournal = ReturnType<typeof createLeadJournal>;
