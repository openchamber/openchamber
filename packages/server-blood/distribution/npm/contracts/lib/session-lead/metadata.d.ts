import { z } from 'zod';
import type { SessionMetadata } from '../openchamber-sessions/session-metadata-store.js';
import type { SessionMetadata as KnowledgeSessionMetadata } from '../session-knowledge/contracts.js';
export declare const DIGEST_LIMITS: Readonly<{
    questions: 12;
    tracks: 12;
    suggestions: 3;
    title: 120;
    aboutMin: 40;
    about: 800;
    question: 300;
    optionsMin: 2;
    options: 5;
    label: 60;
    effect: 200;
    trackTitle: 60;
    trackLine: 200;
    suggestion: 300;
}>;
declare const questionSchema: z.ZodObject<{
    directionId: z.ZodCatch<z.ZodOptional<z.ZodString>>;
    id: z.ZodString;
    title: z.ZodString;
    about: z.ZodString;
    question: z.ZodString;
    options: z.ZodCatch<z.ZodArray<z.ZodObject<{
        label: z.ZodString;
        effect: z.ZodCatch<z.ZodOptional<z.ZodString>>;
    }, z.core.$strip>>>;
    recommended: z.ZodCatch<z.ZodOptional<z.ZodString>>;
    sessionId: z.ZodCatch<z.ZodOptional<z.ZodString>>;
    at: z.ZodNumber;
}, z.core.$strip>;
export declare const trackSchema: z.ZodObject<{
    assignmentIds: z.ZodOptional<z.ZodArray<z.ZodString>>;
    reportIds: z.ZodOptional<z.ZodArray<z.ZodString>>;
    goal: z.ZodOptional<z.ZodString>;
    sessionIds: z.ZodOptional<z.ZodArray<z.ZodString>>;
    poolIds: z.ZodOptional<z.ZodArray<z.ZodString>>;
    results: z.ZodOptional<z.ZodArray<z.ZodString>>;
    id: z.ZodString;
    title: z.ZodString;
    line: z.ZodString;
    sessionId: z.ZodCatch<z.ZodOptional<z.ZodString>>;
}, z.core.$strip>;
declare const newsSchema: z.ZodObject<{
    text: z.ZodString;
    at: z.ZodNumber;
}, z.core.$strip>;
export type LeadQuestion = z.infer<typeof questionSchema>;
export type LeadTrack = z.infer<typeof trackSchema>;
type LeadNews = z.infer<typeof newsSchema>;
export type LeadDigest = {
    questions: LeadQuestion[];
    tracks: LeadTrack[];
    news?: LeadNews[];
    suggestions: string[];
    updatedAt: number;
};
export declare const LEAD_BOT_KEYS: readonly ["antenna", "wizard", "crown", "halo", "flag", "bowler", "horns", "cat", "headphones", "sprout", "visor", "cyclops", "heart", "bolt", "antlers", "tophat", "bear", "bunny", "chef", "graduate", "cowboy", "signal", "shades", "glasses"];
export declare const LEAD_COLOR_KEYS: readonly ["keyword", "string", "number", "function", "type"];
export declare const LEAD_NO_COLOR = "none";
export declare const LEAD_HEX_COLOR: RegExp;
export declare const leadMarkSchema: z.ZodObject<{
    at: z.ZodNumber;
}, z.core.$strip>;
declare const leadSchema: z.ZodObject<{
    at: z.ZodNumber;
    summary: z.ZodCatch<z.ZodOptional<z.ZodObject<{
        sessionId: z.ZodString;
        text: z.ZodString;
        at: z.ZodNumber;
    }, z.core.$strip>>>;
    digest: z.ZodCatch<z.ZodOptional<z.ZodPipe<z.ZodObject<{
        questions: z.ZodCatch<z.ZodOptional<z.ZodArray<z.ZodObject<{
            directionId: z.ZodCatch<z.ZodOptional<z.ZodString>>;
            id: z.ZodString;
            title: z.ZodString;
            about: z.ZodString;
            question: z.ZodString;
            options: z.ZodCatch<z.ZodArray<z.ZodObject<{
                label: z.ZodString;
                effect: z.ZodCatch<z.ZodOptional<z.ZodString>>;
            }, z.core.$strip>>>;
            recommended: z.ZodCatch<z.ZodOptional<z.ZodString>>;
            sessionId: z.ZodCatch<z.ZodOptional<z.ZodString>>;
            at: z.ZodNumber;
        }, z.core.$strip>>>>;
        tracks: z.ZodCatch<z.ZodOptional<z.ZodArray<z.ZodObject<{
            assignmentIds: z.ZodOptional<z.ZodArray<z.ZodString>>;
            reportIds: z.ZodOptional<z.ZodArray<z.ZodString>>;
            goal: z.ZodOptional<z.ZodString>;
            sessionIds: z.ZodOptional<z.ZodArray<z.ZodString>>;
            poolIds: z.ZodOptional<z.ZodArray<z.ZodString>>;
            results: z.ZodOptional<z.ZodArray<z.ZodString>>;
            id: z.ZodString;
            title: z.ZodString;
            line: z.ZodString;
            sessionId: z.ZodCatch<z.ZodOptional<z.ZodString>>;
        }, z.core.$strip>>>>;
        needsYou: z.ZodCatch<z.ZodArray<z.ZodUnion<readonly [z.ZodPipe<z.ZodString, z.ZodTransform<{
            question: string;
            options: string[];
            recommended: undefined;
        }, string>>, z.ZodObject<{
            question: z.ZodString;
            options: z.ZodCatch<z.ZodArray<z.ZodString>>;
            recommended: z.ZodCatch<z.ZodOptional<z.ZodString>>;
        }, z.core.$strip>]>>>;
        now: z.ZodCatch<z.ZodArray<z.ZodString>>;
        news: z.ZodCatch<z.ZodArray<z.ZodUnion<readonly [z.ZodPipe<z.ZodString, z.ZodTransform<{
            text: string;
            at: undefined;
        }, string>>, z.ZodObject<{
            text: z.ZodString;
            at: z.ZodNumber;
        }, z.core.$strip>]>>>;
        suggestions: z.ZodCatch<z.ZodArray<z.ZodString>>;
        updatedAt: z.ZodNumber;
    }, z.core.$strip>, z.ZodTransform<LeadDigest, {
        questions?: {
            directionId?: string | undefined;
            id: string;
            title: string;
            about: string;
            question: string;
            options: {
                label: string;
                effect?: string | undefined;
            }[];
            recommended?: string | undefined;
            sessionId?: string | undefined;
            at: number;
        }[] | undefined;
        tracks?: {
            assignmentIds?: string[] | undefined;
            reportIds?: string[] | undefined;
            goal?: string | undefined;
            sessionIds?: string[] | undefined;
            poolIds?: string[] | undefined;
            results?: string[] | undefined;
            id: string;
            title: string;
            line: string;
            sessionId?: string | undefined;
        }[] | undefined;
        needsYou: ({
            question: string;
            options: string[];
            recommended?: string | undefined;
        } | {
            question: string;
            options: string[];
            recommended: undefined;
        })[];
        now: string[];
        news: ({
            text: string;
            at: number;
        } | {
            text: string;
            at: undefined;
        })[];
        suggestions: string[];
        updatedAt: number;
    }>>>>;
    dismissed: z.ZodOptional<z.ZodCatch<z.ZodArray<z.ZodString>>>;
    answered: z.ZodOptional<z.ZodCatch<z.ZodArray<z.ZodString>>>;
    avatar: z.ZodCatch<z.ZodOptional<z.ZodObject<{
        icon: z.ZodString;
        color: z.ZodCatch<z.ZodOptional<z.ZodString>>;
    }, z.core.$strip>>>;
}, z.core.$strip>;
export type Lead = z.infer<typeof leadSchema>;
export declare const readLead: (metadata: SessionMetadata | KnowledgeSessionMetadata | null | undefined, parentID?: string | null) => Lead | null;
export declare const answeredKey: ({ id, at }: Pick<LeadQuestion, 'id' | 'at'>) => string;
export declare const answeredAfter: (lead: Pick<Lead, 'digest' | 'answered'>, add: readonly string[], remove: readonly string[]) => string[];
export declare const openDigest: (lead: Pick<Lead, 'digest' | 'answered'>) => LeadDigest | undefined;
export declare const sectionInputSchema: z.ZodOptional<z.ZodUnion<readonly [z.ZodArray<z.ZodUnknown>, z.ZodString, z.ZodNull]>>;
type SectionInput = z.infer<typeof sectionInputSchema>;
export declare const DIGEST_SECTIONS: readonly ['questions', 'tracks', 'suggestions'];
export type DigestInput = Partial<Record<typeof DIGEST_SECTIONS[number], SectionInput>>;
declare const closeInputSchema: z.ZodObject<{
    id: z.ZodString;
    close: z.ZodLiteral<true>;
}, z.core.$strip>;
declare const finish: z.ZodPipe<z.ZodObject<{
    assignmentIds: z.ZodOptional<z.ZodArray<z.ZodString>>;
    reportIds: z.ZodOptional<z.ZodArray<z.ZodString>>;
    goal: z.ZodOptional<z.ZodString>;
    sessionIds: z.ZodOptional<z.ZodArray<z.ZodString>>;
    results: z.ZodOptional<z.ZodArray<z.ZodString>>;
    squadIds: z.ZodOptional<z.ZodArray<z.ZodString>>;
    id: z.ZodString;
    close: z.ZodLiteral<true>;
    line: z.ZodOptional<z.ZodString>;
}, z.core.$strip>, z.ZodTransform<Omit<{
    assignmentIds?: string[] | undefined;
    reportIds?: string[] | undefined;
    goal?: string | undefined;
    sessionIds?: string[] | undefined;
    results?: string[] | undefined;
    squadIds?: string[] | undefined;
    id: string;
    close: true;
    line?: string | undefined;
}, "squadIds"> & {
    poolIds: string[] | undefined;
}, {
    assignmentIds?: string[] | undefined;
    reportIds?: string[] | undefined;
    goal?: string | undefined;
    sessionIds?: string[] | undefined;
    results?: string[] | undefined;
    squadIds?: string[] | undefined;
    id: string;
    close: true;
    line?: string | undefined;
}>>;
type Close = z.infer<typeof closeInputSchema>;
export type QuestionChange = Close | (Omit<LeadQuestion, 'at'> & { generated?: true });
export type TrackChange = z.infer<typeof finish> | LeadTrack;
export interface DigestChanges {
    questions: QuestionChange[];
    tracks: TrackChange[];
    suggestions: string[] | null;
}
export declare const parseDigestInput: (input: DigestInput, storedTracks?: readonly LeadTrack[]) => {
    changes: DigestChanges;
} | {
    error: string;
};
export interface AppliedDigest {
    digest: LeadDigest;
    answered: string[] | null;
    answeredRemoved: string[];
    droppedSuggestions: string[];
}
export declare const applyDigestChanges: (lead: Pick<Lead, 'digest' | 'answered' | 'dismissed'>, changes: DigestChanges, at: number) => AppliedDigest | {
    error: string;
};
export declare const digestForLead: ({ questions, suggestions, updatedAt }: LeadDigest) => {
    questions: {
        directionId?: string | undefined;
        id: string;
        title: string;
        about: string;
        question: string;
        options: {
            label: string;
            effect?: string | undefined;
        }[];
        recommended?: string | undefined;
        sessionId?: string | undefined;
        at: number;
    }[];
    suggestions: string[];
    updatedAt: number;
};
type LeadDigestPatch = {
    digest: LeadDigest & {
        needsYou: null;
        now: null;
    };
    answered?: string[];
};
export declare const digestPatch: ({ digest, answered }: Pick<AppliedDigest, 'digest' | 'answered'>) => {
    openchamber: {
        lead: LeadDigestPatch;
    };
};
export {};
