import assert from 'node:assert/strict';
import { mkdtempSync, rmSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join, resolve } from 'node:path';
import { pathToFileURL } from 'node:url';
const load = name => import(pathToFileURL(resolve(process.argv[2], `lib/session-lead/${name}.js`)));
const { createLeadJournal } = await load('journal');
const { reviewContext, reviewRecords } = await load('review');
const root = mkdtempSync(join(tmpdir(), 'lead-review-'));
const journal = createLeadJournal(root, message => new Error(message));
try {
  const board = { at: 80, items: [], complete: true, unread: [], closedTasks: 0, spend: { tokens: 9, cost: null, own: null } };
  const records = await reviewRecords({ board, published: ['reply', 'bad', 'x'.repeat(251)], questions: [{ at: 2, title: 'Title', question: 'What?' }] }, '"'.repeat(3200), async id => {
    if (id !== 'reply') throw new Error('missing');
    return { id, type: 'assistant', finish: 'stop', time: { completed: 3 }, content: [{ type: 'text', text: 'Start. ' + 'part '.repeat(200) + 'End.' }] };
  });
  assert.equal(records.partialSources, true);
  assert.equal(records.publishedReplies.length, 1);
  assert.ok(JSON.stringify(records.teamRules).length <= 2402);
  const db = journal.database();
  for (const [id, at, state] of [['wait', 2, 'waiting'], ['end', 10, 'done']]) {
    db.run('INSERT INTO lead_facts(owner,id,body) VALUES(?,?,?)', ['lead', id, JSON.stringify({ id, at, state, sessionId: 's', source: 'session', text: 'status' })]);
  }
  const context = reviewContext(journal, 'lead', 'Goal', { evidence: [], pools: [], stale: false, through: 2 }, 100, undefined, records);
  const advice = (kind, ...evidenceIds) => ({ kind, action: 'Act', check: 'Check', reason: 'Reason', evidenceIds });
  const report = { recommendations: [advice('method', 'board:80', 'reply'), advice('waiting', 'wait', 'end'), advice('method', 'unknown')] };
  assert.equal(context.accept(report).recommendations.length, 1);
  const page = context.read({ read: 'reports', offset: 0, order: 'oldest' });
  assert.ok(context.ids.includes('end'));
  const accepted = context.accept(report);
  assert.equal(accepted.recommendations.length, 2);
  const evidence = context.evidence(accepted);
  assert.equal(evidence.sources.length, 2);
  console.log(JSON.stringify({ records, page, accepted, evidence, prompt: context.prompt }));
} finally { journal.close(); rmSync(root, { force: true, recursive: true }); }
