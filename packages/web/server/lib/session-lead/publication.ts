import { z } from 'zod';
import type { SessionClient } from '../openchamber-sessions/opencode-client-contract.js';
import type { LeadActionDependencies } from './actions.js';
import type { LeadJournal } from './journal.js';
import { readLead } from './metadata.js';

const record = z.object({
  id: z.string(), type: z.string(), outcome: z.string().optional(), finish: z.string().optional(),
  error: z.unknown(), time: z.object({ completed: z.number().optional() }).optional(),
  content: z.unknown(),
});
const parts = z.array(z.object({ type: z.string(), text: z.string().optional() }));
const request = z.object({ owner: z.string(), anchor: z.string(), mark: z.number() });

export function publicationTarget(messages: z.infer<typeof record>[], anchor: string) {
  const index = messages.findIndex(message => message.id === anchor);
  if (index < 0) return null;
  const idle = messages.slice(0, index).findLastIndex(message => message.type === 'idle');
  if (idle < 0) return undefined;
  if (messages[idle]?.outcome !== 'succeeded' || messages[index]?.type !== 'assistant') return null;
  const steps = messages.slice(idle + 1, index).filter(message => !['system', 'skill'].includes(message.type));
  const answer = steps[0];
  if (steps.length !== 1 || answer?.type !== 'assistant' || answer.error || answer.finish !== 'stop' || !answer.time?.completed) return null;
  const content = parts.parse(answer.content);
  return content.every(part => part.type !== 'tool') && content.some(part => part.type === 'text' && part.text?.trim()) ? answer.id : null;
}

export function createPublications(journal: LeadJournal, client: (directory: string) => SessionClient,
  directoryOf: (id: string) => Promise<string | null>, update: LeadActionDependencies['updateMetadata']) {
  const owners = journal.publications;
  const stop = new AbortController();
  const settle = async (owner: string) => {
    const db = journal.database();
    const pending = request.array().parse(db.all('SELECT * FROM lead_publications WHERE owner=?', [owner]));
    const directory = await directoryOf(owner);
    if (!directory || stop.signal.aborted) return;
    for (const { anchor, mark } of pending) {
      const messages: z.infer<typeof record>[] = [];
      let cursor: string | undefined;
      do {
        const page = await client(directory).message.list({ sessionID: owner, limit: 100, ...(cursor ? { cursor } : { order: 'desc' }) }, { signal: stop.signal });
        messages.push(...record.array().parse(page.data));
        cursor = page.cursor?.next ?? undefined;
      } while (cursor && !messages.some(message => message.id === anchor));
      const id = publicationTarget(messages, anchor);
      if (id === undefined || stop.signal.aborted) continue;
      if (id) await update(owner, current => readLead(current)?.at === mark
        ? { openchamber: { leadPublished: { [id]: true } } } : null, directory);
      if (stop.signal.aborted) return;
      db.run('DELETE FROM lead_publications WHERE owner=? AND anchor=?', [owner, anchor]);
    }
    if (!stop.signal.aborted && !db.get('SELECT 1 FROM lead_publications WHERE owner=?', [owner])) owners.delete(owner);
  };
  const idle = (owner: string) => {
    if (owners.has(owner)) void settle(owner).catch(() => {
      if (!stop.signal.aborted) console.warn('[session-lead] Could not reconcile a pending publication');
    });
  };
  const recover = () => {
    for (const row of journal.database().all('SELECT DISTINCT owner FROM lead_publications')) {
      const owner = z.string().parse(row.owner);
      owners.add(owner);
      idle(owner);
    }
  };
  return { idle, recover, stop: () => stop.abort() };
}
