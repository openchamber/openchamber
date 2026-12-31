import assert from 'node:assert/strict';
import { mkdtempSync, rmSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join, resolve } from 'node:path';
import { pathToFileURL } from 'node:url';
const load = name => import(pathToFileURL(resolve(process.argv[2], `lib/session-lead/${name}.js`)));
const { createLeadJournal } = await load('journal');
const { reviewWindow } = await load('review-window');
const root = mkdtempSync(join(tmpdir(), 'lead-window-'));
const journal = createLeadJournal(root, message => new Error(message));
try {
  const owner = 'lead';
  const db = journal.database();
  const empty = reviewWindow(journal, owner, 0, 100);
  assert.equal(empty.snapshot.waits.episodes, 0);
  db.run('INSERT INTO lead_intervals VALUES(?,?,?,?)', [owner, 'job:a', 2, 200]);
  for (let i = 0; i < 10; i++) {
    const id = 'f' + i;
    const fact = { id, source: 'session', sessionId: 'a', state: i === 4 ? 'done' : 'waiting', text: 'a'.repeat(810), at: 2 * i };
    db.run('INSERT INTO lead_facts(owner,id,body) VALUES(?,?,?)', [owner, id, JSON.stringify(fact)]);
  }
  const { snapshot, read, starts } = reviewWindow(journal, owner, 8, 100);
  assert.equal(snapshot.waits.episodes, 2);
  assert.equal(snapshot.sessions.backgroundJobMsSummed, 98);
  assert.equal(starts[0].text.length, 320);
  const pages = ['waiting', 'reports', 'evidence', 'advice', 'decisions'].flatMap(kind => ['oldest', 'newest'].map(order => read({ read: kind, order, offset: 0 })));
  assert.equal(pages[0].next, 5);
  assert.equal(pages[0].reports[0].text.length, 750);
  assert.equal(pages[1].reports[0].id, 'f7');
  const rest = read({ read: 'waiting', order: 'oldest', offset: pages[0].next });
  assert.equal(rest.reports.length, 2);
  assert.equal(rest.next, null);
  console.log(JSON.stringify([snapshot, starts, pages, rest]));
} finally { journal.close(); rmSync(root, { force: true, recursive: true }); }
