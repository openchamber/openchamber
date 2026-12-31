import { z } from 'zod';
import { assignmentSchema } from './assignment.js';
import { DISPATCH_RESULT_SOURCE, REPORT_CAUSES } from './message.js';
import { remoteEntryOwnerSchema } from './remote-owner.js';
import { REPORT_STATES, waitNoteSchema } from './report.js';
import { statusEntryFields } from './status-delivery.js';
import { afterIdleSchema, timeSchema as stamp, sessionIdSchema as sessionId } from './registration-recovery.js';
import { providerState } from './provider-recovery.js';
export type { DispatchEntry, DispatchRegistration, ParentMessage } from '../../../contracts/lib/dispatch-results/runtime.js';
const minted = z.string().regex(/^msg_[A-Za-z0-9]{8,64}$/).optional();
const flag = z.literal(true).optional();
const id = z.string().min(1);
export const entrySchema = z.object({
  id, parentSessionId: sessionId, sessionId, dispatchedAt: stamp, afterIdleId: afterIdleSchema.optional(),
  provider: providerState.optional(), deliveryProblem: flag,
  messageId: minted, reportId: minted, follow: flag, awaitingTurn: flag, targetIdleId: id.optional(),
  held: z.object({ since: stamp, bodies: z.array(z.string()).min(1), asked: flag, askedNow: flag }).optional(),
  watching: flag, remoteOwner: remoteEntryOwnerSchema.optional(), closing: flag, lastMessage: flag, chosenByAuto: flag,
  outgoing: z.object({
    text: z.string(), description: z.string(),
    metadata: z.object({ source: z.literal(DISPATCH_RESULT_SOURCE), sessionID: z.string(), assignment: assignmentSchema.optional(),
      state: z.enum(['completed', 'error', 'cancelled']), status: z.enum(REPORT_STATES).optional(), title: z.string().optional(),
      wakesLead: flag, cause: z.enum(REPORT_CAUSES).optional().catch(undefined), wait: waitNoteSchema.optional() }),
  }).optional(),
  ...statusEntryFields,
});
