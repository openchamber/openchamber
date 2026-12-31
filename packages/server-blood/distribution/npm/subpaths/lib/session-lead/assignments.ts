import { z } from 'zod';
import { binding } from '../../native.js';
import { assignmentSchema } from '../dispatch-results/assignment.js';
import type * as API from '../../../contracts/lib/session-lead/assignments.js';
export type { Interval } from '../../../contracts/lib/session-lead/assignments.js';

const dispatch = z.object({
  id: z.string(), member: z.string(), direction: z.string().nullable(), sent: z.number(), superseded: z.number().nullable(), rowid: z.number(),
});
type History = typeof API.assignmentHistory;
const history = binding<(schema: typeof dispatch, measurement: typeof assignmentSchema, ...args: Parameters<History>) => ReturnType<History>>('lead.assignmentHistory');
export const assignmentHistory: History = history.bind(null, dispatch, assignmentSchema);
