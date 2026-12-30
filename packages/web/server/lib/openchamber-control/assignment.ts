import { z } from 'zod';
import { parseNodeKey } from '../nodes/paths.js';
import type { createLeadActions } from '../session-lead/actions.js';
import { asNonEmptyString } from '../shared/guards.js';
import type { ControlOptions } from './service.js';

export type AssignmentActions = ReturnType<typeof createLeadActions> & { eligible: (id: string) => boolean };
const receipt = z.object({ assignmentId: z.string(), sessionId: z.string(), directory: z.string() });

export async function withAssignment<T>(action: string, options: ControlOptions,
  lead: AssignmentActions | null, now: () => number, run: () => Promise<T>) {
  if (options.hubCaller || !['session.create', 'session.send', 'session.fork'].includes(action)) return run();
  const owner = asNonEmptyString(options.contextSessionId);
  const sent = now();
  const result = await run();
  if (owner && lead?.eligible(owner)) {
    const landed = receipt.safeParse(result).data;
    if (landed) {
      const node = parseNodeKey(landed.directory);
      lead.assign(owner, landed.assignmentId, node ? `${node.nodeId}:${landed.sessionId}` : landed.sessionId, null, sent);
    }
  }
  return result;
}
