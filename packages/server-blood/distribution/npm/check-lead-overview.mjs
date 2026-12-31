import assert from 'node:assert/strict';
import { mkdtempSync, rmSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join, resolve } from 'node:path';
import { pathToFileURL } from 'node:url';
const load = name => import(pathToFileURL(resolve(process.argv[2], `lib/session-lead/${name}.js`)));
const { createLeadJournal } = await load('journal');
const { createLeadOverview } = await load('overview');
const root = mkdtempSync(join(tmpdir(), 'lead-overview-'));
const journal = createLeadJournal(root, message => new Error(message));
try {
  let now = 100;
  let stale = false;
  let stuck = false;
  let calls = 0;
  let saved = 0;
  let wait;
  const pools = [{ poolId: 'p', state: 'running', title: 'First', goal: 'G', revision: 1, total: 3, running: 2, done: 1, blocked: 0, queued: 0 }];
  const facts = { board: { complete: true, unread: [], closedTasks: 2, items: [], at: 100 }, questions: [], published: ['a'] };
  const overview = createLeadOverview({ journal, now: () => now, eligible: () => true, clock: () => ({ active: true, activeMs: 20 }),
    listPools: () => { if (stale) throw new Error('offline'); return pools; },
    readWatch: (_, cursor) => cursor && !stuck ? [] : [{ seq: 1, id: 'm', watchId: 'w', state: 'done', at: 70, text: 'quota' }],
    readReply: async (_, dir, id) => ({ id, type: 'assistant', finish: 'stop', time: { completed: 3 }, content: [{ type: 'text', text: 'Ready.' }] }),
    readUserLanguage: async () => 'uk', saveRecap: async () => { saved++; },
    generate: async options => {
      calls++;
      assert.equal(options.selection, 'configured-only');
      assert.match(options.system, /Ukrainian/);
      if (options.directory === 'failure') throw new Error('unavailable');
      options.onRequest();
      if (options.directory === 'cancel') await wait.promise;
      if (calls === 1) return { text: 'ses_private' };
      if (calls === 2) assert.match(options.prompt, /an internal ID/);
      return { text: 'Готово.' };
    } });
  const message = { text: 'Status: done\nHello', metadata: { sessionID: 'child', state: 'done' } };
  assert.equal(overview.recordReport('lead', 'a', message), true);
  assert.equal(overview.recordReport('lead', 'a', message), false);
  const first = overview.inputs('lead');
  assert.equal(first.evidence.length, 3);
  assert.equal(overview.inputs('lead').evidence, first.evidence);
  assert.equal(overview.syncPools('lead').changed, false);
  stale = true;
  assert.deepEqual(overview.poolInput('lead'), { stale: true, pools });
  stale = false;
  stuck = true;
  assert.equal(overview.inputs('lead').stale, true);
  stuck = false;
  const initial = overview.overview('lead', undefined, facts);
  const pending = overview.refreshOverview('lead', 'ok', facts);
  assert.equal(overview.overview('lead', undefined, facts).refresh.running, true);
  const [result] = await Promise.all([pending, overview.ensureSummary('lead', 'ok', facts)]);
  assert.equal(calls, 2);
  assert.equal(saved, 1);
  assert.equal(result.summary, 'Готово.');
  assert.equal(result.refresh.needed, false);
  now += 1;
  const failure = await overview.refreshOverview('other', 'failure', facts);
  assert.equal(failure.refresh.nextAllowedAt, now + 30000);
  wait = Promise.withResolvers();
  const cancelled = overview.ensureSummary('third', 'cancel', facts);
  await new Promise(resolve => setImmediate(resolve));
  overview.cancel('third');
  wait.resolve();
  await assert.rejects(cancelled, /cancelled/);
  assert.equal(saved, 1);
  overview.stop();
  console.log(JSON.stringify({ first, initial, result, failure }));
} finally { journal.close(); rmSync(root, { force: true, recursive: true }); }
