import { randomUUID } from 'node:crypto';
import { z } from 'zod';
import { binding } from '../../native.js';
import { openOrchestrator } from '../orchestrator/database.js';
import { openDigest } from './metadata.js';
import type * as API from '../../../contracts/lib/session-lead/journal.js';
export { decisionInput, pageInput, replySchema } from '../../lead-input.js';
export type { LeadJournal } from '../../../contracts/lib/session-lead/journal.js';

const text = z.string().trim().min(1);
const decision = z.object({
  directionId: text.optional(), id: text, at: z.number(), topic: text, decision: text, reason: text.nullable(),
  authority: z.enum(['lead', 'user']), supersedes: text.optional(), messageId: text.optional(),
  questionRevision: text.optional(), question: z.string().optional(), note: text.optional(),
});
const api = { openOrchestrator, openDigest, randomUUID, text, decision, decisions: decision.array(), raw: z.string(), sequence: z.number() };
const create = binding<(boundary: typeof api, ...args: Parameters<typeof API.createLeadJournal>) => API.LeadJournal>('lead.journal');
export const createLeadJournal: typeof API.createLeadJournal = (dataDir, error) => create(api, dataDir, error);
