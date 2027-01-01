import { z } from 'zod';

import { OpenChamberControlError } from '../openchamber-control/error.js';
import type { ControlInput } from '../openchamber-control/contracts.js';
import { isPlainObject, isString } from '../shared/guards.js';

export const SHARE_MAX_RECIPIENTS = 10;
export const SHARE_MAX_LABEL_LENGTH = 60;
export const SHARE_MAX_SUMMARY_LENGTH = 200;
export const SHARE_MIN_HOURS = 1;
export const SHARE_MAX_MESSAGE_LENGTH = 20_000;
const SHARE_MAX_EMAIL_LENGTH = 254;
const SHARE_MAX_RECIPIENT_LENGTH = SHARE_MAX_LABEL_LENGTH + SHARE_MAX_EMAIL_LENGTH + 3;
const PLAN_MAX_STEPS = 60;
const PLAN_MAX_TITLE_LENGTH = 300;
const PLAN_MAX_DETAIL_LENGTH = 4_000;
const STEP_ID_PATTERN = /^[A-Za-z0-9_-]{1,40}$/;
const EMAIL_PATTERN = /^[^\s@<>"]+@[^\s@<>"]+\.[^\s@<>"]+$/;

const planSchema = z.object({
  steps: z.array(z.object({
    id: z.string().trim().regex(STEP_ID_PATTERN).optional(),
    title: z.string().trim().min(1).max(PLAN_MAX_TITLE_LENGTH),
    detail: z.string().trim().max(PLAN_MAX_DETAIL_LENGTH).optional(),
  })).min(1).max(PLAN_MAX_STEPS),
});

const recipientList = z.array(z.string().trim()).min(1);

const jsonNames = (text: string): string[] | null => {
  try {
    const parsed = recipientList.safeParse(JSON.parse(text));
    return parsed.success ? parsed.data : null;
  } catch {
    return null;
  }
};

const namesFromText = z.string().transform((text, ctx) => {
  const names = text.trimStart().startsWith('[')
    ? jsonNames(text)
    : text.split(/\r?\n/).map((name) => name.trim()).filter(Boolean);
  if (!names) {
    ctx.addIssue({ code: 'custom', message: 'share.recipients: not a JSON array of names' });
    return z.NEVER;
  }
  return names;
}).pipe(recipientList);

const shareInputSchema = z.object({
  recipients: z.union([recipientList, namesFromText]),
  summary: z.string().optional(),
  expectAnswer: z.union([z.boolean(), z.string().toLowerCase().pipe(z.enum(['true', 'false'])).transform((value) => value === 'true')]).optional(),
  expiresInHours: z.union([z.number(), z.string().trim().regex(/^\d+$/).transform(Number)]).pipe(z.number().finite().min(SHARE_MIN_HOURS)).optional(),
  message: z.string().max(SHARE_MAX_MESSAGE_LENGTH).optional(),
  plan: planSchema.optional(),
});

interface ShareInputErrors {
  [field: string]: string;
}

const SHARE_INPUT_ERRORS: ShareInputErrors = {
  recipients: 'share.recipients is required: one name per person, as the user named them',
  summary: 'share.summary must be text',
  expectAnswer: 'share.expectAnswer must be a boolean',
  expiresInHours: `share.expiresInHours must be a number of at least ${SHARE_MIN_HOURS}`,
  message: `share.message must be markdown text of at most ${SHARE_MAX_MESSAGE_LENGTH} characters`,
  plan: `share.plan must be { steps: [{ id?, title, detail? }] } with 1 to ${PLAN_MAX_STEPS} steps; an id is letters, digits, - or _`,
};

export type ShareRecipientInput = { label: string; email: string | null };
export type SharePlanStep = { id: string; title: string; detail: string | null };

const readRecipient = (raw: string): ShareRecipientInput => {
  const named = /^(.*?)\s*<([^<>]+)>$/.exec(raw);
  if (named) {
    const email = (named[2] ?? '').trim().toLowerCase();
    if (!EMAIL_PATTERN.test(email) || email.length > SHARE_MAX_EMAIL_LENGTH) throw new OpenChamberControlError(`share.recipients: "${raw.slice(0, 40)}" has no valid email`, 400);
    return { label: (named[1] ?? '').trim().replace(/^"(.*)"$/, '$1').trim() || email, email };
  }
  if (EMAIL_PATTERN.test(raw)) {
    if (raw.length > SHARE_MAX_EMAIL_LENGTH) throw new OpenChamberControlError(`share.recipients: an email is longer than ${SHARE_MAX_EMAIL_LENGTH} characters`, 400);
    return { label: raw.toLowerCase(), email: raw.toLowerCase() };
  }
  return { label: raw, email: null };
};

const readPlan = (plan: z.infer<typeof planSchema> | undefined): SharePlanStep[] | null => {
  if (!plan) return null;
  const steps = plan.steps.map((step, index) => ({ id: step.id || `s${index + 1}`, title: step.title, detail: step.detail || null }));
  if (new Set(steps.map((step) => step.id)).size !== steps.length) throw new OpenChamberControlError('share.plan names a step id twice; each step needs its own', 400);
  return steps;
};

export const parseShareRequest = (raw: ControlInput['share']) => {
  let value = raw;
  if (isString(raw) && /^\s*\{/.test(raw)) {
    try {
      value = JSON.parse(raw);
    } catch {
      throw new OpenChamberControlError('share must be an object: { recipients: ["Name"] }', 400);
    }
  }
  if (!isPlainObject(value)) throw new OpenChamberControlError('share must be an object: { recipients: ["Name"] }', 400);
  const parsed = shareInputSchema.safeParse(value);
  if (!parsed.success) {
    throw new OpenChamberControlError(SHARE_INPUT_ERRORS[String(parsed.error.issues[0]?.path[0])] ?? 'share is malformed', 400);
  }
  const { recipients: names, expectAnswer, expiresInHours } = parsed.data;
  if (names.length > SHARE_MAX_RECIPIENTS) {
    throw new OpenChamberControlError(`share.recipients names ${names.length} people; the limit is ${SHARE_MAX_RECIPIENTS}`, 400);
  }
  if (names.some((name) => !name)) throw new OpenChamberControlError('share.recipients must be non-empty names', 400);
  const tooLong = names.find((name) => name.length > SHARE_MAX_RECIPIENT_LENGTH);
  if (tooLong) throw new OpenChamberControlError(`share.recipients: "${tooLong.slice(0, 20)}…" is too long`, 400);
  const recipients = names.map(readRecipient);
  const longLabel = recipients.find(({ label, email }) => !email && label.length > SHARE_MAX_LABEL_LENGTH)
    ?? recipients.find(({ label, email }) => email && label !== email && label.length > SHARE_MAX_LABEL_LENGTH);
  if (longLabel) throw new OpenChamberControlError(`share.recipients: "${longLabel.label.slice(0, 20)}…" is longer than ${SHARE_MAX_LABEL_LENGTH} characters`, 400);
  const keys = recipients.map(({ label, email }) => email ?? label.toLocaleLowerCase());
  if (new Set(keys).size !== keys.length) {
    throw new OpenChamberControlError('share.recipients names someone twice; each person gets one link', 400);
  }
  const summary = (parsed.data.summary ?? '').replace(/\s+/g, ' ').trim();
  if (summary.length > SHARE_MAX_SUMMARY_LENGTH) {
    throw new OpenChamberControlError(`share.summary is ${summary.length} characters; the limit is ${SHARE_MAX_SUMMARY_LENGTH}`, 400);
  }
  const message = parsed.data.message?.trim() ?? null;
  const plan = readPlan(parsed.data.plan);
  if (message !== null && plan) throw new OpenChamberControlError('Send share.message or share.plan, not both', 400);
  if (message === '') throw new OpenChamberControlError('share.message is empty', 400);
  return { recipients, summary: summary || null, expectAnswer: expectAnswer !== false, expiresInHours, message, plan };
};

export type ShareRequest = ReturnType<typeof parseShareRequest>;

const SHARE_DESCRIPTION = [
  "For an answer from someone other than this chat's user, such as a colleague. The user sends each link and PIN from the card; you never see them. Answers arrive later as messages: don't wait. Not with awaitAnswer or answerLater.",
  "The reader knows nothing of this chat: say plainly what is decided, why, and what each option means; put background in the same page (Tabs, Details).",
  "Answer controls as in awaitAnswer. Images: data: or local files only.",
  "message or plan replaces ui and html.",
].join(' ');

export const SHARE_TOOL_PARAMETER = {
  type: 'object',
  description: SHARE_DESCRIPTION,
  properties: {
    recipients: {
      type: 'array',
      minItems: 1,
      maxItems: SHARE_MAX_RECIPIENTS,
      items: { type: 'string', maxLength: SHARE_MAX_RECIPIENT_LENGTH },
      description: 'One name per person. The card gives the user a link and PIN for each name. If an email is refused, use the person’s name to share by link and PIN.',
    },
    summary: { type: 'string', maxLength: SHARE_MAX_SUMMARY_LENGTH, description: 'html only: one line on what the page asks' },
    expectAnswer: { type: 'boolean', description: 'false: read-only page' },
    expiresInHours: { type: 'number', minimum: SHARE_MIN_HOURS, description: 'Default and maximum two working days; shorter only if the user asks' },
    message: {
      type: 'string',
      maxLength: SHARE_MAX_MESSAGE_LENGTH,
      description: 'Markdown text to the person, who replies in free text. It waits in the card as a draft the user can edit and sends themselves',
    },
    plan: {
      type: 'object',
      description: 'A plan to comment on, step by step; the answer holds comments by step id',
      properties: {
        steps: {
          type: 'array',
          minItems: 1,
          maxItems: PLAN_MAX_STEPS,
          items: {
            type: 'object',
            properties: {
              id: { type: 'string', description: 'Default s1, s2, …' },
              title: { type: 'string', maxLength: PLAN_MAX_TITLE_LENGTH },
              detail: { type: 'string', maxLength: PLAN_MAX_DETAIL_LENGTH, description: 'Markdown' },
            },
            required: ['title'],
            additionalProperties: false,
          },
        },
      },
      required: ['steps'],
      additionalProperties: false,
    },
  },
  required: ['recipients'],
  additionalProperties: false,
};
