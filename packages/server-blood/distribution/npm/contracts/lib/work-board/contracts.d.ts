import { z } from 'zod';
export declare const ITEM_STATES: readonly ['planned', 'ready', 'working', 'submitted', 'needs decision', 'stopped', 'landed', 'dropped'];
export type ItemState = typeof ITEM_STATES[number];
export type Owed = 'work' | 'verdict';
export declare const LISTS: readonly ['unfinished', 'finished'];
export type List = typeof LISTS[number];
export declare const CAUSES: readonly ['noResult', 'idle', 'notStarted', 'asksInSession', 'needsLead', 'waits', 'toJudge', 'failed', 'machineSilent', 'squadPaused', 'noSlot', 'workerBusy', 'dependsOn', 'lockHeld', 'stopping', 'silent', 'checkRuns', 'settlesCheck', 'waitsAcceptance', 'correctionLimit', 'agents', 'declined', 'proof', 'joining'];
export interface Cause {
    code: typeof CAUSES[number];
    name?: string | undefined;
    count?: number | undefined;
    of?: number | undefined;
    at?: number | undefined;
}
interface Told {
    cause?: Cause | undefined;
    said?: string | null | undefined;
}
export interface BoardItem extends Told {
    id: string;
    kind: 'task' | 'session' | 'run';
    title: string;
    outcome: string;
    state: ItemState;
    stuck: boolean;
    since: number | null;
    why: string | null;
    worker: string | null;
    machine: string | null;
    attempts: number;
    tokens: number | null;
    cost: number | null;
    resultAt: number | null;
    settledBy?: string | undefined;
    owed?: Owed | undefined;
    sessionId: string | null;
    model?: string | null | undefined;
}
export interface Placed extends Told {
    state: ItemState;
    since: number | null;
    why: string | null;
    stuck?: boolean;
    settledBy?: string;
    owed?: Owed | undefined;
}
export interface Spend {
    tokens: number | null;
    cost: number | null;
    missing: number;
    own: number | null;
}
export interface Board {
    at: number;
    complete: boolean;
    items: BoardItem[];
    closedTasks: number;
    spend: Spend;
    unread: string[];
}
export declare const boardInput: z.ZodObject<{
    item: z.ZodOptional<z.ZodString>;
    judged: z.ZodOptional<z.ZodArray<z.ZodString>>;
}, z.core.$strict>;
export declare const inputError: (error: z.ZodError) => string;
export declare const oneLine: (value: string, limit: number) => string;
export declare const minutesBetween: (from: number, to: number) => number;
export declare const waitingFor: (what: string, since: number | null | undefined, lastOutputAt: number | null | undefined) => string;
export {};
