import type { ControlInput, StoredSessionMetadata } from './contracts.js';
import type { SessionReport } from '../dispatch-results/report.js';
import type { RunningWorkItem } from '../dispatch-results/bound-wait.js';
export type ReportPatch = {
    openchamber: {
        report: {
            [Field in keyof Required<SessionReport>]: SessionReport[Field] | null;
        };
    };
};
export interface SessionReportDependencies {
    updateSessionMetadata: ((sessionId: string, update: (metadata: StoredSessionMetadata | undefined) => ReportPatch | null, options: {
        directory: string;
    }) => Promise<{
        changed: boolean;
    }>) | null;
    readSession: (sessionId: string) => Promise<{
        parentID?: unknown;
        metadata?: unknown;
        location?: {
            directory?: unknown;
        } | null | undefined;
    }>;
    readLastIdleId: (sessionId: string) => Promise<string | null | undefined>;
    readWork?: ((sessionId: string, directory: string) => Promise<RunningWorkItem[] | null>) | null | undefined;
    now?: () => number;
}
export declare const createSessionReport: ({ updateSessionMetadata, readSession, readLastIdleId, readWork, now }: SessionReportDependencies) => {
    report: (input: ControlInput, contextSessionId: string | null | undefined) => Promise<{
        accepted: boolean;
        state: "done" | "failed" | "needs-decision" | "waiting";
        waitingOn: string[];
        note: string;
    } | {
        waitingOn?: undefined;
        accepted: boolean;
        state: "done" | "failed" | "needs-decision" | "waiting";
        note: string;
    }>;
};
