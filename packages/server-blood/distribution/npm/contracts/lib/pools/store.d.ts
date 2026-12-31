import { z } from 'zod';
import { type Pool } from './contracts.js';
import { saveArtifacts } from './artifacts.js';
import { page } from './knowledge.js';
declare const planSchema: z.ZodObject<{
    owner: z.ZodOptional<z.ZodString>;
    title: z.ZodOptional<z.ZodString>;
    pid: z.ZodOptional<z.ZodNumber>;
    stopping: z.ZodBoolean;
    delivery: z.ZodBoolean;
    ready: z.ZodBoolean;
    workers: z.ZodArray<z.ZodObject<{
        title: z.ZodOptional<z.ZodString>;
        key: z.ZodOptional<z.ZodString>;
        fence: z.ZodString;
        admitted: z.ZodBoolean;
        sessionId: z.ZodOptional<z.ZodString>;
        resources: z.ZodArray<z.ZodString>;
        machine: z.ZodOptional<z.ZodObject<{
            nodeId: z.ZodString;
            name: z.ZodString;
            directory: z.ZodString;
        }, z.core.$strip>>;
    }, z.core.$strip>>;
}, z.core.$strip>;
export type PoolPlan = z.infer<typeof planSchema> & {
    id: string;
};
export declare function createPoolStore(dataDir: string): {
    active: () => Pool[];
    approval: (owner: string) => string[] | undefined;
    teamFacts: (owner: string) => string[];
    publishTeam: (pool: Pool, task: import("./contracts.js").Item | undefined, key: string, text: string) => void;
    owned: (owner: string, overview?: boolean) => {
        poolId: string;
        goal: string;
        state: "done" | "paused" | "running" | "stopped" | "stopping";
        revision: number;
        closedAt?: number | undefined;
        title?: string | undefined;
        summary?: string | undefined;
        outcome?: "blocked" | "fail" | "partial" | "pass" | "ready" | undefined;
        accepted?: number | undefined;
        followUps?: {
            key: string;
            title?: string | undefined;
            followUp: {
                squadId: string;
                key: string;
                attempt: number;
                findingId: string;
            };
        }[] | undefined;
        total: number;
        done: number;
        running: number;
        queued?: number | undefined;
        blocked: number;
        issues?: number | undefined;
        updatedAt?: number | undefined;
        startedAt?: number | undefined;
        tokens?: number | undefined;
        questions: {
            key: string;
            question: string;
        }[];
    }[];
    get: (id: string) => Pool | null;
    transaction: <T>(change: (save: (pool: Pool) => void) => T) => T;
    details: (sessionId: string, poolId: string, key?: string, selectedKey?: string, artifactId?: string, messages?: boolean) => {
        id: string;
        name: string;
        mime: "application/octet-stream" | "image/jpeg" | "image/png" | "image/webp" | "text/plain";
        base64: string;
    } | {
        sessionId: string;
        poolId: string;
        revision: number;
        messages: {
            id: number;
            at: number;
            from: string;
            to: {
                agent: string;
            } | {
                task: string;
            } | {
                role: string;
            } | {
                group: string;
            } | {
                tasks: string[];
            };
            text: string;
            recipients: string[];
        }[];
        messageCount?: undefined;
        tasks?: undefined;
        details?: undefined;
    } | {
        title: string | undefined;
        accepted: boolean | undefined;
        dependsOn: string[];
        verifies: string | undefined;
        followUp: {
            squadId: string;
            key: string;
            attempt: number;
            findingId: string;
        } | undefined;
        spent: {
            tokens: number;
            cost: number;
            missing: boolean;
        } | undefined;
        worker: string | undefined;
        reworks: number | undefined;
        reason: string | undefined;
        dependencyConditions: Record<string, "accepted" | "pass" | "result"> | undefined;
        escalated: boolean | undefined;
        outcome: "blocked" | "fail" | "partial" | "pass" | "ready" | undefined;
        summary: string | undefined;
        intervals: {
            requestedHelp?: true | undefined;
            attempt: number;
            worker?: string | undefined;
            model: string;
            startedAt?: number | undefined;
            finishedAt?: number | undefined;
            sessionId?: string | undefined;
            machine?: string | undefined;
            machineId?: string | undefined;
            phase?: string | undefined;
            reason?: string | undefined;
            spent?: {
                tokens: number;
                cost: number;
                missing: boolean;
            } | undefined;
            outcome?: "blocked" | "fail" | "partial" | "pass" | "ready" | undefined;
            context?: string | undefined;
        }[] | undefined;
        key: string;
        brief: string;
        authority: string | undefined;
        acceptance: string | undefined;
        resources: string[];
        phases: {
            name: string;
            brief: string;
            resources: string[];
        }[] | undefined;
        question: string | undefined;
        answer: string | undefined;
        decisions: {
            at: number;
            by: string;
            reason: string;
            attempt: number;
            action: string;
        }[] | undefined;
        evidence: string[] | undefined;
        findings: {
            id: string;
            title: string;
            detail: string;
        }[] | undefined;
        artifacts: {
            kind: "after" | "before" | "file" | "measurement" | "screenshot" | "test";
            label: string;
            pair?: string | undefined;
            id: string;
            name: string;
            size: number;
            mime: "application/octet-stream" | "image/jpeg" | "image/png" | "image/webp" | "text/plain";
        }[] | undefined;
        updates: {
            state: "done" | "failed" | "needs-decision" | "progress" | "waiting" | undefined;
            summary: string;
            evidence: string[];
            outcome: "blocked" | "fail" | "partial" | "pass" | "ready" | undefined;
            findings: {
                id: string;
                title: string;
                detail: string;
            }[] | undefined;
            artifacts: {
                kind: "after" | "before" | "file" | "measurement" | "screenshot" | "test";
                label: string;
                pair?: string | undefined;
                id: string;
                name: string;
                size: number;
                mime: "application/octet-stream" | "image/jpeg" | "image/png" | "image/webp" | "text/plain";
            }[] | undefined;
            waitingFor: string | undefined;
            waitingOn: string[] | undefined;
            minutes: number | undefined;
            waitOver: boolean | undefined;
            leftRunning?: string[] | undefined;
        }[] | undefined;
        history: {
            requestedHelp?: true | undefined;
            attempt: number;
            worker?: string | undefined;
            model: string;
            startedAt?: number | undefined;
            finishedAt?: number | undefined;
            sessionId?: string | undefined;
            machine?: string | undefined;
            machineId?: string | undefined;
            phase?: string | undefined;
            reason?: string | undefined;
            spent?: {
                tokens: number;
                cost: number;
                missing: boolean;
            } | undefined;
            outcome?: "blocked" | "fail" | "partial" | "pass" | "ready" | undefined;
            context?: string | undefined;
            updates: {
                state: "done" | "failed" | "needs-decision" | "progress" | "waiting" | undefined;
                summary: string;
                evidence: string[];
                outcome: "blocked" | "fail" | "partial" | "pass" | "ready" | undefined;
                findings: {
                    id: string;
                    title: string;
                    detail: string;
                }[] | undefined;
                artifacts: {
                    kind: "after" | "before" | "file" | "measurement" | "screenshot" | "test";
                    label: string;
                    pair?: string | undefined;
                    id: string;
                    name: string;
                    size: number;
                    mime: "application/octet-stream" | "image/jpeg" | "image/png" | "image/webp" | "text/plain";
                }[] | undefined;
                waitingFor: string | undefined;
                waitingOn: string[] | undefined;
                minutes: number | undefined;
                waitOver: boolean | undefined;
                leftRunning?: string[] | undefined;
            }[] | undefined;
            report: {
                state: "done" | "failed" | "needs-decision" | "progress" | "waiting" | undefined;
                summary: string;
                evidence: string[];
                outcome: "blocked" | "fail" | "partial" | "pass" | "ready" | undefined;
                findings: {
                    id: string;
                    title: string;
                    detail: string;
                }[] | undefined;
                artifacts: {
                    kind: "after" | "before" | "file" | "measurement" | "screenshot" | "test";
                    label: string;
                    pair?: string | undefined;
                    id: string;
                    name: string;
                    size: number;
                    mime: "application/octet-stream" | "image/jpeg" | "image/png" | "image/webp" | "text/plain";
                }[] | undefined;
                waitingFor: string | undefined;
                waitingOn: string[] | undefined;
                minutes: number | undefined;
                waitOver: boolean | undefined;
                leftRunning?: string[] | undefined;
            } | undefined;
        }[] | undefined;
        sessionId: string;
        poolId: string;
        revision: number;
    } | {
        messages?: undefined;
        sessionId: string;
        poolId: string;
        revision: number;
        messageCount: number | undefined;
        messageRevision: number | undefined;
        result: Pool["result"] | null;
        tasks: {
            key: string;
            role: string;
            dependsOn: string[];
            dependencyConditions?: Record<string, "accepted" | "pass" | "result"> | undefined;
            title?: string | undefined;
            worker?: string | undefined;
            verifies?: string | undefined;
            followUp?: {
                squadId: string;
                key: string;
                attempt: number;
                findingId: string;
            } | undefined;
            state: "blocked" | "cancelled" | "done" | "queued" | "running";
            sessionId?: string | undefined;
            model?: string | undefined;
            attempts: number;
            startedAt?: number | undefined;
            finishedAt?: number | undefined;
            spent?: {
                tokens: number;
                cost: number;
                missing: boolean;
            } | undefined;
            accepted?: boolean | undefined;
            outcome?: "blocked" | "fail" | "partial" | "pass" | "ready" | undefined;
            reworks?: number | undefined;
            escalated?: boolean | undefined;
            reason?: string | undefined;
            dependencies: string[];
            intervals?: {
                requestedHelp?: true | undefined;
                attempt: number;
                worker?: string | undefined;
                model: string;
                startedAt?: number | undefined;
                finishedAt?: number | undefined;
                sessionId?: string | undefined;
                machine?: string | undefined;
                machineId?: string | undefined;
                phase?: string | undefined;
                reason?: string | undefined;
                spent?: {
                    tokens: number;
                    cost: number;
                    missing: boolean;
                } | undefined;
                outcome?: "blocked" | "fail" | "partial" | "pass" | "ready" | undefined;
                context?: string | undefined;
            }[] | undefined;
            summary?: string | undefined;
            brief: string;
            question?: string | undefined;
            waiting: string[];
            reasons: ReturnType<typeof import("./queue-reasons.js").queueReason>[] | undefined;
            machine?: string | undefined;
            machineId?: string | undefined;
        }[];
        details: {
            title: string | undefined;
            accepted: boolean | undefined;
            dependsOn: string[];
            verifies: string | undefined;
            followUp: {
                squadId: string;
                key: string;
                attempt: number;
                findingId: string;
            } | undefined;
            spent: {
                tokens: number;
                cost: number;
                missing: boolean;
            } | undefined;
            worker: string | undefined;
            reworks: number | undefined;
            reason: string | undefined;
            dependencyConditions: Record<string, "accepted" | "pass" | "result"> | undefined;
            escalated: boolean | undefined;
            outcome: "blocked" | "fail" | "partial" | "pass" | "ready" | undefined;
            summary: string | undefined;
            intervals: {
                requestedHelp?: true | undefined;
                attempt: number;
                worker?: string | undefined;
                model: string;
                startedAt?: number | undefined;
                finishedAt?: number | undefined;
                sessionId?: string | undefined;
                machine?: string | undefined;
                machineId?: string | undefined;
                phase?: string | undefined;
                reason?: string | undefined;
                spent?: {
                    tokens: number;
                    cost: number;
                    missing: boolean;
                } | undefined;
                outcome?: "blocked" | "fail" | "partial" | "pass" | "ready" | undefined;
                context?: string | undefined;
            }[] | undefined;
            key: string;
            brief: string;
            authority: string | undefined;
            acceptance: string | undefined;
            resources: string[];
            phases: {
                name: string;
                brief: string;
                resources: string[];
            }[] | undefined;
            question: string | undefined;
            answer: string | undefined;
            decisions: {
                at: number;
                by: string;
                reason: string;
                attempt: number;
                action: string;
            }[] | undefined;
            evidence: string[] | undefined;
            findings: {
                id: string;
                title: string;
                detail: string;
            }[] | undefined;
            artifacts: {
                kind: "after" | "before" | "file" | "measurement" | "screenshot" | "test";
                label: string;
                pair?: string | undefined;
                id: string;
                name: string;
                size: number;
                mime: "application/octet-stream" | "image/jpeg" | "image/png" | "image/webp" | "text/plain";
            }[] | undefined;
            updates: {
                state: "done" | "failed" | "needs-decision" | "progress" | "waiting" | undefined;
                summary: string;
                evidence: string[];
                outcome: "blocked" | "fail" | "partial" | "pass" | "ready" | undefined;
                findings: {
                    id: string;
                    title: string;
                    detail: string;
                }[] | undefined;
                artifacts: {
                    kind: "after" | "before" | "file" | "measurement" | "screenshot" | "test";
                    label: string;
                    pair?: string | undefined;
                    id: string;
                    name: string;
                    size: number;
                    mime: "application/octet-stream" | "image/jpeg" | "image/png" | "image/webp" | "text/plain";
                }[] | undefined;
                waitingFor: string | undefined;
                waitingOn: string[] | undefined;
                minutes: number | undefined;
                waitOver: boolean | undefined;
                leftRunning?: string[] | undefined;
            }[] | undefined;
            history: {
                requestedHelp?: true | undefined;
                attempt: number;
                worker?: string | undefined;
                model: string;
                startedAt?: number | undefined;
                finishedAt?: number | undefined;
                sessionId?: string | undefined;
                machine?: string | undefined;
                machineId?: string | undefined;
                phase?: string | undefined;
                reason?: string | undefined;
                spent?: {
                    tokens: number;
                    cost: number;
                    missing: boolean;
                } | undefined;
                outcome?: "blocked" | "fail" | "partial" | "pass" | "ready" | undefined;
                context?: string | undefined;
                updates: {
                    state: "done" | "failed" | "needs-decision" | "progress" | "waiting" | undefined;
                    summary: string;
                    evidence: string[];
                    outcome: "blocked" | "fail" | "partial" | "pass" | "ready" | undefined;
                    findings: {
                        id: string;
                        title: string;
                        detail: string;
                    }[] | undefined;
                    artifacts: {
                        kind: "after" | "before" | "file" | "measurement" | "screenshot" | "test";
                        label: string;
                        pair?: string | undefined;
                        id: string;
                        name: string;
                        size: number;
                        mime: "application/octet-stream" | "image/jpeg" | "image/png" | "image/webp" | "text/plain";
                    }[] | undefined;
                    waitingFor: string | undefined;
                    waitingOn: string[] | undefined;
                    minutes: number | undefined;
                    waitOver: boolean | undefined;
                    leftRunning?: string[] | undefined;
                }[] | undefined;
                report: {
                    state: "done" | "failed" | "needs-decision" | "progress" | "waiting" | undefined;
                    summary: string;
                    evidence: string[];
                    outcome: "blocked" | "fail" | "partial" | "pass" | "ready" | undefined;
                    findings: {
                        id: string;
                        title: string;
                        detail: string;
                    }[] | undefined;
                    artifacts: {
                        kind: "after" | "before" | "file" | "measurement" | "screenshot" | "test";
                        label: string;
                        pair?: string | undefined;
                        id: string;
                        name: string;
                        size: number;
                        mime: "application/octet-stream" | "image/jpeg" | "image/png" | "image/webp" | "text/plain";
                    }[] | undefined;
                    waitingFor: string | undefined;
                    waitingOn: string[] | undefined;
                    minutes: number | undefined;
                    waitOver: boolean | undefined;
                    leftRunning?: string[] | undefined;
                } | undefined;
            }[] | undefined;
            sessionId: string;
            poolId: string;
            revision: number;
        } | undefined;
    };
    plans: (poolId?: string) => {
        owner?: string | undefined;
        title?: string | undefined;
        pid?: number | undefined;
        stopping: boolean;
        delivery: boolean;
        ready: boolean;
        workers: {
            title?: string | undefined;
            key?: string | undefined;
            fence: string;
            admitted: boolean;
            sessionId?: string | undefined;
            resources: string[];
            machine?: {
                nodeId: string;
                name: string;
                directory: string;
            } | undefined;
        }[];
        id: string;
    }[];
    saveArtifacts: (poolId: string, key: string, inputs: Parameters<typeof saveArtifacts>[3], captured: Parameters<typeof saveArtifacts>[4]) => {
        kind: "after" | "before" | "file" | "measurement" | "screenshot" | "test";
        label: string;
        pair?: string | undefined;
        id: string;
        name: string;
        size: number;
        mime: "application/octet-stream" | "image/jpeg" | "image/png" | "image/webp" | "text/plain";
    }[];
    latest: (id: string) => {
        facts: {
            source: string;
            text: string;
            sessionId?: string | undefined;
            attempt?: number | undefined;
            id: number;
        }[];
        newest: number;
        omitted: number;
    };
    page: (id: string, input: Parameters<typeof page>[2]) => {
        facts: {
            source: string;
            text: string;
            sessionId?: string | undefined;
            attempt?: number | undefined;
            id: number;
        }[];
        after: number;
        hasMore: boolean;
    };
    exists: () => boolean;
    close(): void;
};
export {};
