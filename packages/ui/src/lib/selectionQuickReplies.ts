import { z } from 'zod';

export const SELECTION_QUICK_REPLY_ICONS = [
  'thumb-up',
  'question-mark',
  'check',
  'lightbulb',
  'book-open',
  'bug',
  'fire',
  'search',
  'sparkling',
] as const;

export type SelectionQuickReplyIcon = (typeof SELECTION_QUICK_REPLY_ICONS)[number];

export type SelectionQuickReply = {
  icon: SelectionQuickReplyIcon;
  prompt: string;
};

export const SELECTION_QUICK_REPLIES_MAX = 5;
export const SELECTION_QUICK_REPLY_PROMPT_MAX = 1000;

export const DEFAULT_SELECTION_QUICK_REPLIES: readonly SelectionQuickReply[] = [
  { icon: 'thumb-up', prompt: 'Sounds good' },
];

export const selectionQuickReplyIconSchema = z.enum(SELECTION_QUICK_REPLY_ICONS);

const selectionQuickReplySchema = z.object({
  icon: selectionQuickReplyIconSchema,
  prompt: z.string().max(SELECTION_QUICK_REPLY_PROMPT_MAX),
});

export const selectionQuickRepliesSchema = z
  .array(z.unknown())
  .transform((entries) => entries.flatMap((entry) => {
    const parsed = selectionQuickReplySchema.safeParse(entry);
    return parsed.success ? [parsed.data] : [];
  }))
  .transform((entries) => entries.slice(0, SELECTION_QUICK_REPLIES_MAX));

export const selectionQuickRepliesFromApprovalText = (value: unknown): SelectionQuickReply[] | undefined => {
  if (typeof value !== 'string') return undefined;
  const prompt = value.trim().slice(0, SELECTION_QUICK_REPLY_PROMPT_MAX);
  return prompt ? [{ icon: 'thumb-up', prompt }] : undefined;
};
