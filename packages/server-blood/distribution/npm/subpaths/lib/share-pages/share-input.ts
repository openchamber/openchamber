import { z } from 'zod';
import { binding } from '../../native.js';
import { OpenChamberControlError } from '../openchamber-control/error.js';
import { isPlainObject, isString } from '../shared/guards.js';
import type * as Share from '../../../contracts/lib/share-pages/share-input.js';

export const SHARE_MAX_RECIPIENTS = 10;
export const SHARE_MAX_LABEL_LENGTH = 60;
export const SHARE_MAX_SUMMARY_LENGTH = 200;
export const SHARE_MIN_HOURS = 1;
export const SHARE_MAX_MESSAGE_LENGTH = 20000;

const recipients = z.array(z.string().trim()).min(1);
const names = z.string().transform((text, context) => {
  if (!text.trimStart().startsWith('[')) return text.split(/\r?\n/).map(line => line.trim()).filter(Boolean);
  try { return recipients.parse(JSON.parse(text)); }
  catch {
    context.addIssue({ code: 'custom', message: 'share.recipients: not a JSON array of names' });
    return z.NEVER;
  }
}).pipe(recipients);
const schema = z.object({
  recipients: z.union([recipients, names]),
  summary: z.string().optional(),
  expectAnswer: z.union([z.boolean(), z.enum(['true', 'false']).transform(value => value === 'true')]).optional(),
  expiresInHours: z.union([z.number(), z.string().trim().regex(/^\d+$/).transform(Number)]).pipe(z.number().finite().min(1)).optional(),
  message: z.string().max(SHARE_MAX_MESSAGE_LENGTH).optional(),
  plan: z.object({ steps: z.array(z.object({
    id: z.string().trim().regex(/^[A-Za-z0-9_-]{1,40}$/).optional(),
    title: z.string().trim().min(1).max(300),
    detail: z.string().trim().max(4000).optional(),
  })).min(1).max(60) }).optional(),
});
const errors = new Map([
  ['recipients', 'share.recipients is required: one name per person, as the user named them'],
  ['summary', 'share.summary must be text'],
  ['expectAnswer', 'share.expectAnswer must be a boolean'],
  ['expiresInHours', 'share.expiresInHours must be a number of at least 1'],
  ['message', 'share.message must be markdown text of at most 20000 characters'],
  ['plan', 'share.plan must be { steps: [{ id?, title, detail? }] } with 1 to 60 steps; an id is letters, digits, - or _'],
]);
const address = (raw: string) => {
  const named = /^(.*?)\s*<([^<>]+)>$/.exec(raw);
  return { raw, named, display: named?.[1]?.trim().replace(/^"(.*)"$/, '$1').trim() };
};
type Steps = NonNullable<z.infer<typeof schema>['plan']>['steps'];
const validate = binding<(names: ReturnType<typeof address>[], pattern: RegExp, summary: string, message: string | null,
  plan: Steps | null, expect?: boolean, expiry?: number) => Share.ShareRequest | string>('account.shareValidate');
const malformed = () => new OpenChamberControlError('share must be an object: { recipients: ["Name"] }', 400);
export const parseShareRequest: typeof Share.parseShareRequest = raw => {
  let input = raw;
  if (isString(raw) && /^\s*\{/.test(raw)) {
    try { input = JSON.parse(raw); } catch { throw malformed(); }
  }
  if (!isPlainObject(input)) throw malformed();
  const parsed = schema.safeParse(input);
  if (!parsed.success) throw new OpenChamberControlError(errors.get(String(parsed.error.issues[0]?.path[0])) ?? 'share is malformed', 400);
  const data = parsed.data;
  const result = validate(data.recipients.map(address), /^[^\s@<>"]+@[^\s@<>"]+\.[^\s@<>"]+$/,
    (data.summary ?? '').replace(/\s+/g, ' ').trim(), data.message?.trim() ?? null,
    data.plan?.steps.map(({ id, title, detail }) => ({ id, title, detail })) ?? null, data.expectAnswer, data.expiresInHours);
  if (isString(result)) throw new OpenChamberControlError(result, 400);
  return result;
};

export const SHARE_TOOL_PARAMETER: typeof Share.SHARE_TOOL_PARAMETER = {
  type: 'object',
  description: [
    "For an answer from someone other than this chat's user, such as a colleague. The user sends each link and PIN from the card; you never see them. Answers arrive later as messages: don't wait. Not with awaitAnswer or answerLater.",
    'The reader knows nothing of this chat: say plainly what is decided, why, and what each option means; put background in the same page (Tabs, Details).',
    'Answer controls as in awaitAnswer. Images: data: or local files only.',
    'message or plan replaces ui and html.',
  ].join(' '),
  properties: {
    recipients: {
      type: 'array', minItems: 1, maxItems: SHARE_MAX_RECIPIENTS, items: { type: 'string', maxLength: 317 },
      description: 'One name per person. The card gives the user a link and PIN for each name. If an email is refused, use the person’s name to share by link and PIN.',
    },
    summary: { type: 'string', maxLength: SHARE_MAX_SUMMARY_LENGTH, description: 'html only: one line on what the page asks' },
    expectAnswer: { type: 'boolean', description: 'false: read-only page' },
    expiresInHours: { type: 'number', minimum: SHARE_MIN_HOURS, description: 'Default and maximum two working days; shorter only if the user asks' },
    message: {
      type: 'string', maxLength: SHARE_MAX_MESSAGE_LENGTH,
      description: 'Markdown text to the person, who replies in free text. It waits in the card as a draft the user can edit and sends themselves',
    },
    plan: {
      type: 'object', description: 'A plan to comment on, step by step; the answer holds comments by step id',
      properties: {
        steps: {
          type: 'array', minItems: 1, maxItems: 60,
          items: {
            type: 'object',
            properties: {
              id: { type: 'string', description: 'Default s1, s2, …' },
              title: { type: 'string', maxLength: 300 },
              detail: { type: 'string', maxLength: 4000, description: 'Markdown' },
            },
            required: ['title'], additionalProperties: false,
          },
        },
      },
      required: ['steps'], additionalProperties: false,
    },
  },
  required: ['recipients'], additionalProperties: false,
};
