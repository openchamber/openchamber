import type { createWorkMembership, WorkSession } from '../session-work/membership.js';
import type { ListedReport } from '../dispatch-results/report.js';
export interface ListedSessionRecord extends WorkSession {
    id: string;
    title?: unknown;
    time?: WorkSession['time'] & {
        updated?: number;
    };
    agent?: unknown;
    model?: unknown;
    outcome?: unknown;
}
export interface ListedSession {
    id?: string;
    title?: string;
    directory?: string;
    updated?: number;
    archived?: number;
    parentID?: string;
    agent?: string;
    model?: unknown;
    outcome?: unknown;
    lead?: boolean;
    inWork?: boolean;
    doneSuggested?: boolean;
    report?: ListedReport;
}
export declare const isLead: (record: ListedSessionRecord) => boolean;
export declare const listedSession: (record: ListedSessionRecord, work: {
    membership: Pick<ReturnType<typeof createWorkMembership>, 'isInWork' | 'isDoneSuggested'>;
    pinnedInWork: boolean;
    doneHint: boolean;
} | null) => ListedSession;
export declare const isListedAsChild: (record: ListedSessionRecord) => boolean;
