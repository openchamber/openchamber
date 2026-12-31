import { z } from 'zod';
import type { JsonValue } from '../shared/json-values.js';
import { createInput, type Item, type Pool, type Task, type Usage, type Report } from './contracts.js';
import type { latest } from './knowledge.js';
export declare function taskTotals({ tasks }: Pool): {
    startedAt: number | undefined;
    tokens: number;
    issues: number;
    updatedAt: number;
};
export declare function projection(pool: Pool): {
    startedAt: number | undefined;
    tokens: number;
    issues: number;
    updatedAt: number;
    poolId: string;
    goal: string;
    state: "done" | "paused" | "running" | "stopped" | "stopping";
    revision: number;
    title: string | undefined;
    closedAt: number | undefined;
    outcome: "blocked" | "fail" | "partial" | "pass" | "ready" | undefined;
    summary: string | undefined;
    followUps: {
        key: string;
        title: string | undefined;
        followUp: {
            squadId: string;
            key: string;
            attempt: number;
            findingId: string;
        };
    }[];
    accepted: number;
    total: number;
    done: number;
    running: number;
    queued: number;
    blocked: number;
    questions: {
        key: string;
        question: string;
    }[];
};
export declare function dependenciesFor(pool: Pool, item: Item): string[];
export declare function dependencyMet(pool: Pool, item: Item, key: string): boolean;
export declare function resourcesFor(item: Item): string[];
export declare function enqueue(pool: Pool, tasks: Task[], source?: string): void;
export declare function create(owner: string, directory: string, raw: z.input<typeof createInput>): Pool;
export declare function remember(pool: Pool, values: string[], task?: Item): void;
export declare function mutate(pool: Pool, action: string, raw: JsonValue | undefined, extraCorrection?: boolean): void;
export interface Holder {
    poolId: string;
    key?: string | undefined;
}
export type Held = ReadonlyMap<string, Holder>;
export declare function heldResources(plans: {
    id: string;
    workers: {
        key?: string | undefined;
        resources: string[];
    }[];
}[]): Map<string, Holder>;
export type Blocker = {
    reason: 'paused';
} | {
    reason: 'squad-limit';
    running: number;
    limit: number;
} | {
    reason: 'role-limit';
    role: string;
    running: number;
    limit: number;
} | {
    reason: 'worker';
    worker: string;
    key: string;
} | {
    reason: 'dependency';
    key: string;
    state: Item['state'] | 'missing';
} | {
    reason: 'resource';
    name: string;
    squadId: string;
    key?: string | undefined;
};
export declare function blockers(pool: Pool, item: Item, held: Held): Blocker[];
export declare function eligibleTasks(pool: Pool, held: Held, candidate?: Item): Generator<{
    item: {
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
        messageDepth?: number | undefined;
        replyTo?: string | undefined;
        replyAttempt?: number | undefined;
        state: "blocked" | "cancelled" | "done" | "queued" | "running";
        attempt?: {
            requestedHelp?: true | undefined;
            fence: string;
            profile: {
                name: string;
                model: string;
                worker?: string | undefined;
                target?: {
                    kind: "local";
                } | {
                    kind: "auto";
                } | {
                    kind: "node";
                    node: string;
                } | undefined;
                instructions?: string | undefined;
                limit?: number | undefined;
            };
            prompt: string;
            sessionId?: string | undefined;
            placed?: {
                nodeId: string;
                directory: string;
                name: string;
            } | undefined;
            worker?: string | undefined;
            afterIdleId?: string | undefined;
            baseline?: {
                tokens: number;
                cost: number;
                missing: boolean;
            } | undefined;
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
            reportRequired?: boolean | undefined;
            reportIds?: string[] | undefined;
            admitted: boolean;
            knowledgeAfter?: number | undefined;
            delivered?: {
                turn: string;
                outcome: {
                    state: "cancelled" | "completed" | "error";
                    text: string;
                    errorMessage: string;
                    idleId?: string | undefined;
                    context?: string | undefined;
                };
                usage?: {
                    cost: number;
                    input: number;
                    output: number;
                    reasoning: number;
                    cacheRead: number;
                    cacheWrite: number;
                } | null | undefined;
            } | undefined;
            claimedAt?: number | undefined;
            progressAt?: number | undefined;
            waitSince?: number | undefined;
            lastOutputAt?: number | undefined;
            stallAt?: number | undefined;
            stalls?: number | undefined;
            resolution?: {
                decision: "cancel" | "close" | "finish" | "retry";
                reason: string;
            } | undefined;
        } | undefined;
        question?: string | undefined;
        answer?: string | undefined;
        summary?: string | undefined;
        evidence?: string[] | undefined;
        source?: string | undefined;
        machine?: {
            nodeId: string;
            name: string;
        } | null | undefined;
        sessionId?: string | undefined;
        model?: string | undefined;
        attempts: number;
        queuedAt?: number | undefined;
        startedAt?: number | undefined;
        finishedAt?: number | undefined;
        spent?: {
            tokens: number;
            cost: number;
            missing: boolean;
        } | undefined;
        accepted?: boolean | undefined;
        closed?: string | undefined;
        outcome?: "blocked" | "fail" | "partial" | "pass" | "ready" | undefined;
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
        phaseIndex?: number | undefined;
        reworks?: number | undefined;
        escalated?: boolean | undefined;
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
    };
    profile: {
        name: string;
        model: string;
        worker?: string | undefined;
        target?: {
            kind: "local";
        } | {
            kind: "auto";
        } | {
            kind: "node";
            node: string;
        } | undefined;
        instructions?: string | undefined;
        limit?: number | undefined;
    };
}, void, unknown>;
export declare function claim(pool: Pool, held: Held, recent?: () => ReturnType<typeof latest>, candidate?: Item): {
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
    messageDepth?: number | undefined;
    replyTo?: string | undefined;
    replyAttempt?: number | undefined;
    state: "blocked" | "cancelled" | "done" | "queued" | "running";
    attempt?: {
        requestedHelp?: true | undefined;
        fence: string;
        profile: {
            name: string;
            model: string;
            worker?: string | undefined;
            target?: {
                kind: "local";
            } | {
                kind: "auto";
            } | {
                kind: "node";
                node: string;
            } | undefined;
            instructions?: string | undefined;
            limit?: number | undefined;
        };
        prompt: string;
        sessionId?: string | undefined;
        placed?: {
            nodeId: string;
            directory: string;
            name: string;
        } | undefined;
        worker?: string | undefined;
        afterIdleId?: string | undefined;
        baseline?: {
            tokens: number;
            cost: number;
            missing: boolean;
        } | undefined;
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
        reportRequired?: boolean | undefined;
        reportIds?: string[] | undefined;
        admitted: boolean;
        knowledgeAfter?: number | undefined;
        delivered?: {
            turn: string;
            outcome: {
                state: "cancelled" | "completed" | "error";
                text: string;
                errorMessage: string;
                idleId?: string | undefined;
                context?: string | undefined;
            };
            usage?: {
                cost: number;
                input: number;
                output: number;
                reasoning: number;
                cacheRead: number;
                cacheWrite: number;
            } | null | undefined;
        } | undefined;
        claimedAt?: number | undefined;
        progressAt?: number | undefined;
        waitSince?: number | undefined;
        lastOutputAt?: number | undefined;
        stallAt?: number | undefined;
        stalls?: number | undefined;
        resolution?: {
            decision: "cancel" | "close" | "finish" | "retry";
            reason: string;
        } | undefined;
    } | undefined;
    question?: string | undefined;
    answer?: string | undefined;
    summary?: string | undefined;
    evidence?: string[] | undefined;
    source?: string | undefined;
    machine?: {
        nodeId: string;
        name: string;
    } | null | undefined;
    sessionId?: string | undefined;
    model?: string | undefined;
    attempts: number;
    queuedAt?: number | undefined;
    startedAt?: number | undefined;
    finishedAt?: number | undefined;
    spent?: {
        tokens: number;
        cost: number;
        missing: boolean;
    } | undefined;
    accepted?: boolean | undefined;
    closed?: string | undefined;
    outcome?: "blocked" | "fail" | "partial" | "pass" | "ready" | undefined;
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
    phaseIndex?: number | undefined;
    reworks?: number | undefined;
    escalated?: boolean | undefined;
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
} | undefined;
export declare function validateReport(item: Item, result: Report): void;
export declare function settle(pool: Pool, item: Item, text: string, failure?: string, usage?: Usage | null, idleId?: string, context?: string): void;
