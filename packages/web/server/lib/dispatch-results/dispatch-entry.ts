import { z } from 'zod';
import type { SentPrompt } from './asked.js';
import { assignmentSchema } from './assignment.js';
import { DISPATCH_RESULT_SOURCE, REPORT_CAUSES } from './message.js';
import { providerState, type Handoff } from './provider-recovery.js';
import { afterIdleSchema, sessionIdSchema, timeSchema } from './registration-recovery.js';
import { remoteEntryOwnerSchema, type RemoteEntryOwner } from './remote-owner.js';
import { REPORT_STATES, waitNoteSchema } from './report.js';
import { statusEntryFields } from './status-delivery.js';

const messageIdSchema = z.string().regex(/^msg_[A-Za-z0-9]{8,64}$/);

export const entrySchema = z.object({
  provider: providerState.optional(),
  id: z.string().min(1),
  parentSessionId: sessionIdSchema,
  sessionId: sessionIdSchema,
  dispatchedAt: timeSchema,
  afterIdleId: afterIdleSchema.optional(),
  messageId: messageIdSchema.optional(),
  reportId: messageIdSchema.optional(),
  follow: z.literal(true).optional(),
  awaitingTurn: z.literal(true).optional(),
  deliveryProblem: z.literal(true).optional(),
  targetIdleId: z.string().min(1).optional(),
  held: z.object({
    since: timeSchema,
    bodies: z.array(z.string()).min(1),
    asked: z.literal(true).optional(),
    askedNow: z.literal(true).optional(),
  }).optional(),
  watching: z.literal(true).optional(),
  remoteOwner: remoteEntryOwnerSchema.optional(),
  closing: z.literal(true).optional(),
  lastMessage: z.literal(true).optional(),
  chosenByAuto: z.literal(true).optional(),
  outgoing: z.object({
    text: z.string(),
    description: z.string(),
    metadata: z.object({
      source: z.literal(DISPATCH_RESULT_SOURCE),
      sessionID: z.string(),
      assignment: assignmentSchema.optional(),
      state: z.enum(['completed', 'error', 'cancelled']),
      status: z.enum(REPORT_STATES).optional(),
      title: z.string().optional(),
      wakesLead: z.literal(true).optional(),
      cause: z.enum(REPORT_CAUSES).optional().catch(undefined),
      wait: waitNoteSchema.optional(),
    }),
  }).optional(),
  ...statusEntryFields,
});

export type DispatchEntry = z.infer<typeof entrySchema>;

export interface DispatchRegistration {
  handoff?: Handoff;
  parentSessionId: string;
  sessionId: string;
  dispatchedAt: number;
  afterIdleId?: string | null;
  remoteOwner?: RemoteEntryOwner;
  follow?: boolean;
  chosenByAuto?: true;
  prompt?: SentPrompt;
}

export type ParentMessage = Pick<DispatchRegistration, 'parentSessionId' | 'sessionId' | 'dispatchedAt' | 'remoteOwner' | 'handoff'> & { prompt: SentPrompt };
