import { z } from 'zod';
import { binding } from '../../native.js';
import { parseNodeKey } from '../nodes/paths.js';
import { asNonEmptyString } from '../shared/guards.js';
import type * as API from '../../../contracts/lib/openchamber-control/assignment.js';
export type * from '../../../contracts/lib/openchamber-control/assignment.js';

type Pending = { owner: string | null; sent: number };
type Options = Parameters<typeof API.withAssignment>[1];
const receipt = z.object({ assignmentId: z.string(), sessionId: z.string(), directory: z.string() });
const start = binding<(action: string, options: Options, now: () => number, trim: typeof asNonEmptyString) =>
  Pending | null>('core.assignmentStart');
const finish = binding<<Result>(pending: Pending, lead: API.AssignmentActions | null, schema: typeof receipt, result: Result,
  parse: typeof parseNodeKey) => void>('core.assignmentFinish');
export const withAssignment: typeof API.withAssignment = async (action, options, lead, now, run) => {
  const pending = start(action, options, now, asNonEmptyString);
  if (!pending) return run();
  const result = await run();
  finish(pending, lead, receipt, result, parseNodeKey);
  return result;
};
