import assert from 'node:assert/strict';
import { mkdtempSync, rmSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join, resolve } from 'node:path';
import { pathToFileURL } from 'node:url';
const load = name => import(pathToFileURL(resolve(process.argv[2], `lib/session-lead/${name}.js`)));
const { createLeadJournal } = await load('journal');
const { createStrategy } = await load('strategy');
const root = mkdtempSync(join(tmpdir(), 'lead-strategy-'));
const journal = createLeadJournal(root, message => new Error(message));
const owner = 'lead';
const interval = 10800000;
const drain = () => new Promise(resolve => setImmediate(resolve));
let now = 100;
let goal = null;
let selected = null;
let deliveries = 0;
let calls = 0;
let checkpoints = 0;
const strategy = createStrategy({ journal, now: () => now, eligible: () => true,
  checkpointMembers: () => checkpoints++, activity: () => ({ waitingForHuman: 0, executing: 1 }),
  inputs: () => ({ pools: [], evidence: [], through: 0, stale: false }),
  brief: async () => goal, selection: async () => selected,
  consult: async () => {
    calls++;
    return { recommendations: [{ kind: 'method', action: 'Act', check: 'Confirm', reason: 'Reason', evidenceIds: ['board:1'] }] };
  }, notify: async (_, id, advice, reviewId) => {
    deliveries++;
    assert.equal(JSON.parse(advice).reviewId, reviewId);
    if (deliveries === 1) throw new Error('offline');
  } });
try {
  strategy.start(owner);
  now += 10;
  strategy.toggle(owner, true);
  assert.equal(strategy.clock(owner).activeMs, 10);
  assert.equal(strategy.state(owner).activeMs, 0);
  now += interval;
  strategy.check(owner);
  await drain();
  const brief = strategy.state(owner);
  assert.equal(brief.reason, 'brief');
  goal = 'Goal';
  strategy.check(owner);
  await drain();
  const unavailable = strategy.state(owner);
  assert.equal(unavailable.error, 'unavailable');
  selected = { directory: '/test', model: 'test/model', records: { board: { id: 'board:1' }, openQuestions: [], publishedReplies: [] } };
  strategy.check(owner);
  strategy.check(owner);
  await drain();
  const failed = strategy.state(owner);
  assert.equal(failed.reason, 'delivery');
  assert.equal(calls, 1);
  strategy.pause(owner);
  strategy.recover();
  await drain();
  assert.equal(deliveries, 2);
  assert.equal(strategy.state(owner).error, null);
  strategy.start(owner);
  now += interval;
  strategy.check(owner);
  await drain();
  assert.equal(calls, 2);
  assert.equal(deliveries, 2);
  strategy.stop();
  assert.equal(strategy.clock(owner).active, false);
  assert.equal(strategy.clock(owner).activeMs, 2 * interval + 10);
  console.log(JSON.stringify({ brief, unavailable, failed, final: strategy.state(owner), checkpoints, calls, deliveries }));
} finally { strategy.stop(); journal.close(); rmSync(root, { force: true, recursive: true }); }
