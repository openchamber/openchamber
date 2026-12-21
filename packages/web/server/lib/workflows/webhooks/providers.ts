import crypto from 'node:crypto';

import { z } from 'zod';

export const WEBHOOK_PROVIDERS = ['github', 'gitlab', 'linear', 'sentry', 'stripe', 'standard', 'generic'] as const;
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

export const SIGNATURE_WINDOW_MS = 5 * 60_000;

const jsonSchema = z.json();
const jsonRecordSchema = z.record(z.string(), jsonSchema);
type JsonValue = z.output<typeof jsonSchema>;
export type JsonRecord = z.output<typeof jsonRecordSchema>;
const nonEmptySchema = z.string().min(1);
const text = (value: JsonValue | undefined) => nonEmptySchema.safeParse(value).data ?? null;

const parseJsonText = (raw: string): JsonValue | null => {
  try {
    return jsonSchema.safeParse(JSON.parse(raw)).data ?? null;
  } catch {
    return null;
  }
};

const FORM_CONTENT_TYPE = 'application/x-www-form-urlencoded';

export const parseJsonBody = ({ body, headers }: Pick<InboundDelivery, 'body' | 'headers'>): JsonRecord | null => {
  const raw = body.toString('utf8');
  const isForm = (headers['content-type'] ?? '').split(';')[0]?.trim().toLowerCase() === FORM_CONTENT_TYPE;
  const json = isForm ? new URLSearchParams(raw).get('payload') : raw;
  return json === null ? null : jsonRecordSchema.safeParse(parseJsonText(json)).data ?? null;
};

const hmacHex = (secret: string | Buffer, data: Buffer | string) => crypto.createHmac('sha256', secret).update(data).digest('hex');

const sameText = (a: string, b: string) => {
  const left = Buffer.from(a);
  const right = Buffer.from(b);
  return left.length === right.length && crypto.timingSafeEqual(left, right);
};

const fresh = (atMs: number, now: number) => Number.isFinite(atMs) && Math.abs(now - atMs) <= SIGNATURE_WINDOW_MS;

const withBody = (timestamp: string, body: Buffer, prefix: string) => Buffer.concat([Buffer.from(`${prefix}${timestamp}.`), body]);

interface ProviderRules {
  generatesSecret: boolean;
  verify: (secret: string, delivery: InboundDelivery, json: JsonRecord | null, now: number) => string | null;
  facts: (delivery: InboundDelivery, json: JsonRecord | null) => Omit<DeliveryFacts, 'ping'> & { ping?: boolean };
}

const RULES = {
  github: {
    generatesSecret: true,
    verify: (secret, { headers, body }) => {
      const signature = headers['x-hub-signature-256'];
      if (!signature) return 'The request has no X-Hub-Signature-256 header';
      return sameText(signature, `sha256=${hmacHex(secret, body)}`) ? null : 'X-Hub-Signature-256 does not match the secret';
    },
    facts: ({ headers }, json) => ({
      event: text(headers['x-github-event']),
      action: text(json?.action),
      deliveryId: text(headers['x-github-delivery']),
      ping: headers['x-github-event'] === 'ping',
    }),
  },
  gitlab: {
    generatesSecret: true,
    verify: (secret, { headers }) => {
      const token = headers['x-gitlab-token'];
      if (!token) return 'The request has no X-Gitlab-Token header';
      return sameText(token, secret) ? null : 'X-Gitlab-Token does not match the secret';
    },
    facts: ({ headers }, json) => ({
      event: text(json?.object_kind) ?? text(headers['x-gitlab-event']),
      action: text(jsonRecordSchema.safeParse(json?.object_attributes).data?.action),
      deliveryId: text(headers['x-gitlab-event-uuid']) ?? text(headers['idempotency-key']),
    }),
  },
  linear: {
    generatesSecret: false,
    verify: (secret, { headers, body }, json, now) => {
      const signature = headers['linear-signature'];
      if (!signature) return 'The request has no Linear-Signature header';
      if (!sameText(signature, hmacHex(secret, body))) return 'Linear-Signature does not match the secret';
      return fresh(Number(json?.webhookTimestamp), now) ? null : 'webhookTimestamp is missing or more than 5 minutes off';
    },
    facts: ({ headers }, json) => ({
      event: text(json?.type) ?? text(headers['linear-event']),
      action: text(json?.action),
      deliveryId: text(headers['linear-delivery']),
    }),
  },
  sentry: {
    generatesSecret: false,
    verify: (secret, { headers, body }, _json, now) => {
      const signature = headers['sentry-hook-signature'];
      if (!signature) return 'The request has no Sentry-Hook-Signature header';
      if (!sameText(signature, hmacHex(secret, body))) return 'Sentry-Hook-Signature does not match the secret';
      const timestamp = headers['sentry-hook-timestamp'];
      return !timestamp || fresh(Number(timestamp) * 1000, now) ? null : 'Sentry-Hook-Timestamp is more than 5 minutes off';
    },
    facts: ({ headers }, json) => ({
      event: text(headers['sentry-hook-resource']),
      action: text(json?.action),
      deliveryId: text(headers['request-id']),
    }),
  },
  stripe: {
    generatesSecret: false,
    verify: (secret, { headers, body }, _json, now) => {
      const parts = (headers['stripe-signature'] ?? '').split(',').map((part) => part.trim().split('='));
      const timestamp = parts.find(([name]) => name === 't')?.[1];
      const signatures = parts.filter(([name]) => name === 'v1').map(([, value]) => value ?? '');
      if (!timestamp || signatures.length === 0) return 'The request has no Stripe-Signature header with t and v1';
      const expected = hmacHex(secret, withBody(timestamp, body, ''));
      if (!signatures.some((signature) => sameText(signature, expected))) return 'Stripe-Signature does not match the secret';
      return fresh(Number(timestamp) * 1000, now) ? null : 'The Stripe-Signature timestamp is more than 5 minutes off';
    },
    facts: (_delivery, json) => ({ event: text(json?.type), action: null, deliveryId: text(json?.id) }),
  },
  standard: {
    generatesSecret: false,
    verify: (secret, { headers, body }, _json, now) => {
      const id = headers['webhook-id'];
      const timestamp = headers['webhook-timestamp'];
      const signatures = (headers['webhook-signature'] ?? '').split(' ').flatMap((part) => (part.startsWith('v1,') ? [part.slice(3)] : []));
      if (!id || !timestamp || signatures.length === 0) return 'The request lacks webhook-id, webhook-timestamp or a v1 webhook-signature';
      const key = Buffer.from(secret.replace(/^whsec_/, ''), 'base64');
      const expected = crypto.createHmac('sha256', key).update(withBody(timestamp, body, `${id}.`)).digest('base64');
      if (!signatures.some((signature) => sameText(signature, expected))) return 'webhook-signature does not match the secret';
      return fresh(Number(timestamp) * 1000, now) ? null : 'webhook-timestamp is more than 5 minutes off';
    },
    facts: ({ headers }, json) => ({ event: text(json?.type), action: null, deliveryId: text(headers['webhook-id']) }),
  },
} satisfies Record<Exclude<WebhookProvider, 'generic'>, ProviderRules>;

export const generatesSecret = (provider: WebhookProvider) => provider !== 'generic' && RULES[provider].generatesSecret;
export const needsSecret = (provider: WebhookProvider) => provider !== 'generic';

export const newWebhookSecret = () => crypto.randomBytes(32).toString('hex');

export const verifyDelivery = (provider: WebhookProvider, secret: string | null, delivery: InboundDelivery, json: JsonRecord | null, now: number) => {
  if (provider === 'generic') return null;
  if (!secret) return 'No secret is set for this webhook yet: paste the one the service shows into the Workflows panel';
  return RULES[provider].verify(secret, delivery, json, now);
};

export const deliveryFacts = (provider: WebhookProvider, delivery: InboundDelivery, json: JsonRecord | null, deliveryHeader: string | undefined): DeliveryFacts => {
  if (provider === 'generic') {
    return { event: null, action: null, deliveryId: deliveryHeader ? text(delivery.headers[deliveryHeader.toLowerCase()]) : null, ping: false };
  }
  const facts: ReturnType<ProviderRules['facts']> = RULES[provider].facts(delivery, json);
  return { ...facts, ping: facts.ping === true };
};

export const matchesEvents = (events: string[] | undefined, { event, action }: DeliveryFacts) => {
  if (!events || events.length === 0) return true;
  if (!event) return false;
  return events.includes(event) || (action !== null && events.includes(`${event}.${action}`));
};

const SECRET_HEADER = /signature|token|secret|authorization|cookie|api-key|password/i;
export const scriptHeaders = (headers: Record<string, string>) => Object.fromEntries(Object.entries(headers).filter(([name]) => !SECRET_HEADER.test(name)));

export const scriptBody = (delivery: InboundDelivery, json: JsonRecord | null): JsonValue => {
  if (json) return json;
  const raw = delivery.body.toString('utf8');
  return parseJsonText(raw) ?? raw;
};
