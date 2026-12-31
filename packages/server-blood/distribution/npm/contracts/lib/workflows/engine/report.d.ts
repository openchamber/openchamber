import type { WorkflowText } from '../contracts.js';
import type { WorkflowRun } from '../store.js';
export declare const truncate: <T extends WorkflowText>(text: T, limit: number) => string | T;
export declare const lightenWorkflowRun: (run: WorkflowRun) => WorkflowRun;
export declare const summarizeRun: (run: WorkflowRun) => {
    id: string;
    version: 1 | 2;
    origin: "panel" | undefined;
    trigger: {
        key: string;
        index: number;
        kind: "cron" | "event" | "webhook";
    } | undefined;
    savedName: string | undefined;
    parentSessionId: string | null;
    directory: string;
    name: string;
    description: string;
    state: "awaiting-approval" | "completed" | "declined" | "failed" | "running" | "stopped" | "waiting";
    attempt: number;
    createdAt: number;
    startedAt: number | undefined;
    endedAt: number | undefined;
    currentPhase: string | null;
    phases: string[];
    agents: {
        key: string;
        label: string;
        phase: string | null;
        state: "completed" | "failed" | "queued" | "running" | "stopped";
        sessionId: string | undefined;
        machine: {
            id: string;
            name: string;
        } | undefined;
        chosenByAuto: true | undefined;
        directory: string | undefined;
        replayed: boolean | undefined;
        startedAt: number | undefined;
        endedAt: number | undefined;
        model: string | undefined;
        usage: {
            cost: number;
            input: number;
            output: number;
            reasoning: number;
            cacheRead: number;
            cacheWrite: number;
        } | undefined;
        error: string | undefined;
        preview: string | WorkflowText | undefined;
    }[];
    steps: {
        key: string;
        name: string;
        phase: string | null;
        state: "completed" | "failed";
        replayed: boolean | undefined;
        startedAt: number;
        endedAt: number;
        error: string | undefined;
        preview: string | WorkflowText | undefined;
    }[];
    questions: {
        key: string;
        question: string;
        choices: string[] | null;
        phase: string | null;
        replayed: boolean | undefined;
        askedAt: number;
        answeredAt: number | undefined;
        answer: {
            choice: string | null;
            note: string;
        } | undefined;
    }[];
    logs: {
        at: number;
        message: string;
    }[];
    error: string | undefined;
    resultPreview: string | WorkflowText | undefined;
};
export declare const reportText: (run: WorkflowRun) => string;
