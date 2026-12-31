import { z } from 'zod';
import type { Item, Pool } from './contracts.js';
import type { AcceptedTaskStatus, poolStatus } from './status.js';
export declare const resultInput: z.ZodObject<{
    all: z.ZodOptional<z.ZodLiteral<true>>;
    key: z.ZodOptional<z.ZodString>;
    attempt: z.ZodOptional<z.ZodNumber>;
    after: z.ZodOptional<z.ZodNumber>;
    limit: z.ZodOptional<z.ZodNumber>;
}, z.core.$strict>;
export declare function taskInputs(pool: Pool, item: Item): string;
export declare function resultLabel(task: Item): string;
export declare function completionNote(pool: Pool): string;
type TaskStatus = ReturnType<typeof poolStatus>['tasks'][number];
export declare function taskResults(pool: Pool, statuses: AcceptedTaskStatus[], query: z.infer<typeof resultInput>): {
    after: number;
    hasMore: boolean;
    keys: string[];
    tasks: {
        authority?: string | undefined;
        phases?: {
            name: string;
            brief: string;
            resources: string[];
        }[] | undefined;
        maxRework?: number | undefined;
        followUp?: {
            squadId: string;
            key: string;
            attempt: number;
            findingId: string;
        } | undefined;
        messageDepth?: number | undefined;
        answer?: string | undefined;
        evidence?: string[] | undefined;
        source?: string | undefined;
        closed?: string | undefined;
        findings?: {
            id: string;
            title: string;
            detail: string;
        }[] | undefined;
        artifacts?: {
            kind: "after" | "before" | "file" | "measurement" | "screenshot" | "test";
            label: string;
            pair?: string | undefined;
            id: string;
            name: string;
            size: number;
            mime: "application/octet-stream" | "image/jpeg" | "image/png" | "image/webp" | "text/plain";
        }[] | undefined;
        linkedFinding?: {
            id: string;
            title: string;
            detail: string;
        } | undefined;
        history?: {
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
            report?: {
                summary: string;
                evidence: string[];
                knowledge: string[];
                tasks: {
                    key: string;
                    brief: string;
                    authority?: string | undefined;
                    role: string;
                    dependsOn: string[];
                    dependencyConditions?: Record<string, "accepted" | "pass" | "result"> | undefined;
                    title?: string | undefined;
                    worker?: string | undefined;
                    resources: string[];
                    acceptance?: string | undefined;
                    requireAcceptance?: boolean | undefined;
                    phases?: {
                        name: string;
                        brief: string;
                        resources: string[];
                    }[] | undefined;
                    verifies?: string | undefined;
                    maxRework?: number | undefined;
                    followUp?: {
                        squadId: string;
                        key: string;
                        attempt: number;
                        findingId: string;
                    } | undefined;
                }[];
                question?: string | undefined;
                target?: string | undefined;
                outcome?: "blocked" | "fail" | "partial" | "pass" | "ready" | undefined;
                findings?: {
                    id: string;
                    title: string;
                    detail: string;
                }[] | undefined;
                state?: "done" | "failed" | "needs-decision" | "progress" | "waiting" | undefined;
                waitingFor?: string | undefined;
                waitingOn?: string[] | undefined;
                minutes?: number | undefined;
                waitOver?: boolean | undefined;
                artifacts?: {
                    kind: "after" | "before" | "file" | "measurement" | "screenshot" | "test";
                    label: string;
                    pair?: string | undefined;
                    id: string;
                    name: string;
                    size: number;
                    mime: "application/octet-stream" | "image/jpeg" | "image/png" | "image/webp" | "text/plain";
                }[] | undefined;
            } | undefined;
            updates?: {
                summary: string;
                evidence: string[];
                knowledge: string[];
                tasks: {
                    key: string;
                    brief: string;
                    authority?: string | undefined;
                    role: string;
                    dependsOn: string[];
                    dependencyConditions?: Record<string, "accepted" | "pass" | "result"> | undefined;
                    title?: string | undefined;
                    worker?: string | undefined;
                    resources: string[];
                    acceptance?: string | undefined;
                    requireAcceptance?: boolean | undefined;
                    phases?: {
                        name: string;
                        brief: string;
                        resources: string[];
                    }[] | undefined;
                    verifies?: string | undefined;
                    maxRework?: number | undefined;
                    followUp?: {
                        squadId: string;
                        key: string;
                        attempt: number;
                        findingId: string;
                    } | undefined;
                }[];
                question?: string | undefined;
                target?: string | undefined;
                outcome?: "blocked" | "fail" | "partial" | "pass" | "ready" | undefined;
                findings?: {
                    id: string;
                    title: string;
                    detail: string;
                }[] | undefined;
                state?: "done" | "failed" | "needs-decision" | "progress" | "waiting" | undefined;
                waitingFor?: string | undefined;
                waitingOn?: string[] | undefined;
                minutes?: number | undefined;
                waitOver?: boolean | undefined;
                artifacts?: {
                    kind: "after" | "before" | "file" | "measurement" | "screenshot" | "test";
                    label: string;
                    pair?: string | undefined;
                    id: string;
                    name: string;
                    size: number;
                    mime: "application/octet-stream" | "image/jpeg" | "image/png" | "image/webp" | "text/plain";
                }[] | undefined;
            }[] | undefined;
            lastReply?: string | undefined;
        }[] | undefined;
        continueAfterQuestion?: boolean | undefined;
        legacyVerify?: boolean | undefined;
        reason?: string | undefined;
        decisions?: {
            at: number;
            by: string;
            reason: string;
            attempt: number;
            action: string;
        }[] | undefined;
        key: string;
        title: string | undefined;
        role: string;
        state: "blocked" | "cancelled" | "done" | "queued" | "running";
        attempts: number;
        accepted: boolean | undefined;
        outcome: "blocked" | "fail" | "partial" | "pass" | "ready" | undefined;
        phaseIndex: number | undefined;
        reworks: number | undefined;
        verifies: string | undefined;
        escalated: boolean | undefined;
        requireAcceptance: boolean | undefined;
        replyTo: string | undefined;
        replyAttempt: number | undefined;
        queuedAt: number | undefined;
        startedAt: number | undefined;
        finishedAt: number | undefined;
        dependsOn: string[];
        resources: string[];
        dependencyConditions: Record<string, "accepted" | "pass" | "result"> | undefined;
        spent: {
            tokens: number;
            cost: number;
            missing: boolean;
        };
        worker: string | undefined;
        reported: boolean | undefined;
        stopping: "cancel" | "close" | "finish" | "retry" | undefined;
        sessionId: string | undefined;
        context: string | undefined;
        model: string | undefined;
        machine: string | undefined;
        claimedAt: number | undefined;
        progressAt: number | undefined;
        waitSince: number | undefined;
        lastOutputAt: number | undefined;
        waitingOn: string[] | undefined;
        starting: boolean | undefined;
        runningMinutes: number | undefined;
        waitingFor: import("./queue.js").Blocker[] | undefined;
        brief: string;
        acceptance: string | undefined;
        summary: string | undefined;
        question: string | undefined;
        progress: {
            summary: string;
            evidence: string[];
            knowledge: string[];
            tasks: {
                key: string;
                brief: string;
                authority?: string | undefined;
                role: string;
                dependsOn: string[];
                dependencyConditions?: Record<string, "accepted" | "pass" | "result"> | undefined;
                title?: string | undefined;
                worker?: string | undefined;
                resources: string[];
                acceptance?: string | undefined;
                requireAcceptance?: boolean | undefined;
                phases?: {
                    name: string;
                    brief: string;
                    resources: string[];
                }[] | undefined;
                verifies?: string | undefined;
                maxRework?: number | undefined;
                followUp?: {
                    squadId: string;
                    key: string;
                    attempt: number;
                    findingId: string;
                } | undefined;
            }[];
            question?: string | undefined;
            target?: string | undefined;
            outcome?: "blocked" | "fail" | "partial" | "pass" | "ready" | undefined;
            findings?: {
                id: string;
                title: string;
                detail: string;
            }[] | undefined;
            state?: "done" | "failed" | "needs-decision" | "progress" | "waiting" | undefined;
            waitingFor?: string | undefined;
            waitingOn?: string[] | undefined;
            minutes?: number | undefined;
            waitOver?: boolean | undefined;
            artifacts?: {
                kind: "after" | "before" | "file" | "measurement" | "screenshot" | "test";
                label: string;
                pair?: string | undefined;
                id: string;
                name: string;
                size: number;
                mime: "application/octet-stream" | "image/jpeg" | "image/png" | "image/webp" | "text/plain";
            }[] | undefined;
        } | undefined;
        truncated: boolean;
    }[];
    truncated: boolean;
    read: string | undefined;
} | {
    tasks: ({
        key: string;
        attempt: number;
        outcome: "blocked" | "fail" | "partial" | "pass" | "ready" | undefined;
        summary: string | undefined;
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
        closedByOwner: string | undefined;
        title: string | undefined;
        role: string;
        brief: string;
        authority: string | undefined;
        acceptance: string | undefined;
        attempts: number;
        worker: string | undefined;
        model: string;
        machine: string | undefined;
        sessionId: string | undefined;
        startedAt: number | undefined;
        finishedAt: number | undefined;
        spent: {
            tokens: number;
            cost: number;
            missing: boolean;
        } | undefined;
        context: string | undefined;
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
            report?: {
                summary: string;
                evidence: string[];
                knowledge: string[];
                tasks: {
                    key: string;
                    brief: string;
                    authority?: string | undefined;
                    role: string;
                    dependsOn: string[];
                    dependencyConditions?: Record<string, "accepted" | "pass" | "result"> | undefined;
                    title?: string | undefined;
                    worker?: string | undefined;
                    resources: string[];
                    acceptance?: string | undefined;
                    requireAcceptance?: boolean | undefined;
                    phases?: {
                        name: string;
                        brief: string;
                        resources: string[];
                    }[] | undefined;
                    verifies?: string | undefined;
                    maxRework?: number | undefined;
                    followUp?: {
                        squadId: string;
                        key: string;
                        attempt: number;
                        findingId: string;
                    } | undefined;
                }[];
                question?: string | undefined;
                target?: string | undefined;
                outcome?: "blocked" | "fail" | "partial" | "pass" | "ready" | undefined;
                findings?: {
                    id: string;
                    title: string;
                    detail: string;
                }[] | undefined;
                state?: "done" | "failed" | "needs-decision" | "progress" | "waiting" | undefined;
                waitingFor?: string | undefined;
                waitingOn?: string[] | undefined;
                minutes?: number | undefined;
                waitOver?: boolean | undefined;
                artifacts?: {
                    kind: "after" | "before" | "file" | "measurement" | "screenshot" | "test";
                    label: string;
                    pair?: string | undefined;
                    id: string;
                    name: string;
                    size: number;
                    mime: "application/octet-stream" | "image/jpeg" | "image/png" | "image/webp" | "text/plain";
                }[] | undefined;
            } | undefined;
            updates?: {
                summary: string;
                evidence: string[];
                knowledge: string[];
                tasks: {
                    key: string;
                    brief: string;
                    authority?: string | undefined;
                    role: string;
                    dependsOn: string[];
                    dependencyConditions?: Record<string, "accepted" | "pass" | "result"> | undefined;
                    title?: string | undefined;
                    worker?: string | undefined;
                    resources: string[];
                    acceptance?: string | undefined;
                    requireAcceptance?: boolean | undefined;
                    phases?: {
                        name: string;
                        brief: string;
                        resources: string[];
                    }[] | undefined;
                    verifies?: string | undefined;
                    maxRework?: number | undefined;
                    followUp?: {
                        squadId: string;
                        key: string;
                        attempt: number;
                        findingId: string;
                    } | undefined;
                }[];
                question?: string | undefined;
                target?: string | undefined;
                outcome?: "blocked" | "fail" | "partial" | "pass" | "ready" | undefined;
                findings?: {
                    id: string;
                    title: string;
                    detail: string;
                }[] | undefined;
                state?: "done" | "failed" | "needs-decision" | "progress" | "waiting" | undefined;
                waitingFor?: string | undefined;
                waitingOn?: string[] | undefined;
                minutes?: number | undefined;
                waitOver?: boolean | undefined;
                artifacts?: {
                    kind: "after" | "before" | "file" | "measurement" | "screenshot" | "test";
                    label: string;
                    pair?: string | undefined;
                    id: string;
                    name: string;
                    size: number;
                    mime: "application/octet-stream" | "image/jpeg" | "image/png" | "image/webp" | "text/plain";
                }[] | undefined;
            }[] | undefined;
            lastReply?: string | undefined;
        }[];
        waitingFor: undefined;
    } | {
        authority?: string | undefined;
        phases?: {
            name: string;
            brief: string;
            resources: string[];
        }[] | undefined;
        maxRework?: number | undefined;
        followUp?: {
            squadId: string;
            key: string;
            attempt: number;
            findingId: string;
        } | undefined;
        messageDepth?: number | undefined;
        answer?: string | undefined;
        source?: string | undefined;
        closed?: string | undefined;
        linkedFinding?: {
            id: string;
            title: string;
            detail: string;
        } | undefined;
        history?: {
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
            report?: {
                summary: string;
                evidence: string[];
                knowledge: string[];
                tasks: {
                    key: string;
                    brief: string;
                    authority?: string | undefined;
                    role: string;
                    dependsOn: string[];
                    dependencyConditions?: Record<string, "accepted" | "pass" | "result"> | undefined;
                    title?: string | undefined;
                    worker?: string | undefined;
                    resources: string[];
                    acceptance?: string | undefined;
                    requireAcceptance?: boolean | undefined;
                    phases?: {
                        name: string;
                        brief: string;
                        resources: string[];
                    }[] | undefined;
                    verifies?: string | undefined;
                    maxRework?: number | undefined;
                    followUp?: {
                        squadId: string;
                        key: string;
                        attempt: number;
                        findingId: string;
                    } | undefined;
                }[];
                question?: string | undefined;
                target?: string | undefined;
                outcome?: "blocked" | "fail" | "partial" | "pass" | "ready" | undefined;
                findings?: {
                    id: string;
                    title: string;
                    detail: string;
                }[] | undefined;
                state?: "done" | "failed" | "needs-decision" | "progress" | "waiting" | undefined;
                waitingFor?: string | undefined;
                waitingOn?: string[] | undefined;
                minutes?: number | undefined;
                waitOver?: boolean | undefined;
                artifacts?: {
                    kind: "after" | "before" | "file" | "measurement" | "screenshot" | "test";
                    label: string;
                    pair?: string | undefined;
                    id: string;
                    name: string;
                    size: number;
                    mime: "application/octet-stream" | "image/jpeg" | "image/png" | "image/webp" | "text/plain";
                }[] | undefined;
            } | undefined;
            updates?: {
                summary: string;
                evidence: string[];
                knowledge: string[];
                tasks: {
                    key: string;
                    brief: string;
                    authority?: string | undefined;
                    role: string;
                    dependsOn: string[];
                    dependencyConditions?: Record<string, "accepted" | "pass" | "result"> | undefined;
                    title?: string | undefined;
                    worker?: string | undefined;
                    resources: string[];
                    acceptance?: string | undefined;
                    requireAcceptance?: boolean | undefined;
                    phases?: {
                        name: string;
                        brief: string;
                        resources: string[];
                    }[] | undefined;
                    verifies?: string | undefined;
                    maxRework?: number | undefined;
                    followUp?: {
                        squadId: string;
                        key: string;
                        attempt: number;
                        findingId: string;
                    } | undefined;
                }[];
                question?: string | undefined;
                target?: string | undefined;
                outcome?: "blocked" | "fail" | "partial" | "pass" | "ready" | undefined;
                findings?: {
                    id: string;
                    title: string;
                    detail: string;
                }[] | undefined;
                state?: "done" | "failed" | "needs-decision" | "progress" | "waiting" | undefined;
                waitingFor?: string | undefined;
                waitingOn?: string[] | undefined;
                minutes?: number | undefined;
                waitOver?: boolean | undefined;
                artifacts?: {
                    kind: "after" | "before" | "file" | "measurement" | "screenshot" | "test";
                    label: string;
                    pair?: string | undefined;
                    id: string;
                    name: string;
                    size: number;
                    mime: "application/octet-stream" | "image/jpeg" | "image/png" | "image/webp" | "text/plain";
                }[] | undefined;
            }[] | undefined;
            lastReply?: string | undefined;
        }[] | undefined;
        continueAfterQuestion?: boolean | undefined;
        legacyVerify?: boolean | undefined;
        reason?: string | undefined;
        decisions?: {
            at: number;
            by: string;
            reason: string;
            attempt: number;
            action: string;
        }[] | undefined;
        title: string | undefined;
        role: string;
        state: "blocked" | "cancelled" | "done" | "queued" | "running";
        attempts: number;
        accepted: boolean | undefined;
        phaseIndex: number | undefined;
        reworks: number | undefined;
        verifies: string | undefined;
        escalated: boolean | undefined;
        requireAcceptance: boolean | undefined;
        replyTo: string | undefined;
        replyAttempt: number | undefined;
        queuedAt: number | undefined;
        startedAt: number | undefined;
        finishedAt: number | undefined;
        dependsOn: string[];
        resources: string[];
        dependencyConditions: Record<string, "accepted" | "pass" | "result"> | undefined;
        spent: {
            tokens: number;
            cost: number;
            missing: boolean;
        };
        worker: string | undefined;
        reported: boolean | undefined;
        stopping: "cancel" | "close" | "finish" | "retry" | undefined;
        sessionId: string | undefined;
        context: string | undefined;
        model: string | undefined;
        machine: string | undefined;
        claimedAt: number | undefined;
        progressAt: number | undefined;
        waitSince: number | undefined;
        lastOutputAt: number | undefined;
        waitingOn: string[] | undefined;
        starting: boolean | undefined;
        runningMinutes: number | undefined;
        waitingFor: import("./queue.js").Blocker[] | undefined;
        key: string;
        attempt: number;
        outcome: "blocked" | "fail" | "partial" | "pass" | "ready" | undefined;
        summary: string | undefined;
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
        closedByOwner: string | undefined;
        brief: string;
        acceptance: string | undefined;
        question: string | undefined;
        progress: {
            summary: string;
            evidence: string[];
            knowledge: string[];
            tasks: {
                key: string;
                brief: string;
                authority?: string | undefined;
                role: string;
                dependsOn: string[];
                dependencyConditions?: Record<string, "accepted" | "pass" | "result"> | undefined;
                title?: string | undefined;
                worker?: string | undefined;
                resources: string[];
                acceptance?: string | undefined;
                requireAcceptance?: boolean | undefined;
                phases?: {
                    name: string;
                    brief: string;
                    resources: string[];
                }[] | undefined;
                verifies?: string | undefined;
                maxRework?: number | undefined;
                followUp?: {
                    squadId: string;
                    key: string;
                    attempt: number;
                    findingId: string;
                } | undefined;
            }[];
            question?: string | undefined;
            target?: string | undefined;
            outcome?: "blocked" | "fail" | "partial" | "pass" | "ready" | undefined;
            findings?: {
                id: string;
                title: string;
                detail: string;
            }[] | undefined;
            state?: "done" | "failed" | "needs-decision" | "progress" | "waiting" | undefined;
            waitingFor?: string | undefined;
            waitingOn?: string[] | undefined;
            minutes?: number | undefined;
            waitOver?: boolean | undefined;
            artifacts?: {
                kind: "after" | "before" | "file" | "measurement" | "screenshot" | "test";
                label: string;
                pair?: string | undefined;
                id: string;
                name: string;
                size: number;
                mime: "application/octet-stream" | "image/jpeg" | "image/png" | "image/webp" | "text/plain";
            }[] | undefined;
        } | undefined;
        truncated: boolean;
    })[];
    after: number;
    hasMore: boolean;
} | {
    after: number;
    hasMore: boolean;
    tasks: {
        authority?: string | undefined;
        phases?: {
            name: string;
            brief: string;
            resources: string[];
        }[] | undefined;
        maxRework?: number | undefined;
        followUp?: {
            squadId: string;
            key: string;
            attempt: number;
            findingId: string;
        } | undefined;
        messageDepth?: number | undefined;
        answer?: string | undefined;
        evidence?: string[] | undefined;
        source?: string | undefined;
        closed?: string | undefined;
        findings?: {
            id: string;
            title: string;
            detail: string;
        }[] | undefined;
        artifacts?: {
            kind: "after" | "before" | "file" | "measurement" | "screenshot" | "test";
            label: string;
            pair?: string | undefined;
            id: string;
            name: string;
            size: number;
            mime: "application/octet-stream" | "image/jpeg" | "image/png" | "image/webp" | "text/plain";
        }[] | undefined;
        linkedFinding?: {
            id: string;
            title: string;
            detail: string;
        } | undefined;
        continueAfterQuestion?: boolean | undefined;
        legacyVerify?: boolean | undefined;
        reason?: string | undefined;
        decisions?: {
            at: number;
            by: string;
            reason: string;
            attempt: number;
            action: string;
        }[] | undefined;
        key: string;
        title: string | undefined;
        role: string;
        state: "blocked" | "cancelled" | "done" | "queued" | "running";
        attempts: number;
        accepted: boolean | undefined;
        outcome: "blocked" | "fail" | "partial" | "pass" | "ready" | undefined;
        phaseIndex: number | undefined;
        reworks: number | undefined;
        verifies: string | undefined;
        escalated: boolean | undefined;
        requireAcceptance: boolean | undefined;
        replyTo: string | undefined;
        replyAttempt: number | undefined;
        queuedAt: number | undefined;
        startedAt: number | undefined;
        finishedAt: number | undefined;
        dependsOn: string[];
        resources: string[];
        dependencyConditions: Record<string, "accepted" | "pass" | "result"> | undefined;
        spent: {
            tokens: number;
            cost: number;
            missing: boolean;
        };
        worker: string | undefined;
        reported: boolean | undefined;
        stopping: "cancel" | "close" | "finish" | "retry" | undefined;
        sessionId: string | undefined;
        context: string | undefined;
        model: string | undefined;
        machine: string | undefined;
        claimedAt: number | undefined;
        progressAt: number | undefined;
        waitSince: number | undefined;
        lastOutputAt: number | undefined;
        waitingOn: string[] | undefined;
        starting: boolean | undefined;
        runningMinutes: number | undefined;
        waitingFor: import("./queue.js").Blocker[] | undefined;
        brief: string;
        acceptance: string | undefined;
        summary: string | undefined;
        question: string | undefined;
        progress: {
            summary: string;
            evidence: string[];
            knowledge: string[];
            tasks: {
                key: string;
                brief: string;
                authority?: string | undefined;
                role: string;
                dependsOn: string[];
                dependencyConditions?: Record<string, "accepted" | "pass" | "result"> | undefined;
                title?: string | undefined;
                worker?: string | undefined;
                resources: string[];
                acceptance?: string | undefined;
                requireAcceptance?: boolean | undefined;
                phases?: {
                    name: string;
                    brief: string;
                    resources: string[];
                }[] | undefined;
                verifies?: string | undefined;
                maxRework?: number | undefined;
                followUp?: {
                    squadId: string;
                    key: string;
                    attempt: number;
                    findingId: string;
                } | undefined;
            }[];
            question?: string | undefined;
            target?: string | undefined;
            outcome?: "blocked" | "fail" | "partial" | "pass" | "ready" | undefined;
            findings?: {
                id: string;
                title: string;
                detail: string;
            }[] | undefined;
            state?: "done" | "failed" | "needs-decision" | "progress" | "waiting" | undefined;
            waitingFor?: string | undefined;
            waitingOn?: string[] | undefined;
            minutes?: number | undefined;
            waitOver?: boolean | undefined;
            artifacts?: {
                kind: "after" | "before" | "file" | "measurement" | "screenshot" | "test";
                label: string;
                pair?: string | undefined;
                id: string;
                name: string;
                size: number;
                mime: "application/octet-stream" | "image/jpeg" | "image/png" | "image/webp" | "text/plain";
            }[] | undefined;
        } | undefined;
        truncated: boolean;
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
            report?: {
                summary: string;
                evidence: string[];
                knowledge: string[];
                tasks: {
                    key: string;
                    brief: string;
                    authority?: string | undefined;
                    role: string;
                    dependsOn: string[];
                    dependencyConditions?: Record<string, "accepted" | "pass" | "result"> | undefined;
                    title?: string | undefined;
                    worker?: string | undefined;
                    resources: string[];
                    acceptance?: string | undefined;
                    requireAcceptance?: boolean | undefined;
                    phases?: {
                        name: string;
                        brief: string;
                        resources: string[];
                    }[] | undefined;
                    verifies?: string | undefined;
                    maxRework?: number | undefined;
                    followUp?: {
                        squadId: string;
                        key: string;
                        attempt: number;
                        findingId: string;
                    } | undefined;
                }[];
                question?: string | undefined;
                target?: string | undefined;
                outcome?: "blocked" | "fail" | "partial" | "pass" | "ready" | undefined;
                findings?: {
                    id: string;
                    title: string;
                    detail: string;
                }[] | undefined;
                state?: "done" | "failed" | "needs-decision" | "progress" | "waiting" | undefined;
                waitingFor?: string | undefined;
                waitingOn?: string[] | undefined;
                minutes?: number | undefined;
                waitOver?: boolean | undefined;
                artifacts?: {
                    kind: "after" | "before" | "file" | "measurement" | "screenshot" | "test";
                    label: string;
                    pair?: string | undefined;
                    id: string;
                    name: string;
                    size: number;
                    mime: "application/octet-stream" | "image/jpeg" | "image/png" | "image/webp" | "text/plain";
                }[] | undefined;
            } | undefined;
            updates?: {
                summary: string;
                evidence: string[];
                knowledge: string[];
                tasks: {
                    key: string;
                    brief: string;
                    authority?: string | undefined;
                    role: string;
                    dependsOn: string[];
                    dependencyConditions?: Record<string, "accepted" | "pass" | "result"> | undefined;
                    title?: string | undefined;
                    worker?: string | undefined;
                    resources: string[];
                    acceptance?: string | undefined;
                    requireAcceptance?: boolean | undefined;
                    phases?: {
                        name: string;
                        brief: string;
                        resources: string[];
                    }[] | undefined;
                    verifies?: string | undefined;
                    maxRework?: number | undefined;
                    followUp?: {
                        squadId: string;
                        key: string;
                        attempt: number;
                        findingId: string;
                    } | undefined;
                }[];
                question?: string | undefined;
                target?: string | undefined;
                outcome?: "blocked" | "fail" | "partial" | "pass" | "ready" | undefined;
                findings?: {
                    id: string;
                    title: string;
                    detail: string;
                }[] | undefined;
                state?: "done" | "failed" | "needs-decision" | "progress" | "waiting" | undefined;
                waitingFor?: string | undefined;
                waitingOn?: string[] | undefined;
                minutes?: number | undefined;
                waitOver?: boolean | undefined;
                artifacts?: {
                    kind: "after" | "before" | "file" | "measurement" | "screenshot" | "test";
                    label: string;
                    pair?: string | undefined;
                    id: string;
                    name: string;
                    size: number;
                    mime: "application/octet-stream" | "image/jpeg" | "image/png" | "image/webp" | "text/plain";
                }[] | undefined;
            }[] | undefined;
            lastReply?: string | undefined;
        }[];
    }[];
    truncated: boolean;
    read: string | undefined;
};
export {};
