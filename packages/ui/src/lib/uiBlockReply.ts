import { z } from 'zod';

export const fieldValue = z.union([z.string(), z.array(z.string())]);
export const UI_BLOCK_ANSWER_METADATA_KEY = 'openchamberUiBlockAnswer';
export const uiBlockAnswerRecord = z.object({
  messageId: z.string(),
  block: z.string(),
  answer: z.object({
    picks: z.array(z.object({ button: z.string().optional(), value: z.string().optional(), note: z.string().optional() })),
    values: z.record(z.string(), fieldValue),
    notes: z.record(z.string(), z.string()).optional(),
    skipped: z.array(z.string()),
  }),
});
