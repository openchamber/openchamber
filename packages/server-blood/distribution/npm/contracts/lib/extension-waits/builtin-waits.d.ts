import { type AlarmSources } from './alarm.js';
import type { ScriptAutomationRequest } from './script-wait.js';
import type { StartWaitInput } from './runtime.js';
import type { Wait } from './wait-file.js';
export declare const TIMER_SOURCE = "timer";
export declare const BUILT_IN_EXTENSION = "OpenChamber";
export declare const TIMER: {
    readonly source: "timer";
    readonly extension: "OpenChamber";
    readonly title: 'Timer';
    readonly description: 'Wakes the session once the given number of minutes has passed';
    readonly params: {
        readonly minutes: {
            readonly type: 'number';
            readonly description: "Whole minutes, 1 to 1440";
            readonly required: true;
        };
        readonly note: {
            readonly type: 'string';
            readonly description: 'What to do when it fires, repeated in the wake';
        };
    };
};
export declare const isBuiltIn: (wait: Pick<Wait, 'guestId'>) => boolean;
export declare const isTimer: (wait: Pick<Wait, 'guestId' | 'type'>) => boolean;
export declare const isScript: (wait: Pick<Wait, 'guestId' | 'type'>) => boolean;
export type PreparedWait = {
    record: Wait;
    next: string;
    discard?: () => Promise<void>;
};
type StartInput = {
    sessionID: string;
    directory: StartWaitInput['directory'];
    rawArgs: StartWaitInput['args'];
};
type CollectTimer = ReturnType<typeof setTimeout>;
interface BuiltInWaitsOptions {
    alarmSources: AlarmSources | undefined;
    request: ScriptAutomationRequest;
    owner: string;
    storedWaits: () => Wait[];
    isSessionArchived: (sessionID: string) => boolean | Promise<boolean>;
    dropWait: (wait: Wait) => Promise<void>;
    timers: {
        setTimeout: (callback: () => void, delay: number) => CollectTimer;
        clearTimeout: (timer: CollectTimer) => void;
    };
    now: () => number;
    createId: () => string;
    isCurrent: (wait: Wait) => boolean;
    endWait: (wait: Wait, reason: string) => void;
    failingReason: string;
    failureLimitMs: number;
    warn: (...args: Parameters<typeof console.warn>) => void;
}
export declare function createBuiltInWaits({ alarmSources, request, owner, storedWaits, isSessionArchived, dropWait, timers, now, createId, isCurrent, endWait, failingReason, failureLimitMs, warn }: BuiltInWaitsOptions): {
    sources: () => Promise<({
        source: 'alarm';
        extension: 'OpenChamber';
        title: 'Alarm';
        description: 'when:{all:["ses_…","squad_…/key"]} wakes once when all listed sessions and tasks finish. An array of conditions wakes on the first match. Expires in 7 days.';
        params: {
            when: {
                readonly type: 'condition or array';
                readonly required: true;
                readonly description: "{session:\"ses_…\"}, {all:[\"ses_…\",\"squad_…/key\"]}, {any:[\"ses_…\",\"ses_…\"]}, {task:\"squad_…/key\"}, {squad:\"squad_…\",afterMinutes:60,endedBelow:10}, {silentMinutes:30}, {waitingMinutes:60}, {at:\"ISO date and time with offset\"}. endedBelow checks once and wakes only if behind. Silence and waiting cover your children and squad workers. Add sessionId to watch just one.";
            };
            note: {
                readonly type: 'string';
                readonly required: true;
                readonly description: 'What to check, repeated in the wake';
            };
        } | {
            code: {
                readonly type: 'string';
                readonly description: "The script, at most 8000 characters";
                readonly required: true;
            };
            minutes: {
                readonly type: 'number';
                readonly description: "Whole minutes between runs, 1 to 1440";
                readonly required: true;
            };
            hours: {
                readonly type: 'number';
                readonly description: "How long to keep checking, 1 to 168 whole hours; 24 when left out";
            };
        } | {
            minutes: {
                readonly type: 'number';
                readonly description: "Whole minutes, 1 to 1440";
                readonly required: true;
            };
            note: {
                readonly type: 'string';
                readonly description: 'What to do when it fires, repeated in the wake';
            };
        };
    } | {
        source: "script";
        extension: 'OpenChamber';
        title: 'Script';
        description: string;
        params: {
            when: {
                readonly type: 'condition or array';
                readonly required: true;
                readonly description: "{session:\"ses_…\"}, {all:[\"ses_…\",\"squad_…/key\"]}, {any:[\"ses_…\",\"ses_…\"]}, {task:\"squad_…/key\"}, {squad:\"squad_…\",afterMinutes:60,endedBelow:10}, {silentMinutes:30}, {waitingMinutes:60}, {at:\"ISO date and time with offset\"}. endedBelow checks once and wakes only if behind. Silence and waiting cover your children and squad workers. Add sessionId to watch just one.";
            };
            note: {
                readonly type: 'string';
                readonly required: true;
                readonly description: 'What to check, repeated in the wake';
            };
        } | {
            code: {
                readonly type: 'string';
                readonly description: "The script, at most 8000 characters";
                readonly required: true;
            };
            minutes: {
                readonly type: 'number';
                readonly description: "Whole minutes between runs, 1 to 1440";
                readonly required: true;
            };
            hours: {
                readonly type: 'number';
                readonly description: "How long to keep checking, 1 to 168 whole hours; 24 when left out";
            };
        } | {
            minutes: {
                readonly type: 'number';
                readonly description: "Whole minutes, 1 to 1440";
                readonly required: true;
            };
            note: {
                readonly type: 'string';
                readonly description: 'What to do when it fires, repeated in the wake';
            };
        };
    } | {
        source: "timer";
        extension: "OpenChamber";
        title: 'Timer';
        description: 'Wakes the session once the given number of minutes has passed';
        params: {
            when: {
                readonly type: 'condition or array';
                readonly required: true;
                readonly description: "{session:\"ses_…\"}, {all:[\"ses_…\",\"squad_…/key\"]}, {any:[\"ses_…\",\"ses_…\"]}, {task:\"squad_…/key\"}, {squad:\"squad_…\",afterMinutes:60,endedBelow:10}, {silentMinutes:30}, {waitingMinutes:60}, {at:\"ISO date and time with offset\"}. endedBelow checks once and wakes only if behind. Silence and waiting cover your children and squad workers. Add sessionId to watch just one.";
            };
            note: {
                readonly type: 'string';
                readonly required: true;
                readonly description: 'What to check, repeated in the wake';
            };
        } | {
            code: {
                readonly type: 'string';
                readonly description: "The script, at most 8000 characters";
                readonly required: true;
            };
            minutes: {
                readonly type: 'number';
                readonly description: "Whole minutes between runs, 1 to 1440";
                readonly required: true;
            };
            hours: {
                readonly type: 'number';
                readonly description: "How long to keep checking, 1 to 168 whole hours; 24 when left out";
            };
        } | {
            minutes: {
                readonly type: 'number';
                readonly description: "Whole minutes, 1 to 1440";
                readonly required: true;
            };
            note: {
                readonly type: 'string';
                readonly description: 'What to do when it fires, repeated in the wake';
            };
        };
    })[]>;
    prepare: (name: string, input: StartInput) => (() => Promise<{
        record: Wait;
        next: string;
    }>) | undefined;
    markTimers: (due: Wait[]) => void;
    checkPending: (due: Wait[]) => Promise<void>;
    release: (ended: Wait[]) => void;
    collectOrphans: () => Promise<void>;
    onConnected: () => void;
    stop: () => void;
};
export {};
