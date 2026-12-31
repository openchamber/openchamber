import type { WorkflowArgsSpec } from './args.js';
import type { AnswerSlot, DeliveredTurn, RunInput, TriggeredStart, WorkflowInput, WorkflowRuntimeOptions, WorkflowScope } from './contracts.js';
export { lightenWorkflowRun, summarizeRun } from './engine/report.js';
export declare const MAX_CONCURRENT_AGENTS = 8;
export declare const MAX_AGENTS_PER_RUN = 200;
export declare const createWorkflowRuntime: ({ store, agentSessions, postSynthetic, broadcast, isEnabled, startsWithoutApproval, onQuestionChange, onWorkChanged, onTriggeredRunEnded, webhooksForcedReadOnly, postWebhookReply, fsPromises, path, now, sleep, maxConcurrentAgents, maxAgentsPerRun, pid, isProcessAlive, readProcessStart, }: WorkflowRuntimeOptions) => {
    executeAction: (action: string, input: WorkflowInput, { sessionId, directory }: WorkflowScope) => Promise<{
        state: "awaiting-approval" | "completed" | "declined" | "failed" | "running" | "stopped" | "waiting";
        agents: never[];
        notified: boolean;
    } | {
        notified?: undefined;
        state: "awaiting-approval" | "completed" | "declined" | "failed" | "running" | "stopped" | "waiting";
        agents: {
            job: string | undefined;
            state: "completed" | "failed" | "queued" | "running" | "stopped";
            result: unknown;
            error: string | undefined;
        }[];
    } | {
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
            preview: string | import("./contracts.js").WorkflowText | undefined;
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
            preview: string | import("./contracts.js").WorkflowText | undefined;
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
        resultPreview: string | import("./contracts.js").WorkflowText | undefined;
    } | {
        accepted: boolean;
        note: string;
    } | {
        name: string;
        description: string;
        phases: string[];
        limits: {
            concurrentAgents: number;
            agentsPerRun: number;
        };
        round: string | undefined;
    } | {
        runId: string;
        state: string;
    } | {
        state?: undefined;
        result?: undefined;
        error?: undefined;
        runId: string;
        agent: {
            key: string;
            label: string;
            phase: string | null;
            state: "completed" | "failed" | "queued" | "running" | "stopped";
            sessionId: string | undefined;
            prompt: string;
            result: unknown;
            error: string | undefined;
        };
    } | {
        name: string;
        path: string;
        run: string;
    } | {
        workflows: ({
            name: string;
            error: string;
            description?: undefined;
            phases?: undefined;
            args?: undefined;
            triggers?: undefined;
            concurrency?: undefined;
        } | {
            error?: undefined;
            name: string;
            description: string;
            phases: string[];
            args: WorkflowArgsSpec | null;
            triggers: ({
                cron: string;
                timezone?: string | undefined;
            } | {
                event: string;
                args: Record<string, string | number | boolean>;
            } | {
                webhook: "generic" | "github" | "gitlab" | "linear" | "sentry" | "standard" | "stripe";
                events?: string[] | undefined;
                deliveryHeader?: string | undefined;
                readOnly: boolean;
            })[];
            concurrency: number;
        })[];
        runs: {
            runId: string;
            name: string;
            state: "awaiting-approval" | "completed" | "declined" | "failed" | "running" | "stopped" | "waiting";
            createdAt: number;
        }[];
    }>;
    approve: ({ runId }: RunInput) => Promise<{
        runId: string;
        state: string;
    }>;
    decline: ({ runId }: RunInput) => Promise<{
        runId: string;
        state: "awaiting-approval";
    }>;
    stop: ({ runId }: RunInput, { sessionId }?: WorkflowScope) => Promise<{
        runId: string;
        state: string;
    }>;
    resume: ({ runId }: RunInput, { sessionId }?: WorkflowScope) => Promise<{
        runId: string;
        state: string;
        reused: number;
    }>;
    answer: ({ runId, key, choice, note }: RunInput & {
        key: string;
        choice?: unknown;
        note?: unknown;
    }) => Promise<{
        runId: string;
        state: "running" | "waiting";
    }>;
    holdAnswer: (sessionId: string, slot: AnswerSlot) => () => void;
    receiveAgentTurn: ({ runId, agentKey, nodeId, requestId, turn, outcome, usage }: DeliveredTurn) => Promise<boolean>;
    pendingWorkflowNodes: () => Promise<Set<string>>;
    remove: ({ runId }: RunInput) => Promise<{
        runId: string;
        removed: boolean;
    }>;
    list: ({ sessionId }: {
        sessionId: string;
    }) => Promise<{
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
            preview: string | import("./contracts.js").WorkflowText | undefined;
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
            preview: string | import("./contracts.js").WorkflowText | undefined;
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
        resultPreview: string | import("./contracts.js").WorkflowText | undefined;
    }[]>;
    listByDirectory: ({ directories }: {
        directories: string[];
    }) => Promise<{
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
            preview: string | import("./contracts.js").WorkflowText | undefined;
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
            preview: string | import("./contracts.js").WorkflowText | undefined;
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
        resultPreview: string | import("./contracts.js").WorkflowText | undefined;
    }[]>;
    listSaved: ({ directory }: WorkflowScope) => Promise<{
        workflows: ({
            name: string;
            error: string;
            description?: undefined;
            phases?: undefined;
            args?: undefined;
            triggers?: undefined;
            concurrency?: undefined;
        } | {
            error?: undefined;
            name: string;
            description: string;
            phases: string[];
            args: WorkflowArgsSpec | null;
            triggers: ({
                cron: string;
                timezone?: string | undefined;
            } | {
                event: string;
                args: Record<string, string | number | boolean>;
            } | {
                webhook: "generic" | "github" | "gitlab" | "linear" | "sentry" | "standard" | "stripe";
                events?: string[] | undefined;
                deliveryHeader?: string | undefined;
                readOnly: boolean;
            })[];
            concurrency: number;
        })[];
    }>;
    startSaved: ({ directory, scriptDirectory, sessionId, name, args }: {
        directory: string;
        scriptDirectory?: string | undefined;
        sessionId?: string | null | undefined;
        name: string;
        args?: unknown;
    }) => Promise<{
        runId: string;
        sessionId: string;
    }>;
    startTriggered: ({ directory, script, args, trigger, note, savedName, argsLimit, readOnly }: TriggeredStart) => Promise<{
        runId: string;
    }>;
    rerun: ({ runId, scriptDirectory, args }: RunInput & {
        scriptDirectory?: string | undefined;
        args?: unknown;
    }) => Promise<{
        runId: string;
        sessionId: string | null;
    }>;
    openTriggeredRuns: (key: string) => Promise<number>;
    saved: {
        pathOf: (directory: string, name: string) => string;
        read: (directory: string, name: string) => Promise<string>;
        list: (directory: string) => Promise<({
            name: string;
            script: string;
        } & ({
            parsed: import("./script.js").WorkflowScript;
        } | {
            error: string;
        }))[]>;
    };
    detail: ({ runId, scriptDirectory }: RunInput & {
        scriptDirectory?: string | undefined;
    }) => Promise<{
        runId: string;
        logs: {
            at: number;
            message: string;
        }[];
        script: string;
        args: unknown;
        result: unknown;
        saved: {
            name: string;
            path: string;
            status: string;
        } | null | undefined;
        roundPlan: ({
            lane: "edit" | "light";
            agent: string;
            model: string;
            keys: string[];
        } | {
            parts: {
                lane: "edit" | "light";
                agent: string;
                model: string;
                keys: string[];
            }[];
        })[] | undefined;
    }>;
    agentDetail: ({ runId, key }: RunInput & {
        key: string;
    }) => Promise<{
        key: string;
        prompt: string;
        schema: unknown;
        result: unknown;
        error: string | undefined;
    }>;
    start: () => Promise<void>;
    deliverPending: () => Promise<void>;
    resumeInterrupted: () => Promise<void>;
    hasLiveRun: () => boolean;
    hasRunnableWork: (canContinueSession: (sessionId: string) => boolean) => boolean;
    shutdown: () => Promise<void>;
};
