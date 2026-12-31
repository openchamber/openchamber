import assert from 'node:assert/strict';
import { mkdtempSync, rmSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join, resolve } from 'node:path';
import { pathToFileURL } from 'node:url';
import { createHash } from 'node:crypto';
const load = name => import(pathToFileURL(resolve(process.argv[2], `lib/session-lead/${name}.js`)));
const { createLeadJournal } = await load('journal');
const { createChatReplies } = await load('chat-replies');
const root = mkdtempSync(join(tmpdir(), 'lead-chat-'));
const createError = (message, status) => Object.assign(new Error(message), { status });
const journal = createLeadJournal(root, createError);
const log = [];
const owner = 'lead';
const dir = '/local';
const anchor = { id: 'm', type: 'assistant', agent: 'a', model: { id: 'model', providerID: 'p' }, time: { created: 4 } };
const turn = { type: 'synthetic', id: 'turn', time: { created: 2 } };
const user = { type: 'user', id: 'arrived', text: 'a' };
let data = [user, anchor, turn];
let queued = [{ id: 'queue', createdAt: 4, text: 'c' }, { id: 'old', createdAt: 1, text: 'old' }];
let failure = false;
const client = {
  message: { list: async (query, { signal }) => {
    assert.ok(signal instanceof AbortSignal);
    assert.equal(query.sessionID, owner);
    if (query.cursor) return { data: data.slice(1) };
    return { data: data.slice(0, 1), cursor: { next: 'more' } };
  } },
  session: { inbox: { list: async () => [{ id: 'inbox', type: 'user', time: { created: 3 }, payload: { text: 'b' } }] } },
};
const events = [];
const replies = createChatReplies(journal, () => client, async (id, decide, directory) => {
  assert.equal(id, owner);
  assert.equal(directory, dir);
  const patch = decide({ openchamber: { lead: { at: 1 } } });
  log.push(patch);
  if (failure) throw new Error('offline');
  return { changed: !!patch };
}, id => log.push(['changed', id]), createError, (event, route) => {
  events.push(event);
  log.push([event, route]);
}, (...args) => log.push(['notify', ...args]), async () => queued, (...args) => log.push(['recovered', ...args]));
const publish = (text, mark = 1) => replies.publish(owner, dir, mark, 'm', text);
const now = Date.now;
try {
  Date.now = () => 777;
  const page = { data: [null, anchor], extra: 'preserve' };
  assert.equal(replies.page(owner, page, {}), page);
  assert.equal(replies.get(owner, 'unknown'), undefined);
  await assert.rejects(publish(' '), { status: 400 });
  const arrived = await publish('answer');
  assert.deepEqual(arrived.messages.map(item => item.id), ['arrived', 'inbox', 'queue']);
  log.push(arrived);
  await assert.rejects(publish('answer', 2), { status: 409 });
  const answer = await publish('answer');
  assert.equal(answer.published, true);
  assert.equal(replies.has(owner), true);
  assert.equal(replies.get(owner, answer.messageId).content[0].text, 'answer');
  assert.equal(events[0].location, events[2].location);
  data = [anchor, turn];
  queued = [];
  failure = true;
  const pending = await publish('again');
  assert.equal(pending.pending, true);
  const retry = await publish();
  assert.equal(retry.messageId, pending.messageId);
  assert.equal(retry.pending, true);
  assert.equal(replies.deferIdle(owner, () => log.push('resumed')), true);
  assert.equal(replies.cancelIdle(owner), true);
  assert.equal(replies.deferIdle(owner, () => log.push('resumed')), true);
  failure = false;
  assert.equal(await replies.replay(owner, dir), true);
  assert.equal(log.at(-1), 'resumed');
  assert.equal(await replies.replay(owner, dir), false);
  const asc = replies.page(owner, page, { cursor: Buffer.from('{"order":"asc"}').toString('base64url') });
  assert.equal(asc.data[1], anchor);
  assert.equal(asc.data.at(-1).id, pending.messageId);
  const desc = replies.page(owner, page, {});
  assert.equal(desc.data.at(-1), anchor);
  const delivered = await publish();
  assert.deepEqual(delivered, { published: true, messageId: pending.messageId });
  log.push(asc, desc, delivered);
  data = [anchor, user];
  assert.equal((await publish('manual')).published, false);
  data = [anchor];
  await assert.rejects(publish('bad'), /Could not identify/);
  console.log(createHash('sha256').update(JSON.stringify(log)).digest('hex'));
} finally {
  Date.now = now;
  journal.close();
  rmSync(root, { recursive: true, force: true });
}
