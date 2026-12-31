import { z } from 'zod';
import type { AgentOptions, WorkflowInput, WorkflowRuntimeOptions } from '../contracts.js';
import type { WorkflowRun } from '../store.js';
export declare const roundSchema: z.ZodObject<{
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
}, z.core.$strip>;
type Round = z.infer<typeof roundSchema>;
export declare const readRound: (value: WorkflowInput['roundPlan'], limit: number) => Round;
export declare const roundBudget: (round: Round) => number;
export declare const roundDescription: (round: Round) => string;
export declare const checkRoundCall: (round: Round, options: AgentOptions) => void;
export declare const createRoundQueue: (run: WorkflowRun, persist: (run: WorkflowRun) => Promise<void>) => {
    next: (index: number) => Promise<string | null>;
    advance: (raw: WorkflowInput['args'], post: WorkflowRuntimeOptions['postSynthetic'], now: number) => Promise<{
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
    }>;
};
export {};
