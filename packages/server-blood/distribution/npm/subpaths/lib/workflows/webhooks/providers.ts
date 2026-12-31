import { createHmac, randomBytes, timingSafeEqual } from 'node:crypto';
import { z } from 'zod';
import { binding } from '../../../native.js';
import type * as Hooks from '../../../../contracts/lib/workflows/webhooks/providers.js';
export type { InboundDelivery, DeliveryFacts, WebhookProvider, JsonRecord } from '../../../../contracts/lib/workflows/webhooks/providers.js';

export const WEBHOOK_PROVIDERS = ['github', 'gitlab', 'linear', 'sentry', 'stripe', 'standard', 'generic'] as const;
export const SIGNATURE_WINDOW_MS = 300_000;
export const deliveryFacts = binding<typeof Hooks.deliveryFacts>('spaces.hookFacts');
export const matchesEvents = binding<typeof Hooks.matchesEvents>('spaces.hookMatches');
export const scriptHeaders = binding<typeof Hooks.scriptHeaders>('spaces.hookHeaders');
export const generatesSecret: typeof Hooks.generatesSecret = provider => provider === 'github' || provider === 'gitlab';
export const needsSecret: typeof Hooks.needsSecret = provider => provider !== 'generic';
export const newWebhookSecret = () => randomBytes(32).toString('hex');
const json = z.json();
const record = z.record(z.string(), json);
function decode(raw: string) {
  try { return json.safeParse(JSON.parse(raw)).data ?? null; } catch { return null; }
}
export const parseJsonBody: typeof Hooks.parseJsonBody = ({ body, headers }) => {
  const raw = body.toString('utf8');
  const type = headers['content-type']?.split(';')[0]?.trim().toLowerCase();
  const payload = type === 'application/x-www-form-urlencoded' ? new URLSearchParams(raw).get('payload') : raw;
  return payload === null ? null : record.safeParse(decode(payload)).data ?? null;
};
export const scriptBody: typeof Hooks.scriptBody = (delivery, parsed) => {
  if (parsed) return parsed;
  const raw = delivery.body.toString('utf8');
  return decode(raw) ?? raw;
};

function equal(left: string, right: string) {
  const a = Buffer.from(left);
  const b = Buffer.from(right);
  return a.length === b.length && timingSafeEqual(a, b);
}
export const verifyDelivery: typeof Hooks.verifyDelivery = (provider, secret, { headers, body }, parsed, now) => {
  if (provider === 'generic') return null;
  if (!secret) return 'No secret is set for this webhook yet: paste the one the service shows into the Workflows panel';
  const fresh = (at: number) => Number.isFinite(at) && Math.abs(at - now) <= SIGNATURE_WINDOW_MS;
  const hex = (prefix = '') => createHmac('sha256', secret).update(prefix).update(body).digest('hex');
  switch (provider) {
    case 'github': {
      const signature = headers['x-hub-signature-256'];
      if (!signature) return 'The request has no X-Hub-Signature-256 header';
      return equal(signature, `sha256=${hex()}`) ? null : 'X-Hub-Signature-256 does not match the secret';
    }
    case 'gitlab': {
      const token = headers['x-gitlab-token'];
      if (!token) return 'The request has no X-Gitlab-Token header';
      return equal(token, secret) ? null : 'X-Gitlab-Token does not match the secret';
    }
    case 'linear': {
      const signature = headers['linear-signature'];
      if (!signature) return 'The request has no Linear-Signature header';
      if (!equal(signature, hex())) return 'Linear-Signature does not match the secret';
      return fresh(Number(parsed?.webhookTimestamp)) ? null : 'webhookTimestamp is missing or more than 5 minutes off';
    }
    case 'sentry': {
      const signature = headers['sentry-hook-signature'];
      if (!signature) return 'The request has no Sentry-Hook-Signature header';
      if (!equal(signature, hex())) return 'Sentry-Hook-Signature does not match the secret';
      const time = headers['sentry-hook-timestamp'];
      return !time || fresh(Number(time) * 1000) ? null : 'Sentry-Hook-Timestamp is more than 5 minutes off';
    }
    case 'stripe': {
      const fields = (headers['stripe-signature'] ?? '').split(',').map(part => part.trim().split('='));
      const time = fields.find(([key]) => key === 't')?.[1];
      const signatures = fields.filter(([key]) => key === 'v1');
      if (!time || !signatures.length) return 'The request has no Stripe-Signature header with t and v1';
      const expected = hex(`${time}.`);
      if (!signatures.some(([, value]) => equal(value ?? '', expected))) return 'Stripe-Signature does not match the secret';
      return fresh(Number(time) * 1000) ? null : 'The Stripe-Signature timestamp is more than 5 minutes off';
    }
    case 'standard': {
      const id = headers['webhook-id'];
      const time = headers['webhook-timestamp'];
      const signatures = (headers['webhook-signature'] ?? '').split(' ').filter(part => part.startsWith('v1,'));
      if (!id || !time || !signatures.length) return 'The request lacks webhook-id, webhook-timestamp or a v1 webhook-signature';
      const key = Buffer.from(secret.replace(/^whsec_/, ''), 'base64');
      const expected = createHmac('sha256', key).update(`${id}.${time}.`).update(body).digest('base64');
      if (!signatures.some(value => equal(value.slice(3), expected))) return 'webhook-signature does not match the secret';
      return fresh(Number(time) * 1000) ? null : 'webhook-timestamp is more than 5 minutes off';
    }
  }
};
