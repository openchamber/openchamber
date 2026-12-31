import { z } from 'zod';
import { binding } from '../../native.js';
import { REPLY_PREFIX } from './chat-replies.js';
import { readLead } from './metadata.js';
import { isFromUser, isPublishReminder, isTurnInput } from './publish-reminder.js';
import type * as API from '../../../contracts/lib/session-lead/publication.js';

const text = z.string();
const parts = z.array(z.object({ type: text, text: text.optional() }));
const schemas = {
  parts, isTurnInput, isFromUser, isPublishReminder, readLead, text, REPLY_PREFIX,
  card: z.tuple([z.literal('card'), text, text]),
  rows: z.array(z.object({ owner: text, anchor: text, mark: z.number() })),
  history: z.array(z.object({
    id: text, type: text, outcome: text.optional(), finish: text.optional(), error: z.unknown(),
    time: z.object({ created: z.number().optional(), completed: z.number().optional() }).optional(),
    content: z.unknown(), metadata: z.unknown().optional(),
  })),
};
export const cardAnchor: typeof API.cardAnchor = (messageId, key) => JSON.stringify(['card', messageId, key]);
type Target = typeof API.publicationTarget;
const target = binding<(api: typeof schemas, ...args: Parameters<Target>) => ReturnType<Target>>('lead.publicationTarget');
export const publicationTarget: Target = (messages, anchor) => target(schemas, messages, anchor);
type Create = typeof API.createPublications;
const create = binding<(api: typeof schemas, ...args: Parameters<Create>) => ReturnType<Create>>('lead.publications');
export const createPublications: Create = create.bind(null, schemas);
