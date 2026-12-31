import { z } from 'zod';
import { type CommandPosition } from '../openchamber-sessions/command-position.js';
import type { ReportCause } from './message.js';
import type { DispatchEntry } from './runtime.js';
import type { FollowedTurn } from './turns.js';
export declare const sentPromptSchema: z.ZodObject<{
    after: z.ZodOptional<z.ZodNullable<z.ZodString>>;
    pending: z.ZodOptional<z.ZodArray<z.ZodString>>;
    id: z.ZodOptional<z.ZodString>;
    now: z.ZodOptional<z.ZodLiteral<true>>;
}, z.core.$strip>;
export type SentPrompt = z.infer<typeof sentPromptSchema>;
export declare const askedSchema: z.ZodArray<z.ZodObject<{
    after: z.ZodOptional<z.ZodNullable<z.ZodString>>;
    pending: z.ZodOptional<z.ZodArray<z.ZodString>>;
    id: z.ZodOptional<z.ZodString>;
    now: z.ZodOptional<z.ZodLiteral<true>>;
    turn: z.ZodOptional<z.ZodString>;
}, z.core.$strip>>;
export declare const mergeAsked: (entry: DispatchEntry, asked: DispatchEntry['asked']) => void;
export declare const sentPromptOf: ({ assignmentId, commandPosition }: {
    assignmentId?: string | undefined;
    commandPosition?: CommandPosition | undefined;
}, answerNow?: boolean) => SentPrompt | undefined;
export declare const hasNewAssignment: (entry: DispatchEntry, records: unknown[]) => boolean;
interface History {
    records: unknown[];
    turns: FollowedTurn[];
    readInbox: () => Promise<unknown[] | null>;
}
export declare const placeAsked: (entry: DispatchEntry, history: History) => Promise<{
    forgotten: boolean;
    missed: string[];
    missedNow: boolean;
}>;
export declare const firstAnswer: (entry: DispatchEntry, turns: FollowedTurn[]) => number;
export declare const owesAnswerNow: (entry: DispatchEntry, turns: FollowedTurn[]) => boolean;
export declare const wantsAnswerNow: (entry: DispatchEntry, turns: FollowedTurn[]) => boolean;
export declare const heldCause: (entry: DispatchEntry, turns: FollowedTurn[], { watch, works }: {
    watch?: true | undefined;
    works?: boolean | undefined;
}) => ReportCause | undefined;
export {};
