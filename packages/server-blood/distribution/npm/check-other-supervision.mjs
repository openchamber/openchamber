import assert from 'node:assert/strict';
import { mock } from 'node:test';
import { resolve } from 'node:path';
import { pathToFileURL } from 'node:url';

async function exercise(root) {
  const { createSupervision, recordReport } = await import(pathToFileURL(resolve(root, 'lib/pools/supervision.js')));
  const start = 1700000000000;
  const quiet = 900000;
  const probe = 600000;
  mock.timers.enable({ apis: ['Date', 'setTimeout'], now: start });
  let wakes = 0;
  let subscriptions = 0;
  let event;
  let answer = false;
  const interrupted = [];
  const attempt = { fence: 'claim', claimedAt: start, sessionId: 'ses', placed: { name: 'node', nodeId: 'remote' } };
  const task = { key: 'task', attempts: 2, attempt, resources: ['test'], phases: [{ resources: ['test', 'repo'] }] };
  const pool = { poolId: 'pool_one', state: 'running', pid: process.pid, tasks: [task], outbox: [] };
  const supervision = createSupervision({
    events: { subscribeEvent(callback, options) {
      assert.equal(options.remotes, true);
      subscriptions++;
      event = callback;
      return () => { subscriptions--; };
    } },
    wake: () => { wakes++; },
    runsCommand: async () => false,
    unanswered: async () => answer,
    interrupt: async (...args) => { interrupted.push(args); },
    update: (id, change) => { assert.equal(id, pool.poolId); return change(pool); },
  });
  try {
    supervision.watch(pool.poolId, attempt);
    supervision.watch(pool.poolId, attempt);
    assert.equal(subscriptions, 1);
    mock.timers.tick(1000);
    const payload = { type: 'session.tool.progress', data: { sessionID: 'ses' } };
    event({ nodeId: 'other', payload });
    supervision.checkpoint(pool);
    assert.equal(attempt.progressAt, undefined);
    event({ nodeId: 'remote', payload });
    mock.timers.tick(probe);
    mock.timers.tick(quiet - probe - 1000);
    assert.equal(wakes, 0);
    mock.timers.tick(1000);
    assert.equal(wakes, 1);
    const first = pool.outbox[0].text;
    assert.match(first, /no observed progress for 15 minutes/);
    mock.timers.tick(200);
    event({ nodeId: 'remote', payload });
    assert.equal(supervision.discardStale(pool), true);
    attempt.report = { state: 'done' };
    mock.timers.tick(quiet);
    assert.equal(wakes, 1);
    mock.timers.tick(quiet);
    assert.equal(wakes, 2);
    const second = pool.outbox[0].text;
    assert.match(second, /remains active\.$/);
    const wait = { waitSince: 12, lastOutputAt: 13, updates: [{ state: 'waiting', waitingOn: ['a'] }] };
    recordReport(wait, { state: 'waiting', waitingOn: ['a', 'b'] });
    assert.equal(wait.waitSince, 12);
    recordReport(wait, { state: 'waiting', waitingOn: ['b'] });
    assert.equal(wait.waitSince, Date.now());
    assert.equal(Object.hasOwn(wait, 'lastOutputAt'), false);
    supervision.stop('claim');
    assert.equal(subscriptions, 0);

    const settle = () => new Promise(done => setImmediate(done));
    const stuck = { fence: 'local', claimedAt: Date.now(), sessionId: 'here', admitted: true };
    Object.assign(pool, { directory: '/repo', outbox: [], tasks: [{ key: 'slow', attempts: 1, attempt: stuck }] });
    supervision.watch(pool.poolId, stuck);
    answer = 'retry';
    mock.timers.tick(probe);
    await settle();
    assert.equal(stuck.providerStall, undefined);
    answer = { since: 1, at: 2, error: 'timeout' };
    mock.timers.tick(60000);
    await settle();
    assert.deepEqual(interrupted, [['/repo', 'here']]);
    assert.equal(stuck.providerStall.since, stuck.claimedAt);
    assert.equal(wakes, 2);
    supervision.stop('local');

    answer = false;
    const lead = { fence: 'lead', claimedAt: Date.now(), sessionId: 'boss' };
    Object.assign(pool, { requests: [{ batch: 1 }], tasks: [{ key: 'coordinator', attempts: 1, attempt: lead }] });
    supervision.watch(pool.poolId, lead);
    for (let i = 0; i < 7; i++) {
      mock.timers.tick(i ? 60000 : probe);
      await settle();
    }
    const [silent] = pool.outbox;
    assert.match(silent.text, /coordinator silent on local/);
    event({ payload: { type: 'session.usage.updated', data: { sessionID: 'boss' } } });
    assert.equal(pool.outbox.length, 0);
    assert.equal('stallAt' in lead, false);
    return { first, second, wait, attempt, stuck, silent: silent.text, lead };
  } finally { supervision.shutdown(); mock.timers.reset(); }
}
assert.deepEqual(await exercise(process.argv[3]), await exercise(process.argv[2]));
console.log('Remote progress, stall backoff, provider interruption, coordinator alerts and changed waits match');
