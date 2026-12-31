import type { createSavedWorkflows } from '../saved.js';
import type { TriggerDetails, WebhookTrigger } from '../triggers/meta.js';
import type { WebhookFire, WebhookPayloads } from '../triggers/runtime.js';
import type { TriggerStore } from '../triggers/store.js';
import type { InboundDelivery, JsonRecord } from './providers.js';
import type { HookRelayClient } from './relay-client.js';
import type { RelayPublicJwk } from '../../relay/key-store.js';
import type { WebhookStore } from './store.js';
export declare const MAX_WEBHOOK_BODY: number;
export declare const WEBHOOK_RATE_PER_MINUTE = 60;
export type WebhookVia = 'relay' | 'direct';
export interface WebhookAnswer {
    status: number;
    body: Record<string, string | number | boolean>;
    settled: boolean;
}
export interface GitHubHookParameters {
    owner: string;
    repo: string;
    hook_id?: number;
    name?: string;
    active: boolean;
    events: string[];
    config: {
        url: string;
        content_type: string;
        secret: string;
        insecure_ssl: string;
    };
}
export interface GitHubHooksClient {
    request: (route: string, parameters: GitHubHookParameters) => Promise<{
        data: {
            id?: number;
        };
    }>;
    owner: string;
    repo: string;
    host: string;
}
interface WebhooksOptions {
    store: WebhookStore;
    triggerStore: TriggerStore;
    saved: ReturnType<typeof createSavedWorkflows>;
    fireWebhook: (key: string, payload: TriggerDetails, fingerprint: string) => Promise<WebhookFire>;
    isEnabled: () => Promise<boolean>;
    isBlocked: () => boolean;
    forcesReadOnly?: () => boolean;
    isOwnReply?: (provider: WebhookTrigger['webhook'], json: JsonRecord | null) => boolean;
    relay: HookRelayClient;
    relayBase: () => Promise<string | null>;
    identity: () => Promise<{
        hostEncPubJwk: RelayPublicJwk;
        hostEncPrivateKey: CryptoKey;
    }>;
    github: (directory: string) => Promise<GitHubHooksClient>;
    now?: () => number;
    timers?: {
        setInterval: typeof setInterval;
        clearInterval: typeof clearInterval;
    };
}
export declare const createWorkflowWebhooks: ({ store, triggerStore, saved, fireWebhook, isEnabled, isBlocked, forcesReadOnly, isOwnReply, relay, relayBase, identity, github, now, timers, }: WebhooksOptions) => {
    accept: (hookId: string, delivery: InboundDelivery, via: WebhookVia, relayEventId?: string | null) => Promise<WebhookAnswer>;
    payloads: WebhookPayloads;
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
export type WorkflowWebhooks = ReturnType<typeof createWorkflowWebhooks>;
export {};
