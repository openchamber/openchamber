import assert from 'node:assert/strict';
import { mkdtempSync, rmSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join, resolve } from 'node:path';
import { pathToFileURL } from 'node:url';
const load = name => import(pathToFileURL(resolve(process.argv[2], `lib/session-lead/${name}.js`)));
const { createLeadJournal } = await load('journal');
const { publicationTarget, createPublications, cardAnchor } = await load('publication');
const end = { id: 'idle', type: 'idle', outcome: 'succeeded' };
const answer = { id: 'reply', type: 'assistant', finish: 'stop', time: { completed: 2 }, content: [{ type: 'text', text: 'reply' }] };
const anchor = { id: 'anchor', type: 'assistant' };
const turn = { id: 'turn', type: 'synthetic' };
assert.equal(publicationTarget([end, answer, anchor], 'anchor'), 'reply');
assert.equal(publicationTarget([answer, anchor], 'anchor'), undefined);
assert.equal(publicationTarget([end, { ...answer, content: [{ type: 'tool' }] }, anchor], 'anchor'), null);
assert.equal(publicationTarget([end, answer], 'missing'), null);
assert.equal(publicationTarget([{ ...end, outcome: 'failed' }, turn, answer, anchor], 'anchor'), 'reply');
const root = mkdtempSync(join(tmpdir(), 'lead-pub-'));
const journal = createLeadJournal(root, message => new Error(message));
const owner = 'lead';
const log = [];
const finished = Promise.withResolvers();
const removed = journal.publications.delete.bind(journal.publications);
journal.publications.delete = key => { const result = removed(key); finished.resolve(); return result; };
const card = cardAnchor('card', 'question@4');
journal.stagePublication(owner, 'anchor', 1);
journal.stagePublication(owner, card, 1);
const client = { message: { list: async (query, { signal }) => {
  assert.ok(signal instanceof AbortSignal);
  log.push(query);
  if (!query.cursor) return { data: [end, answer], cursor: { next: 'older' } };
  return { data: [anchor, turn, { ...end, id: 'prior' }, { ...anchor, id: 'card' }, turn] };
} } };
const service = createPublications(journal, () => client, async () => '/local', async (id, decide, dir) => {
  assert.equal(decide({}), null);
  const patch = decide({ openchamber: { lead: { at: 1 } } });
  assert.equal(patch.openchamber.leadPublished.reply, true);
  log.push([id, dir, patch]);
  return { changed: true };
}, async (id, dir, last, turns, signal) => {
  assert.equal(turns[0].end, last);
  assert.equal(signal.aborted, false);
  log.push([id, dir, last, turns]);
}, id => log.push(id));
const timer = setTimeout(() => finished.reject(new Error('Publication did not settle')), 5000);
try {
  journal.publications.clear();
  service.recover();
  service.idle(owner);
  await finished.promise;
  assert.equal(log.length, 5);
  assert.deepEqual(log.at(-1)[3][0].cards, ['question@4']);
  assert.deepEqual(journal.database().all('SELECT * FROM lead_publications'), []);
  console.log(JSON.stringify(log));
} finally {
  clearTimeout(timer);
  service.stop();
  journal.close();
  rmSync(root, { force: true, recursive: true });
}
