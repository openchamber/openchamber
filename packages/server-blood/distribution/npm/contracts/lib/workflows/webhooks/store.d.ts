import type fs from 'node:fs/promises';
import type pathModule from 'node:path';
import { z } from 'zod';
export declare const MAX_LOG = 20;
export declare const DEDUP_WINDOW_MS: number;
export declare const WEBHOOK_OUTCOMES: readonly ['started', 'queued', 'ping', 'duplicate', 'filtered', 'refused', 'too-large', 'rate-limited', 'full', 'outdated', 'off', 'failed', 'expired'];
declare const logSchema: z.ZodObject<{
    at: z.ZodNumber;
    outcome: z.ZodEnum<{
        duplicate: "duplicate";
        expired: "expired";
        failed: "failed";
        filtered: "filtered";
        full: "full";
        off: "off";
        outdated: "outdated";
        ping: "ping";
        queued: "queued";
        "rate-limited": "rate-limited";
        refused: "refused";
        started: "started";
        "too-large": "too-large";
    }>;
    via: z.ZodOptional<z.ZodEnum<{
        direct: "direct";
        relay: "relay";
    }>>;
    event: z.ZodOptional<z.ZodString>;
    deliveryId: z.ZodOptional<z.ZodString>;
    runId: z.ZodOptional<z.ZodString>;
    reason: z.ZodOptional<z.ZodString>;
}, z.core.$strip>;
declare const hookSchema: z.ZodObject<{
    key: z.ZodString;
    directory: z.ZodString;
    name: z.ZodString;
    id: z.ZodString;
    secret: z.ZodNullable<z.ZodString>;
    createdAt: z.ZodNumber;
    log: z.ZodDefault<z.ZodArray<z.ZodObject<{
        at: z.ZodNumber;
        outcome: z.ZodEnum<{
            duplicate: "duplicate";
            expired: "expired";
            failed: "failed";
            filtered: "filtered";
            full: "full";
            off: "off";
            outdated: "outdated";
            ping: "ping";
            queued: "queued";
            "rate-limited": "rate-limited";
            refused: "refused";
            started: "started";
            "too-large": "too-large";
        }>;
        via: z.ZodOptional<z.ZodEnum<{
            direct: "direct";
            relay: "relay";
        }>>;
        event: z.ZodOptional<z.ZodString>;
        deliveryId: z.ZodOptional<z.ZodString>;
        runId: z.ZodOptional<z.ZodString>;
        reason: z.ZodOptional<z.ZodString>;
    }, z.core.$strip>>>;
    seen: z.ZodDefault<z.ZodRecord<z.ZodString, z.ZodNumber>>;
    github: z.ZodOptional<z.ZodObject<{
        owner: z.ZodString;
        repo: z.ZodString;
        host: z.ZodString;
        hookId: z.ZodNumber;
    }, z.core.$strip>>;
}, z.core.$strip>;
declare const eventFileSchema: z.ZodObject<{
    kind: z.ZodLiteral<"webhook">;
    provider: z.ZodString;
    event: z.ZodNullable<z.ZodString>;
    action: z.ZodNullable<z.ZodString>;
    deliveryId: z.ZodNullable<z.ZodString>;
    receivedAt: z.ZodString;
    via: z.ZodEnum<{
        direct: "direct";
        relay: "relay";
    }>;
    headers: z.ZodRecord<z.ZodString, z.ZodString>;
    body: z.ZodJSONSchema;
}, z.core.$strip>;
export type WebhookEventFile = z.infer<typeof eventFileSchema>;
export type WebhookRecord = z.infer<typeof hookSchema>;
export type WebhookLogEntry = z.infer<typeof logSchema>;
export declare const createWebhookStore: ({ fsPromises, path, dataDir, now }: {
    fsPromises: Pick<typeof fs, 'readFile' | 'writeFile' | 'rename' | 'mkdir' | 'readdir' | 'rm'>;
    path: Pick<typeof pathModule, 'join'>;
    dataDir: string;
    now?: () => number;
}) => {
    update: <T>(key: string, change: (hook: WebhookRecord | null) => {
        hook?: WebhookRecord;
        result: T;
    }) => Promise<T>;
    list: () => Promise<{
        key: string;
        directory: string;
        name: string;
        id: string;
        secret: string | null;
        createdAt: number;
        log: {
            at: number;
            outcome: "duplicate" | "expired" | "failed" | "filtered" | "full" | "off" | "outdated" | "ping" | "queued" | "rate-limited" | "refused" | "started" | "too-large";
            via?: "direct" | "relay" | undefined;
            event?: string | undefined;
            deliveryId?: string | undefined;
            runId?: string | undefined;
            reason?: string | undefined;
        }[];
        seen: Record<string, number>;
        github?: {
            owner: string;
            repo: string;
            host: string;
            hookId: number;
        } | undefined;
    }[]>;
    get: (key: string) => Promise<{
        key: string;
        directory: string;
        name: string;
        id: string;
        secret: string | null;
        createdAt: number;
        log: {
            at: number;
            outcome: "duplicate" | "expired" | "failed" | "filtered" | "full" | "off" | "outdated" | "ping" | "queued" | "rate-limited" | "refused" | "started" | "too-large";
            via?: "direct" | "relay" | undefined;
            event?: string | undefined;
            deliveryId?: string | undefined;
            runId?: string | undefined;
            reason?: string | undefined;
        }[];
        seen: Record<string, number>;
        github?: {
            owner: string;
            repo: string;
            host: string;
            hookId: number;
        } | undefined;
    } | null>;
    byId: (id: string) => Promise<{
        key: string;
        directory: string;
        name: string;
        id: string;
        secret: string | null;
        createdAt: number;
        log: {
            at: number;
            outcome: "duplicate" | "expired" | "failed" | "filtered" | "full" | "off" | "outdated" | "ping" | "queued" | "rate-limited" | "refused" | "started" | "too-large";
            via?: "direct" | "relay" | undefined;
            event?: string | undefined;
            deliveryId?: string | undefined;
            runId?: string | undefined;
            reason?: string | undefined;
        }[];
        seen: Record<string, number>;
        github?: {
            owner: string;
            repo: string;
            host: string;
            hookId: number;
        } | undefined;
    } | null>;
    writeEvent: (id: string, payload: WebhookEventFile) => Promise<void>;
    readEvent: (id: string) => Promise<{
        kind: "webhook";
        provider: string;
        event: string | null;
        action: string | null;
        deliveryId: string | null;
        receivedAt: string;
        via: "direct" | "relay";
        headers: Record<string, string>;
        body: z.JSONType;
    }>;
    removeEvent: (id: string) => Promise<void>;
    eventIds: () => Promise<string[]>;
};
export type WebhookStore = ReturnType<typeof createWebhookStore>;
export {};
