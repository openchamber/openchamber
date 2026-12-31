import { z } from 'zod';
import type { SessionClient } from '../openchamber-sessions/opencode-client-contract.js';
import type { PublicQueuedItem } from '../message-queue/runtime.js';
import { isRecord, isString } from '../shared/object-guards.js';
import type { LeadActionDependencies } from './actions.js';
import type { LeadJournal } from './journal.js';
import { readLead } from './metadata.js';
import { isFromUser } from './publish-reminder.js';
import { createKeyedSerializer } from '../shared/keyed-serializer.js';
import { replyTurn } from './reply-turn.js';

const author = z.object({
  agent: z.string(), model: z.object({ id: z.string(), providerID: z.string(), variant: z.string().optional() })
    .transform(({ id, providerID, variant }) => variant === undefined ? { id, providerID } : { id, providerID, variant }),
});
const reply = author.extend({
  id: z.string(), type: z.literal('assistant'), finish: z.literal('stop'),
  time: z.object({ created: z.number(), completed: z.number() }),
  content: z.tuple([z.object({ type: z.literal('text'), text: z.string() })]),
});
type Reply = z.infer<typeof reply>;
const stored = z.string().transform(body => reply.parse(JSON.parse(body)));
const descending = (query: { order?: unknown; cursor?: unknown }) => {
  if (!isString(query.cursor)) return query.order !== 'asc';
  const cursor = z.object({ order: z.enum(['asc', 'desc']) }).parse(JSON.parse(Buffer.from(query.cursor, 'base64url').toString()));
  return cursor.order !== 'asc';
};

function events(sessionID: string, directory: string, message: Reply) {
  const { id, agent, model, time, content } = message;
  const step = { sessionID, assistantMessageID: id };
  const common = { created: time.created, location: { directory } };
  return [
    { ...common, id: `evt_${id}_start`, type: 'session.step.started', data: { ...step, agent, model, started: time.created } },
    { ...common, id: `evt_${id}_text`, type: 'session.text.ended', data: { ...step, ordinal: 0, text: content[0].text } },
    { ...common, id: `evt_${id}_end`, type: 'session.step.ended', data: { ...step, finish: 'stop' } },
  ];
}
export type ChatReplyEvent = ReturnType<typeof events>[number];
export type QueuedMessages = (owner: string) => Promise<readonly PublicQueuedItem[]>;
export const REPLY_PREFIX = 'reply:';

async function readTurn(client: SessionClient, sessionID: string, anchor: string) {
  const signal = AbortSignal.timeout(10_000);
  const delivered: [string, string][] = [];
  let caller: z.infer<typeof author> | undefined;
  let turn: string | undefined;
  let started = 0;
  let direct = false;
  let cursor: string | undefined;
  history: do {
    const page = await client.message.list({ sessionID, limit: 50, ...(cursor ? { cursor } : { order: 'desc' }) }, { signal });
    for (const message of page.data) {
      if (message.type === 'idle') break history;
      if (message.type === 'assistant') {
        if (message.id === anchor) caller = author.parse(message);
        else if (caller && turn && (message.finish === 'stop' || message.error)) break history;
      }
      if (message.type !== 'user' && message.type !== 'synthetic') continue;
      if (caller) {
        turn = message.id;
        started = message.time?.created ?? 0;
        if (isFromUser(message)) direct = true;
      } else if (isFromUser(message)) delivered.push([message.id, message.text ?? '']);
    }
    cursor = page.cursor?.next ?? undefined;
  } while (cursor);
  if (!caller || !turn) throw new Error('Could not identify the calling turn. Retry lead.publish.');
  const arrived = new Map(delivered.reverse());
  if (!direct) {
    for (const item of await client.session.inbox.list({ sessionID }, { signal })) {
      if (item.type !== 'user' && item.type !== 'synthetic') continue;
      if (item.time?.created < started) continue;
      if (isFromUser({ type: item.type, metadata: item.payload.metadata })) arrived.set(item.id, item.payload.text ?? '');
    }
  }
  return { caller, turn, started, direct, arrived };
}

export function createChatReplies(journal: LeadJournal, client: (directory: string) => SessionClient,
  update: LeadActionDependencies['updateMetadata'], changed: (owner: string) => void,
  error: LeadActionDependencies['createError'], broadcast?: (event: ChatReplyEvent, route: { directory: string }) => void,
  notify?: (owner: string, id: string, text: string) => void, queued?: QueuedMessages,
  recovered?: (owner: string, directory: string) => void) {
  const serialize = createKeyedSerializer();
  const deferred = new Map<string, () => void>();
  const get = (owner: string, id: string) => {
    const row = journal.database().get('SELECT body FROM lead_chat_replies WHERE owner=? AND id=?', [owner, id]);
    return row ? stored.parse(row.body) : undefined;
  };
  const has = (owner: string) => Boolean(journal.database().get('SELECT 1 FROM lead_chat_replies WHERE owner=? LIMIT 1', [owner]));
  const announce = (owner: string, directory: string, message: Reply) => {
    for (const event of events(owner, directory, message)) broadcast?.(event, { directory });
    changed(owner);
  };
  const page = (owner: string, payload: { data: unknown[] }, query: { order?: unknown; cursor?: unknown }) => {
    const ids = payload.data.flatMap(item => isRecord(item) && item.type === 'assistant' && isString(item.id) ? [item.id] : []);
    if (!ids.length) return payload;
    const rows = journal.database().all(`SELECT anchor,body FROM lead_chat_replies WHERE owner=?
      AND anchor IN (SELECT value FROM json_each(?)) ORDER BY id`, [owner, JSON.stringify(ids)]);
    if (!rows.length) return payload;
    const byAnchor = new Map<string, Reply[]>();
    for (const row of rows) {
      const anchor = z.string().parse(row.anchor);
      const list = byAnchor.get(anchor) ?? [];
      list.push(stored.parse(row.body));
      byAnchor.set(anchor, list);
    }
    const desc = descending(query);
    return { ...payload, data: payload.data.flatMap(item => {
      const list = isRecord(item) && isString(item.id) ? byAnchor.get(item.id) : undefined;
      return list ? (desc ? [...list.reverse(), item] : [item, ...list]) : [item];
    }) };
  };
  const pending = (owner: string) => journal.publications.has(owner) && Boolean(journal.database().get(
    "SELECT 1 FROM lead_publications WHERE owner=? AND anchor LIKE 'reply:%' LIMIT 1", [owner]));
  const deferIdle = (owner: string, resume: () => void) => {
    if (!pending(owner)) return false;
    deferred.set(owner, resume);
    return true;
  };
  const deliver = async (owner: string, directory: string, next?: { message: Reply; anchor: string; mark: number }) => {
    const db = journal.database();
    const waiting = db.all(`SELECT r.body,p.mark FROM lead_chat_replies r JOIN lead_publications p
      ON r.owner=p.owner AND p.anchor=? || r.id WHERE r.owner=? ORDER BY r.rowid`, [REPLY_PREFIX, owner])
      .map(row => ({ message: stored.parse(row.body), mark: row.mark }));
    if (!next && !waiting.length) return false;
    const batch = next ? [...waiting, next] : waiting;
    const last = batch.at(-1);
    if (!last) return false;
    const sent: Reply[] = [];
    await update(owner, current => {
      const mark = readLead(current)?.at;
      if (next && next.mark !== mark) throw error('This session stopped being that lead. Nothing was published.', 409);
      if (next) db.transaction(() => {
        db.run('INSERT INTO lead_chat_replies VALUES(?,?,?,?)', [owner, next.anchor, next.message.id, JSON.stringify(next.message)]);
        journal.stagePublication(owner, REPLY_PREFIX + next.message.id, next.mark);
      });
      const leadPublished: Record<string, true> = {};
      const leadReplies: Record<string, { text: string; at: number }> = {};
      for (const item of batch) {
        if (item.mark !== mark) continue;
        const { id, content, time } = item.message;
        leadPublished[id] = true;
        leadReplies[id] = { text: content[0].text, at: time.created };
        sent.push(item.message);
      }
      return sent.length ? { openchamber: { leadPublished, leadReplies } } : null;
    }, directory);
    const turn = !next && await replyTurn(client(directory), owner, last.message.id, AbortSignal.timeout(10_000));
    db.transaction(() => {
      for (const { message } of batch) db.run('DELETE FROM lead_publications WHERE owner=? AND anchor=?', [owner, REPLY_PREFIX + message.id]);
    });
    if (!db.get('SELECT 1 FROM lead_publications WHERE owner=?', [owner])) journal.publications.delete(owner);
    for (const message of sent) announce(owner, directory, message);
    const latest = sent.at(-1);
    const resume = deferred.get(owner);
    deferred.delete(owner);
    if (latest && (next || turn && (!turn.outcome || turn.outcome === 'succeeded'))) {
      notify?.(owner, latest.id, latest.content[0].text);
      if (!resume && turn && turn.outcome === 'succeeded') recovered?.(owner, directory);
    }
    resume?.();
    return true;
  };
  const publish = async (owner: string, directory: string, mark: number, anchor: string, text?: string) => {
    if (text !== undefined && (!text.trim() || Array.from(text).length > 32_000)) throw error('Pass 1 to 32,000 characters of Markdown in text.', 400);
    const { caller, direct, turn, started, arrived } = await readTurn(client(directory), owner, anchor);
    if (direct) return { published: false, instruction: 'Your reply already appears in Chat. Answer the user normally.' };
    if (text === undefined) {
      const saved = journal.database().get('SELECT id FROM lead_chat_replies WHERE owner=? AND anchor=? ORDER BY rowid DESC LIMIT 1', [owner, anchor]);
      if (saved) {
        const messageId = String(saved.id);
        const queued = journal.database().get('SELECT 1 FROM lead_publications WHERE owner=? AND anchor=?', [owner, REPLY_PREFIX + messageId]);
        return queued ? { pending: true, messageId, instruction: 'The reply is saved. OpenChamber will retry delivery. Do not send it again.' }
          : { published: true, messageId };
      }
      journal.stagePublication(owner, anchor, mark);
      return { pending: true, instruction: 'Write the final answer now, without further tools.' };
    }
    for (const item of await queued?.(owner) ?? []) {
      if (!item.scheduledTask && !item.action && item.createdAt >= started) arrived.set(item.id, item.text);
    }
    const db = journal.database();
    const row = db.get('SELECT ids FROM lead_seen_input WHERE owner=? AND turn=?', [owner, turn]);
    const seen = new Set(row ? z.array(z.string()).parse(JSON.parse(z.string().parse(row.ids))) : []);
    const messages = [...arrived].filter(([id]) => !seen.has(id)).map(([id, text]) => ({ id, text }));
    if (messages.length) {
      db.run('INSERT OR REPLACE INTO lead_seen_input VALUES(?,?,?)', [owner, turn, JSON.stringify([...seen, ...arrived.keys()])]);
      return { published: false, messages, instruction: 'The user wrote while you were working. Account for these messages and call lead.publish with the updated text.' };
    }
    const at = Date.now();
    const count = db.get('SELECT count(*) AS n FROM lead_chat_replies WHERE owner=? AND anchor=?', [owner, anchor]);
    const id = `${anchor}_published_${String(count?.n).padStart(8, '0')}`;
    const message: Reply = { ...caller, type: 'assistant', id, finish: 'stop', time: { created: at, completed: at }, content: [{ type: 'text', text }] };
    const result = await serialize(owner, () => deliver(owner, directory, { message, anchor, mark })).catch(cause => {
      if (!db.get('SELECT 1 FROM lead_publications WHERE owner=? AND anchor=?', [owner, REPLY_PREFIX + id])) throw cause;
      return null;
    });
    if (!result) return { pending: true, messageId: id, instruction: 'The reply is saved. OpenChamber will retry delivery. Do not send it again.' };
    return { published: true, messageId: id };
  };
  const replay = (owner: string, directory: string) => serialize(owner, () => deliver(owner, directory));
  const cancelIdle = (owner: string) => deferred.delete(owner);
  return { publish, get, has, page, replay, deferIdle, cancelIdle };
}
