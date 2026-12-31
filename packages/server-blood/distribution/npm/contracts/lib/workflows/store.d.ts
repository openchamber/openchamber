import { z } from 'zod';
import type fs from 'node:fs/promises';
import type pathModule from 'node:path';
declare const FILE_VERSION = 2;
declare const agentSchema: z.ZodObject<{
    key: z.ZodString;
    label: z.ZodString;
    phase: z.ZodNullable<z.ZodString>;
    prompt: z.ZodString;
    agent: z.ZodOptional<z.ZodString>;
    model: z.ZodOptional<z.ZodString>;
    schema: z.ZodOptional<z.ZodUnknown>;
    callName: z.ZodOptional<z.ZodString>;
    sessionId: z.ZodOptional<z.ZodString>;
    afterIdleId: z.ZodOptional<z.ZodNullable<z.ZodString>>;
    turnAttempt: z.ZodOptional<z.ZodNumber>;
    submitted: z.ZodOptional<z.ZodObject<{
        value: z.ZodUnknown;
    }, z.core.$strip>>;
    node: z.ZodOptional<z.ZodObject<{
        nodeId: z.ZodString;
        name: z.ZodString;
        directory: z.ZodString;
    }, z.core.$strip>>;
    chosenByAuto: z.ZodOptional<z.ZodLiteral<true>>;
    delivered: z.ZodOptional<z.ZodObject<{
        turn: z.ZodString;
        outcome: z.ZodObject<{
            state: z.ZodEnum<{
                cancelled: "cancelled";
                completed: "completed";
                error: "error";
            }>;
            text: z.ZodString;
            errorMessage: z.ZodString;
            answer: z.ZodOptional<z.ZodObject<{
                value: z.ZodUnknown;
            }, z.core.$strip>>;
        }, z.core.$strip>;
        usage: z.ZodNullable<z.ZodObject<{
            model: z.ZodNullable<z.ZodString>;
            usage: z.ZodObject<{
                cost: z.ZodNumber;
                input: z.ZodNumber;
                output: z.ZodNumber;
                reasoning: z.ZodNumber;
                cacheRead: z.ZodNumber;
                cacheWrite: z.ZodNumber;
            }, z.core.$strip>;
        }, z.core.$strip>>;
    }, z.core.$strip>>;
    modelUsed: z.ZodOptional<z.ZodString>;
    usage: z.ZodOptional<z.ZodObject<{
        cost: z.ZodNumber;
        input: z.ZodNumber;
        output: z.ZodNumber;
        reasoning: z.ZodNumber;
        cacheRead: z.ZodNumber;
        cacheWrite: z.ZodNumber;
    }, z.core.$strip>>;
    state: z.ZodEnum<{
        completed: "completed";
        failed: "failed";
        queued: "queued";
        running: "running";
        stopped: "stopped";
    }>;
    replayed: z.ZodOptional<z.ZodBoolean>;
    startedAt: z.ZodOptional<z.ZodNumber>;
    endedAt: z.ZodOptional<z.ZodNumber>;
    result: z.ZodOptional<z.ZodUnknown>;
    error: z.ZodOptional<z.ZodString>;
}, z.core.$strip>;
declare const stepSchema: z.ZodObject<{
    key: z.ZodString;
    name: z.ZodString;
    phase: z.ZodNullable<z.ZodString>;
    state: z.ZodEnum<{
        completed: "completed";
        failed: "failed";
    }>;
    replayed: z.ZodOptional<z.ZodBoolean>;
    startedAt: z.ZodNumber;
    endedAt: z.ZodNumber;
    result: z.ZodOptional<z.ZodUnknown>;
    error: z.ZodOptional<z.ZodString>;
}, z.core.$strip>;
declare const questionSchema: z.ZodObject<{
    key: z.ZodString;
    question: z.ZodString;
    choices: z.ZodNullable<z.ZodArray<z.ZodString>>;
    phase: z.ZodNullable<z.ZodString>;
    replayed: z.ZodOptional<z.ZodBoolean>;
    askedAt: z.ZodNumber;
    answeredAt: z.ZodOptional<z.ZodNumber>;
    answer: z.ZodOptional<z.ZodObject<{
        choice: z.ZodNullable<z.ZodString>;
        note: z.ZodString;
    }, z.core.$strip>>;
}, z.core.$strip>;
declare const currentRunSchema: z.ZodObject<{
    id: z.ZodString;
    parentSessionId: z.ZodNullable<z.ZodString>;
    directory: z.ZodString;
    name: z.ZodString;
    description: z.ZodString;
    phases: z.ZodArray<z.ZodString>;
    script: z.ZodString;
    args: z.ZodOptional<z.ZodUnknown>;
    attempt: z.ZodNumber;
    agentsStarted: z.ZodOptional<z.ZodNumber>;
    createdAt: z.ZodNumber;
    startedAt: z.ZodOptional<z.ZodNumber>;
    endedAt: z.ZodOptional<z.ZodNumber>;
    ownerPid: z.ZodOptional<z.ZodNumber>;
    ownerStartedAt: z.ZodOptional<z.ZodString>;
    currentPhase: z.ZodNullable<z.ZodString>;
    agents: z.ZodArray<z.ZodObject<{
        key: z.ZodString;
        label: z.ZodString;
        phase: z.ZodNullable<z.ZodString>;
        prompt: z.ZodString;
        agent: z.ZodOptional<z.ZodString>;
        model: z.ZodOptional<z.ZodString>;
        schema: z.ZodOptional<z.ZodUnknown>;
        callName: z.ZodOptional<z.ZodString>;
        sessionId: z.ZodOptional<z.ZodString>;
        afterIdleId: z.ZodOptional<z.ZodNullable<z.ZodString>>;
        turnAttempt: z.ZodOptional<z.ZodNumber>;
        submitted: z.ZodOptional<z.ZodObject<{
            value: z.ZodUnknown;
        }, z.core.$strip>>;
        node: z.ZodOptional<z.ZodObject<{
            nodeId: z.ZodString;
            name: z.ZodString;
            directory: z.ZodString;
        }, z.core.$strip>>;
        chosenByAuto: z.ZodOptional<z.ZodLiteral<true>>;
        delivered: z.ZodOptional<z.ZodObject<{
            turn: z.ZodString;
            outcome: z.ZodObject<{
                state: z.ZodEnum<{
                    cancelled: "cancelled";
                    completed: "completed";
                    error: "error";
                }>;
                text: z.ZodString;
                errorMessage: z.ZodString;
                answer: z.ZodOptional<z.ZodObject<{
                    value: z.ZodUnknown;
                }, z.core.$strip>>;
            }, z.core.$strip>;
            usage: z.ZodNullable<z.ZodObject<{
                model: z.ZodNullable<z.ZodString>;
                usage: z.ZodObject<{
                    cost: z.ZodNumber;
                    input: z.ZodNumber;
                    output: z.ZodNumber;
                    reasoning: z.ZodNumber;
                    cacheRead: z.ZodNumber;
                    cacheWrite: z.ZodNumber;
                }, z.core.$strip>;
            }, z.core.$strip>>;
        }, z.core.$strip>>;
        modelUsed: z.ZodOptional<z.ZodString>;
        usage: z.ZodOptional<z.ZodObject<{
            cost: z.ZodNumber;
            input: z.ZodNumber;
            output: z.ZodNumber;
            reasoning: z.ZodNumber;
            cacheRead: z.ZodNumber;
            cacheWrite: z.ZodNumber;
        }, z.core.$strip>>;
        state: z.ZodEnum<{
            completed: "completed";
            failed: "failed";
            queued: "queued";
            running: "running";
            stopped: "stopped";
        }>;
        replayed: z.ZodOptional<z.ZodBoolean>;
        startedAt: z.ZodOptional<z.ZodNumber>;
        endedAt: z.ZodOptional<z.ZodNumber>;
        result: z.ZodOptional<z.ZodUnknown>;
        error: z.ZodOptional<z.ZodString>;
    }, z.core.$strip>>;
    logs: z.ZodArray<z.ZodObject<{
        at: z.ZodNumber;
        message: z.ZodString;
    }, z.core.$strip>>;
    result: z.ZodOptional<z.ZodUnknown>;
    error: z.ZodOptional<z.ZodString>;
    report: z.ZodOptional<z.ZodObject<{
        messageId: z.ZodString;
        delivered: z.ZodBoolean;
        resume: z.ZodBoolean;
    }, z.core.$strip>>;
    round: z.ZodOptional<z.ZodObject<{
        plan: z.ZodArray<z.ZodUnion<readonly [z.ZodObject<{
            lane: z.ZodEnum<{
                edit: "edit";
                light: "light";
            }>;
            agent: z.ZodString;
            model: z.ZodString;
            keys: z.ZodArray<z.ZodString>;
        }, z.core.$strict>, z.ZodObject<{
            parts: z.ZodArray<z.ZodObject<{
                lane: z.ZodEnum<{
                    edit: "edit";
                    light: "light";
                }>;
                agent: z.ZodString;
                model: z.ZodString;
                keys: z.ZodArray<z.ZodString>;
            }, z.core.$strict>>;
        }, z.core.$strict>]>>;
        released: z.ZodArray<z.ZodString>;
        closed: z.ZodBoolean;
        outcomes: z.ZodOptional<z.ZodArray<z.ZodTuple<[z.ZodNumber, z.ZodEnum<{
            blocked: "blocked";
            close: "close";
            decision: "decision";
            decline: "decline";
            deferred: "deferred";
            draft: "draft";
            evidence: "evidence";
            merge: "merge";
            merged: "merged";
            push: "push";
            red: "red";
            skip: "skip";
            unfinished: "unfinished";
            waiting: "waiting";
        }>], null>>>;
        notice: z.ZodOptional<z.ZodObject<{
            sequence: z.ZodNumber;
            id: z.ZodString;
            at: z.ZodNumber;
            delivered: z.ZodBoolean;
            jobs: z.ZodArray<z.ZodString>;
        }, z.core.$strip>>;
    }, z.core.$strip>>;
    version: z.ZodUnion<readonly [z.ZodLiteral<1>, z.ZodLiteral<2>]>;
    state: z.ZodEnum<{
        "awaiting-approval": "awaiting-approval";
        completed: "completed";
        declined: "declined";
        failed: "failed";
        running: "running";
        stopped: "stopped";
        waiting: "waiting";
    }>;
    steps: z.ZodArray<z.ZodObject<{
        key: z.ZodString;
        name: z.ZodString;
        phase: z.ZodNullable<z.ZodString>;
        state: z.ZodEnum<{
            completed: "completed";
            failed: "failed";
        }>;
        replayed: z.ZodOptional<z.ZodBoolean>;
        startedAt: z.ZodNumber;
        endedAt: z.ZodNumber;
        result: z.ZodOptional<z.ZodUnknown>;
        error: z.ZodOptional<z.ZodString>;
    }, z.core.$strip>>;
    questions: z.ZodArray<z.ZodObject<{
        key: z.ZodString;
        question: z.ZodString;
        choices: z.ZodNullable<z.ZodArray<z.ZodString>>;
        phase: z.ZodNullable<z.ZodString>;
        replayed: z.ZodOptional<z.ZodBoolean>;
        askedAt: z.ZodNumber;
        answeredAt: z.ZodOptional<z.ZodNumber>;
        answer: z.ZodOptional<z.ZodObject<{
            choice: z.ZodNullable<z.ZodString>;
            note: z.ZodString;
        }, z.core.$strip>>;
    }, z.core.$strip>>;
    carried: z.ZodOptional<z.ZodObject<{
        agents: z.ZodArray<z.ZodObject<{
            key: z.ZodString;
            label: z.ZodString;
            phase: z.ZodNullable<z.ZodString>;
            prompt: z.ZodString;
            agent: z.ZodOptional<z.ZodString>;
            model: z.ZodOptional<z.ZodString>;
            schema: z.ZodOptional<z.ZodUnknown>;
            callName: z.ZodOptional<z.ZodString>;
            sessionId: z.ZodOptional<z.ZodString>;
            afterIdleId: z.ZodOptional<z.ZodNullable<z.ZodString>>;
            turnAttempt: z.ZodOptional<z.ZodNumber>;
            submitted: z.ZodOptional<z.ZodObject<{
                value: z.ZodUnknown;
            }, z.core.$strip>>;
            node: z.ZodOptional<z.ZodObject<{
                nodeId: z.ZodString;
                name: z.ZodString;
                directory: z.ZodString;
            }, z.core.$strip>>;
            chosenByAuto: z.ZodOptional<z.ZodLiteral<true>>;
            delivered: z.ZodOptional<z.ZodObject<{
                turn: z.ZodString;
                outcome: z.ZodObject<{
                    state: z.ZodEnum<{
                        cancelled: "cancelled";
                        completed: "completed";
                        error: "error";
                    }>;
                    text: z.ZodString;
                    errorMessage: z.ZodString;
                    answer: z.ZodOptional<z.ZodObject<{
                        value: z.ZodUnknown;
                    }, z.core.$strip>>;
                }, z.core.$strip>;
                usage: z.ZodNullable<z.ZodObject<{
                    model: z.ZodNullable<z.ZodString>;
                    usage: z.ZodObject<{
                        cost: z.ZodNumber;
                        input: z.ZodNumber;
                        output: z.ZodNumber;
                        reasoning: z.ZodNumber;
                        cacheRead: z.ZodNumber;
                        cacheWrite: z.ZodNumber;
                    }, z.core.$strip>;
                }, z.core.$strip>>;
            }, z.core.$strip>>;
            modelUsed: z.ZodOptional<z.ZodString>;
            usage: z.ZodOptional<z.ZodObject<{
                cost: z.ZodNumber;
                input: z.ZodNumber;
                output: z.ZodNumber;
                reasoning: z.ZodNumber;
                cacheRead: z.ZodNumber;
                cacheWrite: z.ZodNumber;
            }, z.core.$strip>>;
            state: z.ZodEnum<{
                completed: "completed";
                failed: "failed";
                queued: "queued";
                running: "running";
                stopped: "stopped";
            }>;
            replayed: z.ZodOptional<z.ZodBoolean>;
            startedAt: z.ZodOptional<z.ZodNumber>;
            endedAt: z.ZodOptional<z.ZodNumber>;
            result: z.ZodOptional<z.ZodUnknown>;
            error: z.ZodOptional<z.ZodString>;
        }, z.core.$strip>>;
        steps: z.ZodArray<z.ZodObject<{
            key: z.ZodString;
            name: z.ZodString;
            phase: z.ZodNullable<z.ZodString>;
            state: z.ZodEnum<{
                completed: "completed";
                failed: "failed";
            }>;
            replayed: z.ZodOptional<z.ZodBoolean>;
            startedAt: z.ZodNumber;
            endedAt: z.ZodNumber;
            result: z.ZodOptional<z.ZodUnknown>;
            error: z.ZodOptional<z.ZodString>;
        }, z.core.$strip>>;
        questions: z.ZodArray<z.ZodObject<{
            key: z.ZodString;
            question: z.ZodString;
            choices: z.ZodNullable<z.ZodArray<z.ZodString>>;
            phase: z.ZodNullable<z.ZodString>;
            replayed: z.ZodOptional<z.ZodBoolean>;
            askedAt: z.ZodNumber;
            answeredAt: z.ZodOptional<z.ZodNumber>;
            answer: z.ZodOptional<z.ZodObject<{
                choice: z.ZodNullable<z.ZodString>;
                note: z.ZodString;
            }, z.core.$strip>>;
        }, z.core.$strip>>;
    }, z.core.$strip>>;
    wakePending: z.ZodOptional<z.ZodBoolean>;
    origin: z.ZodOptional<z.ZodLiteral<"panel">>;
    trigger: z.ZodOptional<z.ZodObject<{
        key: z.ZodString;
        index: z.ZodNumber;
        kind: z.ZodEnum<{
            cron: "cron";
            event: "event";
            webhook: "webhook";
        }>;
    }, z.core.$strip>>;
    readOnly: z.ZodOptional<z.ZodLiteral<true>>;
    savedName: z.ZodOptional<z.ZodString>;
    inline: z.ZodOptional<z.ZodLiteral<true>>;
    fromTrigger: z.ZodOptional<z.ZodLiteral<true>>;
}, z.core.$strip>;
export type WorkflowRun = z.infer<typeof currentRunSchema>;
export type WorkflowAgent = z.infer<typeof agentSchema>;
export type WorkflowStep = z.infer<typeof stepSchema>;
export type WorkflowQuestion = z.infer<typeof questionSchema>;
export interface WorkflowRunStore {
    version: typeof FILE_VERSION;
    load: () => Promise<void>;
    save: (run: WorkflowRun) => Promise<Array<Pick<WorkflowRun, 'id' | 'parentSessionId'>>>;
    get: (id: string) => Promise<WorkflowRun | null>;
    list: () => Promise<WorkflowRun[]>;
    remove: (id: string) => Promise<boolean>;
    flush: () => Promise<void>;
    saveState: (id: string, state: Uint8Array) => Promise<void>;
    takeState: (id: string) => Promise<Uint8Array | null>;
    removeState: (id: string) => Promise<void>;
}
interface WorkflowRunStoreOptions {
    fsPromises: Pick<typeof fs, 'readdir' | 'readFile' | 'rename' | 'mkdir' | 'writeFile' | 'rm'>;
    path: Pick<typeof pathModule, 'join'>;
    dataDir: string;
    now?: () => number;
    lighten?: ((run: WorkflowRun) => WorkflowRun) | null;
    finishedPerWorkflow?: number;
}
export declare const isWorkflowRunId: (value: string) => boolean;
export declare const createWorkflowRunStore: ({ fsPromises, path, dataDir, now, lighten, finishedPerWorkflow }: WorkflowRunStoreOptions) => WorkflowRunStore;
export {};
