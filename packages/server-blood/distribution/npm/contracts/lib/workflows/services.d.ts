import type fs from 'node:fs/promises';
import type pathModule from 'node:path';
import type { createExtensionWaitsRuntime } from '../extension-waits/runtime.js';
import type { createPrWatchRuntime } from '../pr-watch/runtime.js';
import type { SessionDefaultSettings } from '../scheduled-tasks/session-defaults.js';
import type { WorkflowQuestionChange, WorkflowRuntimeOptions } from './contracts.js';
import type { MachineAgentPort } from './machine-agents.js';
import type { createWebhookServerOptions } from './webhooks/server-options.js';
import type { GlobalStreamStatus } from '../event-stream/global-hub.js';
type QuestionPush = {
    type: 'openchamber:page-waiting';
    properties: {
        sessionID: string;
        directory: string | null;
        page: {
            id: string;
            title: string;
        };
    };
} | {
    type: 'openchamber:page-settled';
    properties: {
        sessionID: string;
        pageID: string;
    };
};
interface WorkflowServicesOptions extends Pick<WorkflowRuntimeOptions, 'agentSessions' | 'broadcast' | 'isEnabled' | 'startsWithoutApproval' | 'onWorkChanged'> {
    onQuestionChange: (change: WorkflowQuestionChange & {
        sessionId: string;
    }) => void;
    pushQuestion: (event: QuestionPush) => Promise<void>;
    dataDir: string;
    fsPromises: typeof fs;
    path: typeof pathModule;
    postSynthetic: WorkflowRuntimeOptions['postSynthetic'];
    readSettings: () => Promise<(SessionDefaultSettings & {
        projects?: unknown;
    }) | null>;
    extensionWaits: ReturnType<typeof createExtensionWaitsRuntime>;
    prWatch: ReturnType<typeof createPrWatchRuntime>;
    webhooks: ReturnType<typeof createWebhookServerOptions>;
    openCodeHub: {
        subscribeStatus: (subscriber: (status: GlobalStreamStatus) => void) => () => void;
        isConnected?: () => boolean;
    };
    machines?: () => MachineAgentPort | null;
}
export declare const createWorkflowServices: ({ dataDir, fsPromises, path, agentSessions: localAgentSessions, machines, readSettings, extensionWaits, prWatch, pushQuestion, onQuestionChange, webhooks: webhookOptions, openCodeHub, ...options }: WorkflowServicesOptions) => {
    executeAction: (action: string, input: import("./contracts.js").WorkflowInput, { sessionId, directory }: import("./contracts.js").WorkflowScope) => Promise<{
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
            args: import("./args.js").WorkflowArgsSpec | null;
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
    approve: ({ runId }: import("./contracts.js").RunInput) => Promise<{
        runId: string;
        state: string;
    }>;
    decline: ({ runId }: import("./contracts.js").RunInput) => Promise<{
        runId: string;
        state: "awaiting-approval";
    }>;
    stop: ({ runId }: import("./contracts.js").RunInput, { sessionId }?: import("./contracts.js").WorkflowScope) => Promise<{
        runId: string;
        state: string;
    }>;
    resume: ({ runId }: import("./contracts.js").RunInput, { sessionId }?: import("./contracts.js").WorkflowScope) => Promise<{
        runId: string;
        state: string;
        reused: number;
    }>;
    answer: ({ runId, key, choice, note }: import("./contracts.js").RunInput & {
        key: string;
        choice?: unknown;
        note?: unknown;
    }) => Promise<{
        runId: string;
        state: "running" | "waiting";
    }>;
    holdAnswer: (sessionId: string, slot: import("./contracts.js").AnswerSlot) => () => void;
    receiveAgentTurn: ({ runId, agentKey, nodeId, requestId, turn, outcome, usage }: import("./contracts.js").DeliveredTurn) => Promise<boolean>;
    pendingWorkflowNodes: () => Promise<Set<string>>;
    remove: ({ runId }: import("./contracts.js").RunInput) => Promise<{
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
    listSaved: ({ directory }: import("./contracts.js").WorkflowScope) => Promise<{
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
            args: import("./args.js").WorkflowArgsSpec | null;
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
    startTriggered: ({ directory, script, args, trigger, note, savedName, argsLimit, readOnly }: import("./contracts.js").TriggeredStart) => Promise<{
        runId: string;
    }>;
    rerun: ({ runId, scriptDirectory, args }: import("./contracts.js").RunInput & {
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
    detail: ({ runId, scriptDirectory }: import("./contracts.js").RunInput & {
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
    agentDetail: ({ runId, key }: import("./contracts.js").RunInput & {
        key: string;
    }) => Promise<{
        key: string;
        prompt: string;
        schema: unknown;
        result: unknown;
        error: string | undefined;
    }>;
    deliverPending: () => Promise<void>;
    resumeInterrupted: () => Promise<void>;
    hasLiveRun: () => boolean;
    hasRunnableWork: (canContinueSession: (sessionId: string) => boolean) => boolean;
    start: () => Promise<void>;
    shutdown: () => Promise<void>;
    triggers: {
        start: () => Promise<void>;
        stop: () => void;
        describe: (directory: string) => Promise<{
            name: string;
            approval: "off" | "on" | "outdated";
            fingerprint: string;
            triggers: ({
                cron: string;
                timezone?: string | undefined;
                nextFireAt: any;
                error: string | null;
            } | {
                event: string;
                args: Record<string, string | number | boolean>;
                nextFireAt: any;
                error: string | null;
            } | {
                webhook: "generic" | "github" | "gitlab" | "linear" | "sentry" | "standard" | "stripe";
                events?: string[] | undefined;
                deliveryHeader?: string | undefined;
                readOnly: boolean;
                nextFireAt: any;
                error: string | null;
            })[];
            lastFire: {
                at: number;
                index: number;
                outcome: "failed" | "queued" | "skipped" | "started";
                runId?: string | undefined;
                reason?: string | undefined;
            } | null;
            queued: number;
        }[]>;
        setEnabled: ({ directory, name, enabled, fingerprint }: {
            directory: string;
            name: string;
            enabled: boolean;
            fingerprint?: string | undefined;
        }) => Promise<{
            name: string;
            approval: string;
        }>;
        receiveWake: (owner: string, wake: import("./triggers/runtime.js").TriggerWake, deliveryKey: string) => Promise<boolean>;
        receiveCompletion: (owner: string) => Promise<void>;
        fireWebhook: (key: string, payload: import("./triggers/meta.js").TriggerDetails, verifiedFingerprint: string) => Promise<import("./triggers/runtime.js").WebhookFire>;
        drain: (key: string) => Promise<void>;
        drainAll: () => Promise<void>;
        flush: () => Promise<void>;
    };
    webhooks: {
        accept: (hookId: string, delivery: import("./webhooks/providers.js").InboundDelivery, via: import("./webhooks/runtime.js").WebhookVia, relayEventId?: string | null) => Promise<import("./webhooks/runtime.js").WebhookAnswer>;
        payloads: import("./triggers/runtime.js").WebhookPayloads;
        poll: () => Promise<void>;
        onApprovalChanged: (directory: string, name: string) => Promise<void>;
        rotate: ({ directory, name }: {
            directory: string;
            name: string;
        }) => Promise<{
            ok: boolean;
            githubError: string | null;
        }>;
        setSecret: ({ directory, name, secret }: {
            directory: string;
            name: string;
            secret: string;
        }) => Promise<{
            ok: boolean;
        }>;
        registerOnGitHub: ({ directory, name }: {
            directory: string;
            name: string;
        }) => Promise<{
            repository: string;
            events: string[];
        }>;
        describe: (directory: string) => Promise<Map<string, {
            readonly provider: "generic" | "github" | "gitlab" | "linear" | "sentry" | "standard" | "stripe" | null;
            readonly relayUrl: string | null;
            readonly directPath: `/api/hooks/${string}`;
            readonly secret: string | null;
            readonly secretFromService: boolean;
            readonly readOnly: boolean;
            readonly github: string | null;
            readonly blocked: boolean;
            readonly relayError: string | null;
            readonly log: {
                at: number;
                outcome: "duplicate" | "expired" | "failed" | "filtered" | "full" | "off" | "outdated" | "ping" | "queued" | "rate-limited" | "refused" | "started" | "too-large";
                via?: "direct" | "relay" | undefined;
                event?: string | undefined;
                deliveryId?: string | undefined;
                runId?: string | undefined;
                reason?: string | undefined;
            }[];
        }>>;
        start: () => Promise<void>;
        stop: () => void;
    };
};
export type WorkflowServices = ReturnType<typeof createWorkflowServices>;
export {};
