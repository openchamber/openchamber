import { z } from 'zod';
import { binding } from '../../native.js';
import { isFromUser } from '../../session-input.js';
import type * as API from '../../../contracts/lib/session-lead/reply-turn.js';

const entries = z.record(z.string(), z.unknown());
const publication = z.object({ openchamber: z.object({ leadPublished: entries, leadReplies: entries }) });
const body = z.object({ text: z.string(), at: z.number() });
const answer = binding<(value: z.infer<typeof publication>['openchamber'] | undefined, id: string, schema: typeof body) =>
  ReturnType<typeof API.publishedAnswer>>('core.publishedAnswer');
type Records = Awaited<ReturnType<Parameters<typeof API.replyTurn>[0]['message']['list']>>['data'];
const scan = binding<(state: { id: string; started: boolean; outcome?: string }, records: Records, user: typeof isFromUser) =>
  Awaited<ReturnType<typeof API.replyTurn>> | null>('core.replyTurn');
export const publishedAnswer: typeof API.publishedAnswer = (metadata, id) =>
  answer(publication.safeParse(metadata).data?.openchamber, id, body);
export const replyTurn: typeof API.replyTurn = async (client, sessionID, id, signal) => {
  const state = { id, started: false };
  let cursor: string | undefined;
  do {
    const page = await client.message.list({ sessionID, limit: 50, ...(cursor ? { cursor } : { order: 'desc' }) }, { signal });
    const result = scan(state, page.data, isFromUser);
    if (result !== null) return result;
    cursor = page.cursor?.next ?? undefined;
  } while (cursor);
  return undefined;
};
