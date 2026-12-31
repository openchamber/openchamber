import { z } from 'zod';
import { binding } from '../../native.js';
import type { measureAssignment as Measure } from '../../../contracts/lib/dispatch-results/assignment.js';

const amount = z.number().finite().nonnegative();
const time = z.object({ created: amount });
const id = z.string().min(1);
export const idleRecordSchema = z.object({
  id, type: z.literal('idle'), outcome: z.enum(['succeeded', 'failed', 'interrupted']), time,
});
export const assignmentSchema = z.object({
  id, started: amount, ended: amount, tokens: amount.optional(), cacheReadTokens: amount.optional(), cost: amount.optional(),
});
const record = z.object({
  id: z.string(), type: z.string(), time,
  tokens: z.object({ input: amount, output: amount, reasoning: amount, cache: z.object({ read: amount, write: amount }) }).nullish(),
  cost: amount.nullish(),
});
const measure = binding<(rows: unknown[], target: string | null | undefined, schema: typeof record) =>
  ReturnType<typeof Measure>>('dispatch.measure');
export const measureAssignment: typeof Measure = (rows, target) => measure(rows, target, record);
