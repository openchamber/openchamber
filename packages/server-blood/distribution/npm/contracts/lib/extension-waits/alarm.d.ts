import { z } from 'zod';
import type { BoardSources } from '../work-board/board.js';
import { type Wait } from './wait-file.js';
export declare const ALARM: {
    readonly source: 'alarm';
    readonly extension: 'OpenChamber';
    readonly title: 'Alarm';
    readonly description: 'when:{all:["ses_…","squad_…/key"]} wakes once when all listed sessions and tasks finish. An array of conditions wakes on the first match. Expires in 7 days.';
    readonly params: {
        readonly when: {
            readonly type: 'condition or array';
            readonly required: true;
            readonly description: "{session:\"ses_…\"}, {all:[\"ses_…\",\"squad_…/key\"]}, {any:[\"ses_…\",\"ses_…\"]}, {task:\"squad_…/key\"}, {squad:\"squad_…\",afterMinutes:60,endedBelow:10}, {silentMinutes:30}, {waitingMinutes:60}, {at:\"ISO date and time with offset\"}. endedBelow checks once and wakes only if behind. Silence and waiting cover your children and squad workers. Add sessionId to watch just one.";
        };
        readonly note: {
            readonly type: 'string';
            readonly required: true;
            readonly description: 'What to check, repeated in the wake';
        };
    };
};
declare const alarmArgs: z.ZodObject<{
    note: z.ZodString;
    when: z.ZodPreprocess<z.ZodUnion<readonly [z.ZodPipe<z.ZodUnion<readonly [z.ZodObject<{
        session: z.ZodString;
    }, z.core.$strict>, z.ZodObject<{
        all: z.ZodPipe<z.ZodArray<z.ZodUnion<readonly [z.ZodString, z.ZodString]>>, z.ZodTransform<string[], string[]>>;
    }, z.core.$strict>, z.ZodObject<{
        any: z.ZodPipe<z.ZodArray<z.ZodString>, z.ZodTransform<string[], string[]>>;
    }, z.core.$strict>, z.ZodObject<{
        task: z.ZodString;
    }, z.core.$strict>, z.ZodObject<{
        squad: z.ZodString;
        afterMinutes: z.ZodNumber;
        endedBelow: z.ZodNumber;
    }, z.core.$strict>, z.ZodObject<{
        silentMinutes: z.ZodNumber;
        sessionId: z.ZodOptional<z.ZodString>;
    }, z.core.$strict>, z.ZodObject<{
        waitingMinutes: z.ZodNumber;
        sessionId: z.ZodOptional<z.ZodString>;
    }, z.core.$strict>, z.ZodObject<{
        at: z.ZodISODateTime;
    }, z.core.$strict>]>, z.ZodTransform<({
        session: string;
    } | {
        all: string[];
    } | {
        any: string[];
    } | {
        task: string;
    } | {
        squad: string;
        afterMinutes: number;
        endedBelow: number;
    } | {
        silentMinutes: number;
        sessionId?: string | undefined;
    } | {
        waitingMinutes: number;
        sessionId?: string | undefined;
    } | {
        at: string;
    })[], {
        session: string;
    } | {
        all: string[];
    } | {
        any: string[];
    } | {
        task: string;
    } | {
        squad: string;
        afterMinutes: number;
        endedBelow: number;
    } | {
        silentMinutes: number;
        sessionId?: string | undefined;
    } | {
        waitingMinutes: number;
        sessionId?: string | undefined;
    } | {
        at: string;
    }>>, z.ZodArray<z.ZodUnion<readonly [z.ZodObject<{
        session: z.ZodString;
    }, z.core.$strict>, z.ZodObject<{
        all: z.ZodPipe<z.ZodArray<z.ZodUnion<readonly [z.ZodString, z.ZodString]>>, z.ZodTransform<string[], string[]>>;
    }, z.core.$strict>, z.ZodObject<{
        any: z.ZodPipe<z.ZodArray<z.ZodString>, z.ZodTransform<string[], string[]>>;
    }, z.core.$strict>, z.ZodObject<{
        task: z.ZodString;
    }, z.core.$strict>, z.ZodObject<{
        squad: z.ZodString;
        afterMinutes: z.ZodNumber;
        endedBelow: z.ZodNumber;
    }, z.core.$strict>, z.ZodObject<{
        silentMinutes: z.ZodNumber;
        sessionId: z.ZodOptional<z.ZodString>;
    }, z.core.$strict>, z.ZodObject<{
        waitingMinutes: z.ZodNumber;
        sessionId: z.ZodOptional<z.ZodString>;
    }, z.core.$strict>, z.ZodObject<{
        at: z.ZodISODateTime;
    }, z.core.$strict>]>>]>, unknown>;
}, z.core.$strict>;
export type AlarmSources = Pick<BoardSources, 'readTeam' | 'readSquads'>;
export declare const prepareAlarm: (raw: Parameters<typeof alarmArgs.safeParse>[0], now: number, owner?: string, sources?: AlarmSources) => {
    type: "alarm";
    title: "Alarm";
    label: string;
    args: {
        note: string;
        when: string;
    };
    state: null;
    firstCheckInMs: number;
};
export declare const createAlarmCheck: (sources: AlarmSources, now: () => number) => (wait: Wait) => Promise<'silent' | undefined>;
export {};
