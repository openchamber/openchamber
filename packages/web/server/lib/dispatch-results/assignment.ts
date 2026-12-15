import { z } from 'zod';

const amount = z.number().finite().nonnegative();
export const idleRecordSchema = z.object({
  id: z.string().min(1),
  type: z.literal('idle'),
  outcome: z.enum(['succeeded', 'failed', 'interrupted']),
  time: z.object({ created: amount }),
});
export const assignmentSchema = z.object({
  id: z.string().min(1), started: amount, ended: amount,
  tokens: amount.optional(), cacheReadTokens: amount.optional(), cost: amount.optional(),
});
const record = z.object({
  id: z.string(), type: z.string(), time: z.object({ created: amount }),
  tokens: z.object({ input: amount, output: amount, reasoning: amount, cache: z.object({ read: amount, write: amount }) }).nullish(),
  cost: amount.nullish(),
});

export function measureAssignment(records: unknown[], target?: string | null) {
  const turns = [];
  let ended: number | undefined;
  let started: number | undefined;
  let id: string | undefined;
  for (const raw of records) {
    const row = record.safeParse(raw).data;
    if (!row) return;
    if (ended === undefined) {
      if (row.type === 'idle' && (!target || row.id === target)) ended = row.time.created;
      continue;
    }
    if (row.type === 'idle' && id) break;
    if (row.type === 'user') {
      if (id) return;
      id = row.id;
      started = row.time.created;
    }
    if (row.type === 'assistant') {
      if (id) return;
      turns.push(row);
    }
  }
  if (!id || started === undefined || ended === undefined || started > ended) return;
  const tokens = turns.flatMap((step) => step.tokens ?? []);
  const costs = turns.flatMap((step) => step.cost ?? []);
  const result: z.infer<typeof assignmentSchema> = { id, started, ended };
  if (tokens.length && tokens.length === turns.length) {
    result.tokens = tokens.reduce((n, t) => n + t.input + t.output + t.reasoning + t.cache.read + t.cache.write, 0);
    result.cacheReadTokens = tokens.reduce((n, t) => n + t.cache.read, 0);
  }
  if (costs.length && costs.length === turns.length) result.cost = costs.reduce((n, value) => n + value, 0);
  return result;
}
