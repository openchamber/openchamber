import { z } from 'zod';

export interface ScriptHistory {
  runCount?: number;
  lastRunAt?: number;
}

const historySchema = z.object({
  runCount: z.number().int().nonnegative().optional().catch(undefined),
  lastRunAt: z.number().optional().catch(undefined),
}).catch({});

export const scriptHistoryOf = (source: Parameters<typeof historySchema.safeParse>[0]): ScriptHistory => {
  const { runCount, lastRunAt } = historySchema.parse(source);
  const history: ScriptHistory = {};
  if (runCount !== undefined) history.runCount = runCount;
  if (lastRunAt !== undefined) history.lastRunAt = lastRunAt;
  return history;
};
