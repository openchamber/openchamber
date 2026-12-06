import { z } from 'zod';
import type { SanitizedSettings, SettingsDocument } from './settings-helpers.js';

const replySchema = z.object({
  icon: z.enum(['thumb-up', 'question', 'checkbox-circle', 'lightbulb', 'book-open', 'bug', 'fire', 'search', 'sparkling']),
  prompt: z.string().max(1000),
});
const repliesSchema = z.array(z.unknown())
  .transform((entries) => entries.flatMap((entry) => {
    const parsed = replySchema.safeParse(entry);
    return parsed.success ? [parsed.data] : [];
  }))
  .transform((entries) => entries.slice(0, 5));

export const sanitizeSelectionQuickReplies = (candidate: SettingsDocument, result: SanitizedSettings) => {
  if (!Array.isArray(candidate.selectionQuickReplies)) return;
  const replies = repliesSchema.safeParse(candidate.selectionQuickReplies);
  if (replies.success) result.selectionQuickReplies = replies.data;
};
