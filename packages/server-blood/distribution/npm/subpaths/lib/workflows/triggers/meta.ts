import { z } from 'zod';
import { binding } from '../../../native.js';
import { computeNextRunAt } from '../../scheduled-tasks/next-run.js';
import { WEBHOOK_PROVIDERS } from '../webhooks/providers.js';
import type * as Meta from '../../../../contracts/lib/workflows/triggers/meta.js';
export type * from '../../../../contracts/lib/workflows/triggers/meta.js';

export const MAX_TRIGGERS = 10;
export const PR_EVENT = 'pr';
export class WorkflowTriggerError extends Error {}
export const isCronTrigger = (item: Meta.WorkflowTrigger): item is Meta.CronTrigger => 'cron' in item;
export const isWebhookTrigger = (item: Meta.WorkflowTrigger): item is Meta.WebhookTrigger => 'webhook' in item;
export const isEventTrigger = (item: Meta.WorkflowTrigger): item is Meta.EventTrigger => 'event' in item;
export const webhookTriggerOf: typeof Meta.webhookTriggerOf = list => {
  const index = list.findIndex(isWebhookTrigger);
  const trigger = list[index];
  return trigger && isWebhookTrigger(trigger) ? { index, trigger } : null;
};
export const nextCronFire = ({ cron, timezone }: Meta.CronTrigger, nowMs: number) =>
  computeNextRunAt({ enabled: true, schedule: { kind: 'cron', cron, ...(timezone ? { timezone } : {}) } }, nowMs);
const check = binding<(items: Meta.WorkflowTrigger[], next: typeof nextCronFire) => string | null>('spaces.checkTriggers');
const args = z.record(z.string(), z.union([z.string().max(2000), z.number().finite(), z.boolean()]))
  .refine(value => Object.keys(value).length <= 20, 'at most 20 keys');
const text = z.string().trim();
const schema = z.array(z.union([
  z.strictObject({ cron: text, timezone: text.min(1).optional() }),
  z.strictObject({ event: text, args: args.default({}) }),
  z.strictObject({
    webhook: z.enum(WEBHOOK_PROVIDERS), events: z.array(text.min(1).max(200)).max(50).optional(),
    deliveryHeader: text.regex(/^[A-Za-z0-9-]{1,100}$/).optional(), readOnly: z.boolean().default(false),
  }),
])).max(MAX_TRIGGERS);
const parallel = z.number().int().min(1).max(10).default(1);
export const readTriggerMeta: typeof Meta.readTriggerMeta = meta => {
  const parsed = schema.safeParse(meta.triggers ?? []);
  if (!parsed.success) {
    const issue = parsed.error.issues[0];
    const path = issue?.path.map(key => Number.isInteger(key) ? `[${String(key)}]` : `.${String(key)}`).join('');
    const detail = issue ? `meta.triggers${path}: ${issue.message}` : 'not readable';
    throw new WorkflowTriggerError(`meta.triggers lists at most ${MAX_TRIGGERS} triggers, each { cron, timezone }, { event, args } with args of strings, numbers and booleans, or { webhook, events, readOnly } with webhook one of ${WEBHOOK_PROVIDERS.join(', ')}; ${detail}`);
  }
  const error = check(parsed.data, nextCronFire);
  if (error) throw new WorkflowTriggerError(error);
  const concurrency = parallel.safeParse(meta.concurrency);
  if (!concurrency.success) throw new WorkflowTriggerError('meta.concurrency, when given, is a whole number from 1 to 10');
  return { triggers: parsed.data, concurrency: concurrency.data };
};
