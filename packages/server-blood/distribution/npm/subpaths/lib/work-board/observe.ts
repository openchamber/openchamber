import { z } from 'zod';
import { binding } from '../../native.js';
import { REPORT_STATES } from '../dispatch-results/report.js';
import { parseNodeKey } from '../nodes/paths.js';
import type * as API from '../../../contracts/lib/work-board/observe.js';

export const ownSessionsSchema: typeof API.ownSessionsSchema = z.object({
  sessions: z.array(z.object({
    id: z.string(), directory: z.string().nullish(), updated: z.number().optional(),
    status: z.object({ type: z.string() }).optional(),
    report: z.object({
      state: z.enum(REPORT_STATES), summary: z.string(), at: z.number(), question: z.string().optional(),
    }).optional(),
  })),
});
const observe = binding<(input: z.output<typeof ownSessionsSchema>, now: number, parse: typeof parseNodeKey) =>
  ReturnType<typeof API.observedTeam>>('board.observe');
export const observedTeam: typeof API.observedTeam = (input, now) => observe(input, now, parseNodeKey);
