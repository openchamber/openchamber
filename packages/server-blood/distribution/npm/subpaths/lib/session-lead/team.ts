import { z } from 'zod';
import { binding } from '../../native.js';
import { sessionTokenCount } from '../session-index/index.js';
import { trackBackground } from './background.js';
import { replySchema } from './journal.js';
import type * as API from '../../../contracts/lib/session-lead/team.js';
export type * from '../../../contracts/lib/session-lead/team.js';

const text = z.string();
const api = {
  trackBackground, replySchema,
  info: z.object({ parentID: text.optional(), title: text.optional(), time: z.object({ created: z.number() }).optional() }),
  usage: z.object({ tokens: sessionTokenCount, cost: z.number().nonnegative() }),
  inbox: z.object({ type: z.literal('session.inbox.enqueued'), data: z.object({ sessionID: text, inboxID: text,
    item: z.object({ type: text, payload: z.object({ metadata: z.looseObject({}).optional() }).optional() }),
  }) }),
  sender: z.object({ openchamber: z.object({ promptedBy: z.object({ sessionID: text }) }) }),
};
type Create = typeof API.createLeadTeam;
const create = binding<(options: Parameters<Create>[0], deps: typeof api) => ReturnType<Create>>('lead.team');
export const createLeadTeam: Create = options => create(options, api);
