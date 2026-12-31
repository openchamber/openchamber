import type { SessionReport, WaitNote } from './report.js';
import type { measureAssignment } from './assignment.js';
export declare const DISPATCH_RESULT_SOURCE = "openchamber-session";
export interface DispatchOutcome {
    state: 'completed' | 'error' | 'cancelled';
    text: string;
    errorMessage: string;
}
interface ResultOrigin {
    kind: 'node';
    id: string;
    name: string;
}
export declare const REPORT_CAUSES: readonly ['asks', 'answer', 'reply', 'stopped', 'hung', 'works'];
export type ReportCause = typeof REPORT_CAUSES[number];
export declare const ASKS_LINE = "Something it runs waits on an answer or an approval right now.";
export interface DispatchResultMessage {
    text: string;
    description: string;
    metadata: {
        source: typeof DISPATCH_RESULT_SOURCE;
        sessionID: string;
        assignment?: ReturnType<typeof measureAssignment>;
        lastReply?: string;
        state: DispatchOutcome['state'];
        status?: SessionReport['state'] | undefined;
        title?: string | undefined;
        origin?: ResultOrigin | undefined;
        chosenByAuto?: true | undefined;
        wakesLead?: true | undefined;
        cause?: ReportCause | undefined;
        wait?: WaitNote | undefined;
        leftover?: true;
        oneShot?: true;
    };
}
export declare const createMessageId: (now: number) => string;
export declare const escapeAttribute: (value: string) => string;
export declare const dispatchResultBody: (text: string) => string;
export declare const buildDispatchResultMessage: ({ sessionId, title, outcome, body, status, origin, chosenByAuto, wakesLead, cause }: {
    sessionId: string;
    title: string;
    outcome: DispatchOutcome;
    body?: string;
    status?: SessionReport['state'] | undefined;
    origin?: ResultOrigin | undefined;
    chosenByAuto?: true | undefined;
    wakesLead?: true | undefined;
    cause?: ReportCause | undefined;
}) => DispatchResultMessage;
export {};
