import { z } from 'zod';
import type { SessionClient } from '../openchamber-sessions/opencode-client-contract.js';
import type { SessionMetadata } from '@opencode/client';
import { isFromUser } from './publish-reminder.js';

const publication = z.object({
  openchamber: z.object({
    leadPublished: z.record(z.string(), z.unknown()),
    leadReplies: z.record(z.string(), z.unknown()),
  }),
});
const body = z.object({ text: z.string(), at: z.number() });

export function publishedAnswer(metadata: SessionMetadata | undefined, id: string) {
  const values = publication.safeParse(metadata).data?.openchamber;
  if (values?.leadPublished[id] !== true) return;
  const result = body.safeParse(values.leadReplies[id]);
  if (result.success) return { id, text: result.data.text, completed: result.data.at };
}

export async function replyTurn(client: SessionClient, sessionID: string, id: string, signal: AbortSignal) {
  const anchor = id.slice(0, id.lastIndexOf('_published_'));
  let cursor: string | undefined;
  let outcome: string | undefined;
  let started = false;
  do {
    const page = await client.message.list({ sessionID, limit: 50, ...(cursor ? { cursor } : { order: 'desc' }) }, { signal });
    for (const item of page.data) {
      if (item.type.endsWith('-switched') || item.type === 'compaction') continue;
      if (item.type === 'idle') {
        if (started) return;
        outcome = item.outcome;
      } else if (item.type === 'assistant' && item.id === anchor) {
        return { outcome, created: item.time?.created };
      } else if ((item.type === 'user' || item.type === 'synthetic') && isFromUser(item)) return;
      started = true;
    }
    cursor = page.cursor?.next ?? undefined;
  } while (cursor);
  return;
}
