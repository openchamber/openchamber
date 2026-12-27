import { z } from 'zod';
import { parseNodeKey } from '../nodes/paths.js';
import type { BudgetRuntime } from '../budgets/runtime.js';
import type { createLeadActions } from '../session-lead/actions.js';
import { asNonEmptyString } from '../shared/guards.js';
import type { ControlInput } from './contracts.js';
import { OpenChamberControlError } from './error.js';
import type { ControlOptions } from './service.js';

export type AssignmentActions = ReturnType<typeof createLeadActions> & { eligible: (id: string) => boolean; budgets?: (() => Pick<BudgetRuntime, 'dispatch'>) | undefined };
const receipt = z.object({ assignmentId: z.string(), sessionId: z.string(), directory: z.string() });

export async function withAssignment<T>(action: string, input: ControlInput, options: ControlOptions,
  lead: AssignmentActions | null, now: () => number, projectDirectory: (projectId: string) => Promise<string | null>, run: () => Promise<T>) {
  if (options.hubCaller || !['session.create', 'session.send', 'session.fork'].includes(action)) return run();
  const owner = asNonEmptyString(options.contextSessionId);
  const direction = asNonEmptyString(input.directionId);
  if (input.directionId !== undefined) {
    if (!owner || !direction || !lead || !asNonEmptyString(input.prompt) || input.wait === true
      || (action === 'session.create' ? input.ownWork !== true || input.returnResult === false : input.returnResult !== true)) {
      throw new OpenChamberControlError('directionId needs a lead prompt with ownWork on create or returnResult on send or fork', 400);
    }
    await lead.checkDirection(owner, direction);
  }
  const sent = now();
  const result = await (lead?.budgets ? lead.budgets().dispatch(action, input, owner, projectDirectory, run) : run());
  if (owner && lead && (direction || lead.eligible(owner))) {
    const landed = receipt.safeParse(result).data;
    if (landed) {
      const node = parseNodeKey(landed.directory);
      lead.assign(owner, landed.assignmentId, node ? `${node.nodeId}:${landed.sessionId}` : landed.sessionId, direction, sent);
    }
  }
  return result;
}
