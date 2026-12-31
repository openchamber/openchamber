import type fs from 'node:fs/promises';
import type pathModule from 'node:path';
import { z } from 'zod';
declare const lastFireSchema: z.ZodObject<{
    at: z.ZodNumber;
    index: z.ZodNumber;
    outcome: z.ZodEnum<{
        failed: "failed";
        queued: "queued";
        skipped: "skipped";
        started: "started";
    }>;
    runId: z.ZodOptional<z.ZodString>;
    reason: z.ZodOptional<z.ZodString>;
}, z.core.$strip>;
declare const entrySchema: z.ZodObject<{
    key: z.ZodString;
    directory: z.ZodString;
    name: z.ZodString;
    approved: z.ZodNullable<z.ZodString>;
    lastFire: z.ZodOptional<z.ZodObject<{
        at: z.ZodNumber;
        index: z.ZodNumber;
        outcome: z.ZodEnum<{
            failed: "failed";
            queued: "queued";
            skipped: "skipped";
            started: "started";
        }>;
        runId: z.ZodOptional<z.ZodString>;
        reason: z.ZodOptional<z.ZodString>;
    }, z.core.$strip>>;
    queue: z.ZodDefault<z.ZodArray<z.ZodObject<{
        id: z.ZodDefault<z.ZodString>;
        fingerprint: z.ZodDefault<z.ZodString>;
        index: z.ZodNumber;
        payload: z.ZodRecord<z.ZodString, z.ZodJSONSchema>;
        at: z.ZodNumber;
    }, z.core.$strip>>>;
}, z.core.$strip>;
export type TriggerEntry = z.infer<typeof entrySchema>;
export type TriggerFire = z.infer<typeof lastFireSchema>;
export declare const triggerKeyOf: (directory: string, name: string) => string;
export declare const createTriggerStore: ({ fsPromises, path, dataDir, now }: {
    fsPromises: Pick<typeof fs, 'readFile' | 'writeFile' | 'rename' | 'mkdir' | 'readdir' | 'rm'>;
    path: Pick<typeof pathModule, 'join'>;
    dataDir: string;
    now?: () => number;
}) => {
    update: (fallback: TriggerEntry, change: (entry: TriggerEntry) => void) => Promise<{
        key: string;
        directory: string;
        name: string;
        approved: string | null;
        lastFire?: {
            at: number;
            index: number;
            outcome: "failed" | "queued" | "skipped" | "started";
            runId?: string | undefined;
            reason?: string | undefined;
        } | undefined;
        queue: {
            id: string;
            fingerprint: string;
            index: number;
            payload: Record<string, z.JSONType>;
            at: number;
        }[];
    }>;
    get: (key: string) => Promise<{
        key: string;
        directory: string;
        name: string;
        approved: string | null;
        lastFire?: {
            at: number;
            index: number;
            outcome: "failed" | "queued" | "skipped" | "started";
            runId?: string | undefined;
            reason?: string | undefined;
        } | undefined;
        queue: {
            id: string;
            fingerprint: string;
            index: number;
            payload: Record<string, z.JSONType>;
            at: number;
        }[];
    } | null>;
    list: () => Promise<{
        key: string;
        directory: string;
        name: string;
        approved: string | null;
        lastFire?: {
            at: number;
            index: number;
            outcome: "failed" | "queued" | "skipped" | "started";
            runId?: string | undefined;
            reason?: string | undefined;
        } | undefined;
        queue: {
            id: string;
            fingerprint: string;
            index: number;
            payload: Record<string, z.JSONType>;
            at: number;
        }[];
    }[]>;
    claim: (slot: string, occurrence: string) => Promise<boolean>;
    unclaim: (slot: string, occurrence: string) => Promise<void>;
};
export type TriggerStore = ReturnType<typeof createTriggerStore>;
export {};
