import { z } from 'zod';

const phrase = z.string().trim().min(1).max(600);
export const reviewResult = z.strictObject({
  recommendations: z.array(z.strictObject({
    kind: z.enum(['method', 'waiting', 'capacity']), action: phrase, reason: phrase, check: phrase,
    evidenceIds: z.array(z.string().min(1).max(250)).min(1).max(5), objectiveQuote: phrase.optional(),
    taskKey: phrase.optional(), feasibilityQuote: phrase.optional(),
  })).max(4),
});
export const reviewPage = z.strictObject({
  read: z.enum(['reports', 'waiting', 'evidence', 'decisions', 'advice']),
  offset: z.number().int().min(0).max(1_000_000).default(0), order: z.enum(['oldest', 'newest']).default('oldest'),
});
export type PageRequest = z.infer<typeof reviewPage>;
export const reviewTools = [
  { name: 'review_read', description: 'Read up to five records from this review only. Start at offset zero and use next for the following page. Reports, waiting and evidence cover the interval. Decisions and prior advice cover the history.', input: z.toJSONSchema(reviewPage, { io: 'input' }) },
  { name: 'review_submit', description: 'Submit private recommendations once. Use kind waiting only for conclusions about a wait. Submit an empty recommendations array if nothing qualifies. Correct rejected fields and retry. After acceptance stop.', input: z.toJSONSchema(reviewResult, { io: 'input' }) },
];
