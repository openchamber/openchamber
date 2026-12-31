import { z } from 'zod';
import type { BoundItem, WatchedItem } from './bound-wait.js';
export declare const REPORT_STATES: readonly ['done', 'waiting', 'needs-decision', 'failed'];
export declare const REPORT_MAX_MINUTES = 1440;
export declare const REPORT_NO_IDLE = "";
declare const episodeSchema: z.ZodObject<{
    since: z.ZodNumber;
    first: z.ZodOptional<z.ZodNumber>;
    reports: z.ZodNumber;
}, z.core.$strip>;
export type WaitEpisode = z.infer<typeof episodeSchema>;
declare const reportSchema: z.ZodObject<{
    state: z.ZodEnum<{
        done: "done";
        failed: "failed";
        "needs-decision": "needs-decision";
        waiting: "waiting";
    }>;
    summary: z.ZodString;
    waitingFor: z.ZodOptional<z.ZodString>;
    waitingOn: z.ZodOptional<z.ZodArray<z.ZodObject<{
        kind: z.ZodEnum<{
            job: "job";
            session: "session";
            shell: "shell";
            subagent: "subagent";
            wait: "wait";
            workflow: "workflow";
        }>;
        id: z.ZodString;
        label: z.ZodString;
        file: z.ZodOptional<z.ZodString>;
        directory: z.ZodOptional<z.ZodString>;
        lastOutputAt: z.ZodOptional<z.ZodNumber>;
    }, z.core.$strip>>>;
    minutes: z.ZodOptional<z.ZodNumber>;
    question: z.ZodOptional<z.ZodString>;
    at: z.ZodNumber;
    afterIdleId: z.ZodOptional<z.ZodString>;
    episode: z.ZodCatch<z.ZodOptional<z.ZodObject<{
        since: z.ZodNumber;
        first: z.ZodOptional<z.ZodNumber>;
        reports: z.ZodNumber;
    }, z.core.$strip>>>;
}, z.core.$strip>;
export declare const waitNoteSchema: z.ZodObject<{
    since: z.ZodNumber;
    at: z.ZodNumber;
    minutes: z.ZodOptional<z.ZodNumber>;
    first: z.ZodOptional<z.ZodNumber>;
    on: z.ZodOptional<z.ZodArray<z.ZodObject<{
        kind: z.ZodEnum<{
            job: "job";
            session: "session";
            shell: "shell";
            subagent: "subagent";
            wait: "wait";
            workflow: "workflow";
        }>;
        id: z.ZodString;
        label: z.ZodString;
        lastOutputAt: z.ZodOptional<z.ZodNumber>;
        ended: z.ZodOptional<z.ZodLiteral<true>>;
    }, z.core.$strip>>>;
    reports: z.ZodNumber;
    waitingFor: z.ZodString;
    escalated: z.ZodOptional<z.ZodLiteral<true>>;
}, z.core.$strip>;
export type WaitNote = z.infer<typeof waitNoteSchema>;
export type SessionReport = Omit<z.infer<typeof reportSchema>, 'afterIdleId'> & {
    afterIdleId?: string | null | undefined;
};
export declare const sessionReportMetadataSchema: z.ZodPipe<z.ZodObject<{
    openchamber: z.ZodObject<{
        report: z.ZodObject<{
            state: z.ZodEnum<{
                done: "done";
                failed: "failed";
                "needs-decision": "needs-decision";
                waiting: "waiting";
            }>;
            summary: z.ZodString;
            waitingFor: z.ZodOptional<z.ZodString>;
            waitingOn: z.ZodOptional<z.ZodArray<z.ZodObject<{
                kind: z.ZodEnum<{
                    job: "job";
                    session: "session";
                    shell: "shell";
                    subagent: "subagent";
                    wait: "wait";
                    workflow: "workflow";
                }>;
                id: z.ZodString;
                label: z.ZodString;
                file: z.ZodOptional<z.ZodString>;
                directory: z.ZodOptional<z.ZodString>;
                lastOutputAt: z.ZodOptional<z.ZodNumber>;
            }, z.core.$strip>>>;
            minutes: z.ZodOptional<z.ZodNumber>;
            question: z.ZodOptional<z.ZodString>;
            at: z.ZodNumber;
            afterIdleId: z.ZodOptional<z.ZodString>;
            episode: z.ZodCatch<z.ZodOptional<z.ZodObject<{
                since: z.ZodNumber;
                first: z.ZodOptional<z.ZodNumber>;
                reports: z.ZodNumber;
            }, z.core.$strip>>>;
        }, z.core.$strip>;
    }, z.core.$strip>;
}, z.core.$strip>, z.ZodTransform<SessionReport, {
    openchamber: {
        report: {
            state: "done" | "failed" | "needs-decision" | "waiting";
            summary: string;
            waitingFor?: string | undefined;
            waitingOn?: {
                kind: "job" | "session" | "shell" | "subagent" | "wait" | "workflow";
                id: string;
                label: string;
                file?: string | undefined;
                directory?: string | undefined;
                lastOutputAt?: number | undefined;
            }[] | undefined;
            minutes?: number | undefined;
            question?: string | undefined;
            at: number;
            afterIdleId?: string | undefined;
            episode?: {
                since: number;
                first?: number | undefined;
                reports: number;
            } | undefined;
        };
    };
}>>;
type EpisodeReport = Pick<SessionReport, 'state' | 'minutes' | 'at'> & {
    waitOver: boolean;
    waitingOn?: BoundItem[] | null | undefined;
};
export declare const nextEpisode: (previous: SessionReport | null, { state, minutes, at, waitOver, waitingOn }: EpisodeReport) => WaitEpisode | null;
export type ListedReport = Omit<SessionReport, 'afterIdleId' | 'episode' | 'waitingOn'> & {
    waitingOn?: string[];
};
export declare const reportForSessionList: (report: SessionReport, watched?: WatchedItem[] | null) => ListedReport;
export type SessionReportState = SessionReport['state'];
export {};
