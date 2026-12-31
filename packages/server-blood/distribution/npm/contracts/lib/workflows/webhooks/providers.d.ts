import { z } from 'zod';
export declare const WEBHOOK_PROVIDERS: readonly ['github', 'gitlab', 'linear', 'sentry', 'stripe', 'standard', 'generic'];
export type WebhookProvider = (typeof WEBHOOK_PROVIDERS)[number];
export interface InboundDelivery {
    headers: Record<string, string>;
    body: Buffer;
    receivedAt: number;
}
export interface DeliveryFacts {
    event: string | null;
    action: string | null;
    deliveryId: string | null;
    ping: boolean;
}
export declare const SIGNATURE_WINDOW_MS: number;
declare const jsonSchema: z.ZodJSONSchema;
declare const jsonRecordSchema: z.ZodRecord<z.ZodString, z.ZodJSONSchema>;
type JsonValue = z.output<typeof jsonSchema>;
export type JsonRecord = z.output<typeof jsonRecordSchema>;
export declare const parseJsonBody: ({ body, headers }: Pick<InboundDelivery, 'body' | 'headers'>) => JsonRecord | null;
export declare const generatesSecret: (provider: WebhookProvider) => boolean;
export declare const needsSecret: (provider: WebhookProvider) => provider is "github" | "gitlab" | "linear" | "sentry" | "standard" | "stripe";
export declare const newWebhookSecret: () => string;
export declare const verifyDelivery: (provider: WebhookProvider, secret: string | null, delivery: InboundDelivery, json: JsonRecord | null, now: number) => "Linear-Signature does not match the secret" | "No secret is set for this webhook yet: paste the one the service shows into the Workflows panel" | "Sentry-Hook-Signature does not match the secret" | "Sentry-Hook-Timestamp is more than 5 minutes off" | "Stripe-Signature does not match the secret" | "The Stripe-Signature timestamp is more than 5 minutes off" | "The request has no Linear-Signature header" | "The request has no Sentry-Hook-Signature header" | "The request has no Stripe-Signature header with t and v1" | "The request has no X-Gitlab-Token header" | "The request has no X-Hub-Signature-256 header" | "The request lacks webhook-id, webhook-timestamp or a v1 webhook-signature" | "X-Gitlab-Token does not match the secret" | "X-Hub-Signature-256 does not match the secret" | "webhook-signature does not match the secret" | "webhook-timestamp is more than 5 minutes off" | "webhookTimestamp is missing or more than 5 minutes off" | null;
export declare const deliveryFacts: (provider: WebhookProvider, delivery: InboundDelivery, json: JsonRecord | null, deliveryHeader: string | undefined) => DeliveryFacts;
export declare const matchesEvents: (events: string[] | undefined, { event, action }: DeliveryFacts) => boolean;
export declare const scriptHeaders: (headers: Record<string, string>) => {
    [k: string]: string;
};
export declare const scriptBody: (delivery: InboundDelivery, json: JsonRecord | null) => JsonValue;
export {};
