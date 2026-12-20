import { z } from 'zod';

import { computeNextRunAt } from '../../scheduled-tasks/next-run.js';
import type { ScheduleInput } from '../../scheduled-tasks/next-run.js';
import { WEBHOOK_PROVIDERS } from '../webhooks/providers.js';

export const MAX_TRIGGERS = 10;
const MAX_CONCURRENCY = 10;
const MAX_ARGS = 20;
const MAX_ARG_LENGTH = 2_000;
const EXTENSION_EVENT = /^[a-z][a-z0-9-]*\/[a-z][a-z0-9-]*$/;
export const PR_EVENT = 'pr';

const argsSchema = z.record(z.string(), z.union([z.string().max(MAX_ARG_LENGTH), z.number().finite(), z.boolean()]))
  .refine((args) => Object.keys(args).length <= MAX_ARGS, `at most ${MAX_ARGS} keys`);
const cronTriggerSchema = z.strictObject({ cron: z.string().trim(), timezone: z.string().trim().min(1).optional() });
const eventTriggerSchema = z.strictObject({ event: z.string().trim(), args: argsSchema.default({}) });
const webhookTriggerSchema = z.strictObject({
  webhook: z.enum(WEBHOOK_PROVIDERS),
  events: z.array(z.string().trim().min(1).max(200)).max(50).optional(),
  deliveryHeader: z.string().trim().regex(/^[A-Za-z0-9-]{1,100}$/).optional(),
  readOnly: z.boolean().default(false),
});
const triggersSchema = z.array(z.union([cronTriggerSchema, eventTriggerSchema, webhookTriggerSchema])).max(MAX_TRIGGERS);
const concurrencySchema = z.number().int().min(1).max(MAX_CONCURRENCY).default(1);

export type CronTrigger = z.output<typeof cronTriggerSchema>;
export type WebhookTrigger = z.output<typeof webhookTriggerSchema>;
export type EventTrigger = z.output<typeof eventTriggerSchema>;
export type TriggerArgs = z.output<typeof argsSchema>;
export type WorkflowTrigger = z.output<typeof triggersSchema>[number];
export type TriggerDetails = Record<string, z.output<ReturnType<typeof z.json>>>;
export type TriggerPayload =
  | { kind: 'cron'; cron: string; timezone: string | null; scheduledFor: string }
  | (TriggerDetails & { kind: 'event'; source: string; args: TriggerArgs; description: string })
  | (TriggerDetails & { kind: 'webhook' });

export interface WorkflowTriggerMeta {
  triggers: WorkflowTrigger[];
  concurrency: number;
}

export class WorkflowTriggerError extends Error {}

export const isCronTrigger = (trigger: WorkflowTrigger): trigger is CronTrigger => 'cron' in trigger;
export const isWebhookTrigger = (trigger: WorkflowTrigger): trigger is WebhookTrigger => 'webhook' in trigger;
export const isEventTrigger = (trigger: WorkflowTrigger): trigger is EventTrigger => 'event' in trigger;
export const webhookTriggerOf = (triggers: WorkflowTrigger[]) => {
  const index = triggers.findIndex(isWebhookTrigger);
  const trigger = triggers[index];
  return trigger && isWebhookTrigger(trigger) ? { index, trigger } : null;
};

export const nextCronFire = (trigger: CronTrigger, nowMs: number) => {
  const schedule: ScheduleInput = { kind: 'cron', cron: trigger.cron };
  if (trigger.timezone) schedule.timezone = trigger.timezone;
  return computeNextRunAt({ enabled: true, schedule }, nowMs);
};

const issueText = (error: z.ZodError) => {
  const [issue] = error.issues;
  if (!issue) return 'not readable';
  const at = issue.path.map((part) => (Number.isInteger(part) ? `[${String(part)}]` : `.${String(part)}`)).join('');
  return `meta.triggers${at}: ${issue.message}`;
};

const checkTrigger = (trigger: WorkflowTrigger, index: number) => {
  const at = `meta.triggers[${index}]`;
  if (isCronTrigger(trigger)) {
    if (trigger.cron.split(/\s+/).length !== 5) throw new WorkflowTriggerError(`${at}.cron is a five-field cron expression such as "0 9 * * 1-5"`);
    if (nextCronFire(trigger, Date.now()) === null) {
      throw new WorkflowTriggerError(`${at}: "${trigger.cron}"${trigger.timezone ? ` in ${trigger.timezone}` : ''} is not a cron expression and time zone OpenChamber can schedule`);
    }
  } else if (isWebhookTrigger(trigger)) {
    if (trigger.deliveryHeader && trigger.webhook !== 'generic') throw new WorkflowTriggerError(`${at}.deliveryHeader is only for "generic"; ${trigger.webhook} names its own delivery header`);
  } else if (trigger.event !== PR_EVENT && !EXTENSION_EVENT.test(trigger.event)) {
    throw new WorkflowTriggerError(`${at}.event is "pr" or a source wait.list names, such as "github/pr-merged"`);
  }
};

export const readTriggerMeta = (meta: { triggers?: unknown; concurrency?: unknown }): WorkflowTriggerMeta => {
  const triggers = triggersSchema.safeParse(meta.triggers ?? []);
  if (!triggers.success) {
    throw new WorkflowTriggerError(`meta.triggers lists at most ${MAX_TRIGGERS} triggers, each { cron, timezone }, { event, args } with args of strings, numbers and booleans, or { webhook, events, readOnly } with webhook one of ${WEBHOOK_PROVIDERS.join(', ')}; ${issueText(triggers.error)}`);
  }
  triggers.data.forEach(checkTrigger);
  if (triggers.data.filter(isWebhookTrigger).length > 1) throw new WorkflowTriggerError('meta.triggers has at most one webhook trigger: one workflow has one webhook address');
  const concurrency = concurrencySchema.safeParse(meta.concurrency);
  if (!concurrency.success) throw new WorkflowTriggerError(`meta.concurrency, when given, is a whole number from 1 to ${MAX_CONCURRENCY}`);
  return { triggers: triggers.data, concurrency: concurrency.data };
};
