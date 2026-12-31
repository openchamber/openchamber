import { z } from 'zod';
import { REPORT_STATES, waitNoteSchema } from './lib/dispatch-results/report.js';
import { assignmentSchema } from './lib/dispatch-results/assignment.js';
import { binding } from './native.js';

const count = z.number().int().nonnegative();
const text = z.string().optional();
const evidence = z.object({
  assignment: assignmentSchema.optional(), lastReply: text, wait: waitNoteSchema.optional(),
  id: z.string(), at: count, source: z.enum(['session', 'quota', 'pool']), state: z.string(), text: z.string(),
  sessionId: text, title: text, machine: text, machineId: text, poolId: text, watchId: text, batchId: text,
  queue: z.object({ done: count, total: count, running: count, blocked: count }).optional(),
});
type Evidence = z.infer<typeof evidence>;
const normalize = binding<(item: Evidence, states: readonly string[]) => Evidence>('lead.evidence');
export const evidenceSchema = evidence.transform(row => normalize(row, REPORT_STATES));

const phrase = z.string().trim().min(1).max(600);
export const reviewResult = z.strictObject({
  recommendations: z.array(z.strictObject({
    kind: z.enum(['method', 'waiting', 'capacity']), action: phrase, reason: phrase, check: phrase,
    evidenceIds: z.array(z.string().min(1).max(250)).min(1).max(5), objectiveQuote: phrase.optional(),
    taskKey: phrase.optional(), feasibilityQuote: phrase.optional(),
  })).max(4),
});
