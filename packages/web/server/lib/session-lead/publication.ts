import { z } from 'zod';
import type { SessionClient } from '../openchamber-sessions/opencode-client-contract.js';
import type { LeadActionDependencies } from './actions.js';
import type { LeadJournal } from './journal.js';
import { REPLY_PREFIX, type createChatReplies } from './chat-replies.js';
import { readLead } from './metadata.js';
import { isFromUser, isPublishReminder, isTurnInput, type createPublishReminder, type UnseenTurn } from './publish-reminder.js';

const record = z.object({
  id: z.string(), type: z.string(), outcome: z.string().optional(), finish: z.string().optional(),
  error: z.unknown(), time: z.object({ created: z.number().optional(), completed: z.number().optional() }).optional(),
  content: z.unknown(), metadata: z.unknown().optional(),
});
type Message = z.infer<typeof record>;
const parts = z.array(z.object({ type: z.string(), text: z.string().optional() }));
const request = z.object({ owner: z.string(), anchor: z.string(), mark: z.number() });

const cardAnchorSchema = z.tuple([z.literal('card'), z.string(), z.string()]);
export const cardAnchor = (messageId: string, key: string) => JSON.stringify(['card', messageId, key]);
const readCardAnchor = (anchor: string) => {
  if (!anchor.startsWith('[')) return null;
  const [, messageId, key] = cardAnchorSchema.parse(JSON.parse(anchor));
  return { messageId, key };
};

interface Turn extends UnseenTurn {
  published: boolean;
  end: Message | undefined;
  reminded: boolean;
  fromUser: boolean;
  inputs: number;
}

const isStep = (message: Message) => !['idle', 'system', 'skill'].includes(message.type);

function requestedAnswer(anchor: Message, answer: Message | undefined, end: Message | undefined, laterInput: boolean) {
  if (!end) return undefined;
  if (anchor.type !== 'assistant' || (!laterInput && end.outcome !== 'succeeded')) return null;
  if (answer?.type !== 'assistant' || answer.error || answer.finish !== 'stop' || !answer.time?.completed) return null;
  const content = parts.parse(answer.content);
  return content.every(part => part.type !== 'tool') && content.some(part => part.type === 'text' && part.text?.trim()) ? answer.id : null;
}

export function publicationTarget(messages: Message[], anchor: string) {
  const index = messages.findIndex(message => message.id === anchor);
  const request = messages[index];
  if (!request) return null;
  const idle = messages.slice(0, index).findLastIndex(message => message.type === 'idle');
  const steps = messages.slice(idle + 1, index);
  return requestedAnswer(request, steps.findLast(isStep), messages[idle], steps.some(isTurnInput));
}

export function createPublications(journal: LeadJournal, client: (directory: string) => SessionClient,
  directoryOf: (id: string) => Promise<string | null>, update: LeadActionDependencies['updateMetadata'],
  remind: ReturnType<typeof createPublishReminder>, changedOverview?: (owner: string) => void,
  replay?: ReturnType<typeof createChatReplies>['replay']) {
  const owners = journal.publications;
  const stop = new AbortController();
  const running = new Set<string>();
  const again = new Set<string>();
  const settle = async (owner: string) => {
    const db = journal.database();
    const readRows = () => request.array().parse(db.all('SELECT * FROM lead_publications WHERE owner=?', [owner]));
    const requests = readRows();
    const pending = requests.filter(row => !row.anchor.startsWith(REPLY_PREFIX))
      .map(row => ({ ...row, card: readCardAnchor(row.anchor) }));
    const directory = await directoryOf(owner);
    if (!directory || stop.signal.aborted) return;
    if (requests.length !== pending.length) await replay?.(owner, directory);
    const rows = new Map<string, typeof pending>();
    for (const row of pending) {
      const id = row.card?.messageId ?? row.anchor;
      rows.set(id, [...rows.get(id) ?? [], row]);
    }
    const targets = new Map<string, string | null | undefined>();
    let nextStep: Message | undefined;
    const turns: Turn[] = [];
    let turn: Turn | undefined;
    let reminded = false;
    const startTurn = (end?: Message): Turn => ({ end, reminded, published: false, fromUser: false, inputs: 0, publishes: [], cards: [], mark: 0 });
    const unseen = ({ end, reminded: late, fromUser, publishes, cards, published }: Turn) => end?.outcome === 'succeeded' && !late && !fromUser && !published
      && publishes.every(anchor => !targets.get(anchor)) && publishes.length + cards.length > 0;
    let cursor: string | undefined;
    while (rows.size || (turn && unseen(turn))) {
      const page = await client(directory).message.list({ sessionID: owner, limit: 100, ...(cursor ? { cursor } : { order: 'desc' }) }, { signal: stop.signal });
      const history = record.array().parse(page.data);
      const sent = new Set(db.all(`SELECT anchor FROM lead_chat_replies WHERE owner=?
        AND anchor IN (SELECT value FROM json_each(?))`, [owner, JSON.stringify(history.map(message => message.id))]).map(row => row.anchor));
      for (const message of history) {
        if (message.type === 'idle') {
          turn = undefined;
          if (!rows.size) break;
          nextStep = undefined;
          turn = startTurn(message);
          turns.push(turn);
        }
        if (!turn) turns.push(turn = startTurn());
        if (turn.inputs && message.type === 'assistant' && message.finish === 'stop' && turn.end) {
          turn = startTurn({ ...turn.end, outcome: 'succeeded' });
          turns.push(turn);
        }
        if (sent.has(message.id)) turn.published = true;
        for (const { anchor, card, mark } of rows.get(message.id) ?? []) {
          turn.mark = mark;
          if (card) {
            turn.cards.push(card.key);
            targets.set(anchor, turn.end ? null : undefined);
          } else {
            turn.publishes.push(anchor);
            targets.set(anchor, requestedAnswer(message, nextStep, turn.end, turn.inputs > 0));
          }
        }
        rows.delete(message.id);
        if (isTurnInput(message)) {
          turn.inputs += 1;
          if (isFromUser(message)) turn.fromUser = true;
          if (isPublishReminder(message)) turn.reminded = reminded = true;
        }
        if (!rows.size && !unseen(turn)) break;
        if (isStep(message)) nextStep = message;
      }
      cursor = page.cursor?.next ?? undefined;
      if (!cursor) break;
    }
    for (const { anchor, mark } of pending) {
      const id = targets.get(anchor);
      if (stop.signal.aborted) return;
      if (id) {
        const result = await update(owner, current => readLead(current)?.at === mark
          ? { openchamber: { leadPublished: { [id]: true } } } : null, directory);
        if (result.changed) changedOverview?.(owner);
      }
    }
    if (stop.signal.aborted) return;
    const missed = turns.filter(item => item.inputs && unseen(item));
    const end = missed[0]?.end;
    if (end) {
      const known = new Set(pending.map(({ anchor }) => anchor));
      if (readRows().some(({ anchor }) => !known.has(anchor))) return;
      await remind(owner, directory, end, missed, stop.signal);
      if (stop.signal.aborted) return;
    }
    for (const { anchor } of pending) {
      if (targets.has(anchor) && targets.get(anchor) === undefined) continue;
      db.run('DELETE FROM lead_publications WHERE owner=? AND anchor=?', [owner, anchor]);
    }
    if (!db.get('SELECT 1 FROM lead_publications WHERE owner=?', [owner])) owners.delete(owner);
  };
  const idle = (owner: string) => {
    if (!owners.has(owner)) return;
    if (running.has(owner)) { again.add(owner); return; }
    running.add(owner);
    void settle(owner).catch(() => {
      if (!stop.signal.aborted) console.warn('[session-lead] Could not reconcile a pending publication');
    }).finally(() => {
      running.delete(owner);
      if (again.delete(owner) && !stop.signal.aborted) idle(owner);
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
