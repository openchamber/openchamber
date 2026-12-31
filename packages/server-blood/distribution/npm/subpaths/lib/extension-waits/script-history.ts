import { z } from 'zod';
import type { scriptHistoryOf as History } from '../../../contracts/lib/extension-waits/script-history.js';
export type { ScriptHistory } from '../../../contracts/lib/extension-waits/script-history.js';

const history = z.object({
  runCount: z.number().int().nonnegative().optional().catch(undefined),
  lastRunAt: z.number().optional().catch(undefined),
}).catch({});
export const scriptHistoryOf: typeof History = source => {
  const { runCount, lastRunAt } = history.parse(source);
  return { ...(runCount !== undefined && { runCount }), ...(lastRunAt !== undefined && { lastRunAt }) };
};
