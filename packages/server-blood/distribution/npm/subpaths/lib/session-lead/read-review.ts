import { z } from 'zod';
import { evidenceSchema, reviewResult } from '../../lead-evidence.js';
import { binding } from '../../native.js';
import type * as API from '../../../contracts/lib/session-lead/read-review.js';

const snapshot = z.object({ id: z.string(), kind: z.enum(['board', 'question', 'reply', 'squad']), text: z.string().optional() });
const schemas = {
  evidenceSchema, reviewResult,
  sources: z.union([z.array(z.string()).transform(() => []), z.object({ sources: z.array(snapshot) }).transform(row => row.sources)]),
  stored: z.object({ at: z.number(), model: z.string(), variant: z.string().nullable(), evidence: z.string(), body: z.string() }),
};
const read = binding<(codecs: typeof schemas, ...args: Parameters<typeof API.readReview>) => ReturnType<typeof API.readReview>>('lead.readReview');
export const readReview: typeof API.readReview = (journal, owner) => read(schemas, journal, owner);
