import { z } from 'zod';
import type { SqliteConnection } from '../message-search/sqlite.js';
import { type WakeChoice } from './contracts.js';
export declare const NO_RESULT = "stopped without a result";
declare const state: z.ZodObject<{
    revision: z.ZodString;
    armed: z.ZodBoolean;
    covered: z.ZodBoolean;
    last: z.ZodString;
    requests: z.ZodArray<z.ZodObject<{
        item: z.ZodString;
        choice: z.ZodPipe<z.ZodUnion<readonly [z.ZodPipe<z.ZodLiteral<true>, z.ZodTransform<{}, true>>, z.ZodObject<{
            note: z.ZodOptional<z.ZodString>;
        }, z.core.$strict>, z.ZodObject<{
            note: z.ZodOptional<z.ZodString>;
            group: z.ZodString;
            total: z.ZodNumber;
        }, z.core.$strict>]>, z.ZodObject<{
            note: z.ZodOptional<z.ZodString>;
            group: z.ZodOptional<z.ZodString>;
            total: z.ZodOptional<z.ZodNumber>;
        }, z.core.$strip>>;
        done: z.ZodBoolean;
        muted: z.ZodOptional<z.ZodBoolean>;
        token: z.ZodOptional<z.ZodString>;
    }, z.core.$strip>>;
}, z.core.$strip>;
type State = z.infer<typeof state>;
export interface Completion {
    item: string;
    text: string;
    urgent?: string | undefined;
    question?: boolean;
    missing?: boolean;
    silence?: import('./contracts.js').Batch['silence'];
    pending?: import('./contracts.js').SquadNote['pending'];
}
export interface WorkSnapshot {
    busy: boolean;
    completed: Completion[];
    independentWork?: boolean;
}
export declare function createAttention(db: SqliteConnection, now: () => number): {
    started: (owner: string, assignments?: {
        item: string;
        choice: WakeChoice | false;
    }[], after?: number) => void | (() => void);
    ownResult: (owner: string) => void;
    reported: (owner: string, result: Completion) => void;
    settle: (owner: string, revision: string, snapshot: WorkSnapshot, checkedAt: number) => void;
    read: (owner: string) => State;
    remove: (owner: string) => void;
    cursor: (owner: string) => number;
    discardStop: (owner: string) => void;
    owners: () => string[];
    replaceChild: (owner: string, previous: string, next: string) => void;
    change: (owner: string, item: string, choice: WakeChoice | false, revision: string) => boolean;
};
export {};
