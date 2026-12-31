import { parseGuestIconRef } from '@openchamber/sdk';
import { z } from 'zod';
import { binding } from '../../native.js';
import { decisionInput, leadFieldError, pageInput, replySchema } from '../../lead-input.js';
import { createKeyedSerializer } from '../shared/keyed-serializer.js';
import { readReview } from './read-review.js';
import { changeWake, type Wakes, type WorkBoard } from '../work-board/wakes.js';
import { briefFill } from './brief-document.js';
import { answeredAfter, applyDigestChanges, digestForLead, digestPatch, LEAD_BOT_KEYS, LEAD_COLOR_KEYS,
  LEAD_HEX_COLOR, LEAD_NO_COLOR, openDigest, parseDigestInput, readLead, sectionInputSchema } from './metadata.js';
import type * as API from '../../../contracts/lib/session-lead/actions.js';
export type * from '../../../contracts/lib/session-lead/actions.js';
export { leadFieldError };

const id = z.string().min(1);
const locale = z.string().max(64).optional();
const sessionId = z.string();
const keys = z.array(z.string()).optional();
const boundary = {
  changeWake,
  parseGuestIconRef, readReview, briefFill, answeredAfter, applyDigestChanges, digestForLead, digestPatch,
  LEAD_BOT_KEYS, LEAD_COLOR_KEYS, LEAD_NO_COLOR, openDigest, parseDigestInput, readLead, leadFieldError,
  pageInput, decisionInput, decisionKeys: decisionInput.keyof().options,
  handover: z.object({ sessionId: id, leadId: id }),
  answer: z.object({ sessionId: id, add: keys, remove: keys, messageId: id.optional(), reply: replySchema.optional(), confirm: z.literal(true).optional() }),
  avatar: z.object({ sessionId: id, at: z.number().finite(), icon: z.string(),
    color: z.union([z.enum(LEAD_COLOR_KEYS), z.string().regex(LEAD_HEX_COLOR).transform(hex => hex.toLowerCase())]).nullable() }),
  digest: z.object({ questions: sectionInputSchema, tracks: sectionInputSchema, suggestions: sectionInputSchema }),
  pool: z.object({ sessionId: id, poolId: id, key: id.optional(), selectedKey: id.optional(), artifactId: z.uuid().optional(), messages: z.boolean().optional() })
    .refine(({ key, selectedKey, artifactId, messages }) => (!artifactId || (key && !selectedKey)) && (!messages || (!key && !selectedKey))),
  strategy: z.object({ sessionId, enabled: z.boolean(), locale }),
  refresh: z.object({ sessionId, locale }),
  overview: z.object({ compact: z.boolean().optional(), directionId: id.optional(), locale }),
};
type Actions = ReturnType<typeof API.createLeadActions>;
type Args = Parameters<Actions['execute']>;
type Execute = (action: string, input: Args[1] & { wakeOnDone?: boolean | { note?: string } }, contextSessionId: Args[2], anchor?: string, wakes?: Wakes) => Promise<Awaited<ReturnType<Actions['execute']>> | Awaited<ReturnType<typeof changeWake>>>;
type Dependencies = Omit<API.LeadActionDependencies, 'board'> & { board: API.LeadActionDependencies['board'] | WorkBoard };
type Current = Omit<Actions, 'execute'> & { execute: Actions['execute'] & Execute };
const create = binding<(deps: Dependencies, api: typeof boundary, order: ReturnType<typeof createKeyedSerializer<string>>) => Current>('lead.actions');
export const createLeadActions = (deps: Dependencies): Current => create(deps, boundary, createKeyedSerializer());
