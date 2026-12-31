import type { createSavedWorkflows } from '../saved.js';
import type { TriggeredStart } from '../contracts.js';
import type { TriggerArgs, TriggerDetails } from './meta.js';
import type { TriggerStore } from './store.js';
export declare const isWorkflowTriggerOwner: (sessionID: string) => boolean;
export declare const MAX_QUEUED_WEBHOOK_EVENTS = 20;
type TriggerApproval = 'off' | 'on' | 'outdated';
export interface TriggerWake {
    description: string;
    metadata: object;
}
export interface TriggerEvents {
    stopRestored: (owners: Set<string>) => Promise<void>;
    has: (owner: string, source: string) => Promise<boolean>;
    start: (owner: string, input: {
        directory: string;
        source: string;
        args: TriggerArgs;
    }) => Promise<void>;
    stop: (owner: string, source: string) => Promise<void>;
}
export interface WebhookPayloads {
    expand: (payload: TriggerDetails) => Promise<TriggerDetails>;
    release: (payload: TriggerDetails) => Promise<void>;
}
export type WebhookFire = {
    outcome: 'started';
    runId: string;
} | {
    outcome: 'queued';
    waiting: number;
} | {
    outcome: 'full' | 'off' | 'outdated' | 'disabled' | 'failed';
    reason: string;
};
interface TriggersOptions {
    store: TriggerStore;
    webhookPayloads?: WebhookPayloads;
    webhooksBlocked?: () => boolean;
    webhooksForcedReadOnly?: () => boolean;
    saved: ReturnType<typeof createSavedWorkflows>;
    startRun: (input: TriggeredStart) => Promise<{
        runId: string;
    }>;
    openRuns: (key: string) => Promise<number>;
    isEnabled: () => Promise<boolean>;
    startupReady?: () => boolean;
    openCodeReady?: () => boolean;
    events: TriggerEvents;
}
export declare const createWorkflowTriggers: ({ store, webhookPayloads, webhooksBlocked, webhooksForcedReadOnly, saved, startRun, openRuns, isEnabled, startupReady, openCodeReady, events, }: TriggersOptions) => {
    start: () => Promise<void>;
    stop: () => void;
    describe: (directory: string) => Promise<{
        name: string;
        approval: TriggerApproval;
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
    receiveWake: (owner: string, wake: TriggerWake, deliveryKey: string) => Promise<boolean>;
    receiveCompletion: (owner: string) => Promise<void>;
    fireWebhook: (key: string, payload: TriggerDetails, verifiedFingerprint: string) => Promise<WebhookFire>;
    drain: (key: string) => Promise<void>;
    drainAll: () => Promise<void>;
    flush: () => Promise<void>;
};
export {};
