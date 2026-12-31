import { z } from 'zod';
import { binding } from '../../native.js';
import { createKeyedSerializer } from '../shared/keyed-serializer.js';
import { readLead } from './metadata.js';
import { isFromUser } from './publish-reminder.js';
import { replyTurn } from './reply-turn.js';
import type * as API from '../../../contracts/lib/session-lead/chat-replies.js';
export type * from '../../../contracts/lib/session-lead/chat-replies.js';

export const REPLY_PREFIX = 'reply:';
const text = z.string();
const author = z.object({
  agent: text, model: z.object({ id: text, providerID: text, variant: text.optional() })
    .transform(({ id, providerID, variant }) => variant === undefined ? { id, providerID } : { id, providerID, variant }),
});
const message = author.extend({
  id: text, type: z.literal('assistant'), finish: z.literal('stop'),
  time: z.object({ created: z.number(), completed: z.number() }),
  content: z.tuple([z.object({ type: z.literal('text'), text })]),
});
const cursor = z.object({ order: z.enum(['asc', 'desc']) });
const boundary = {
  author, text, stored: text.transform(value => message.parse(JSON.parse(value))), ids: text.array(),
  isFromUser, readLead, replyTurn, decode: (token: string) => cursor.parse(JSON.parse(Buffer.from(token, 'base64url').toString())),
};
type Create = typeof API.createChatReplies;
const create = binding<(api: typeof boundary, order: ReturnType<typeof createKeyedSerializer<string>>, ...args: Parameters<Create>) => ReturnType<Create>>('lead.replies');
export const createChatReplies: Create = (journal, client, update, changed, error, broadcast, notify, queued, recovered) =>
  create(boundary, createKeyedSerializer(), journal, client, update, changed, error, broadcast, notify, queued, recovered);
