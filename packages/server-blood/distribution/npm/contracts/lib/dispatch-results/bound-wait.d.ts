import { z } from 'zod';
import type { SessionJob } from '../opencode/session-activity.js';
export declare const WORK_KINDS: readonly ['shell', 'job', 'subagent', 'session', 'wait', 'workflow'];
export type WorkKind = typeof WORK_KINDS[number];
export interface WorkItem {
    kind: WorkKind;
    id: string;
    label: string;
    alias?: string | undefined;
}
export interface RunningWorkItem extends WorkItem {
    file?: string | undefined;
    directory?: string | undefined;
    lastOutputAt?: number | undefined;
}
export declare const boundItemSchema: z.ZodObject<{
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
}, z.core.$strip>;
export type BoundItem = z.infer<typeof boundItemSchema>;
export declare const watchedItemSchema: z.ZodObject<{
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
    ended: z.ZodOptional<z.ZodLiteral<true>>;
}, z.core.$strip>;
export type WatchedItem = z.infer<typeof watchedItemSchema>;
export declare const publicWaitItems: (items: readonly WatchedItem[]) => {
    kind: "job" | "session" | "shell" | "subagent" | "wait" | "workflow";
    id: string;
    lastOutputAt?: number | undefined;
    ended?: true | undefined;
    label: string;
}[];
export type ShellState = {
    status: string;
    exit?: number | undefined;
    lastOutputAt?: number | undefined;
} | 'gone';
declare const noticeMetadataSchema: z.ZodObject<{
    source: z.ZodOptional<z.ZodString>;
    jobID: z.ZodOptional<z.ZodString>;
    shellID: z.ZodOptional<z.ZodString>;
    childID: z.ZodOptional<z.ZodString>;
    sessionID: z.ZodOptional<z.ZodString>;
    state: z.ZodOptional<z.ZodString>;
}, z.core.$strip>;
type NoticeMetadata = z.infer<typeof noticeMetadataSchema>;
export interface Notice extends NoticeMetadata {
    where: 'inbox' | 'history';
}
export declare const describeItem: (item: Pick<WorkItem, 'kind' | 'id' | 'label'>) => string;
export declare const NOTHING_TO_BIND = "Nothing you started is running now, so nothing would wake this session. Start what you wait for so that it wakes you: a background shell command, a subagent, a session you send with returnResult or create with ownWork, a wait (wait.start) or a workflow run. Then report waiting again; waitingOn takes its id. If nothing is left to wait for, report done, needs-decision or failed.";
export declare const bindWait: (requested: readonly string[] | undefined, running: readonly RunningWorkItem[]) => {
    items: BoundItem[];
} | {
    error: string;
};
export declare const isLive: (item: Pick<WorkItem, 'id'>, live: readonly WorkItem[]) => boolean;
export interface EndedEvidence {
    notices: readonly Notice[];
    jobs: readonly SessionJob[];
    shells: ReadonlyMap<string, ShellState>;
}
export declare const endedLine: (item: BoundItem, { notices, jobs, shells }: EndedEvidence) => string;
export declare const endedText: (waitingFor: string, ended: readonly string[], stillRunning: readonly BoundItem[]) => string;
export declare const historyNotices: (records: readonly unknown[]) => Notice[];
export declare const inboxNotices: (items: readonly unknown[]) => Notice[];
export {};
