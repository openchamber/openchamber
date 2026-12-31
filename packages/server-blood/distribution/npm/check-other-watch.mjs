import assert from 'node:assert/strict';
import { mkdtemp, rm } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { join, resolve } from 'node:path';
import { pathToFileURL } from 'node:url';

async function exercise(root) {
  const load = name => import(pathToFileURL(resolve(root, `lib/watch/${name}.js`)));
  const { openWatchStore } = await load('store');
  const { openOrchestrator } = await import(pathToFileURL(resolve(root, 'lib/orchestrator/database.js')));
  const { prepareWake } = await load('handoff');
  const { createWatchServer } = await load('server');
  const dataDir = await mkdtemp(join(tmpdir(), 'watch-'));
  let time = 1700000000000;
  const store = openWatchStore(dataDir, () => ++time);
  const notice = (sessionID, text) => ({ text, metadata: { sessionID, state: 'completed', status: 'done' } });
  let runtime;
  let closed = false;
  try {
    store.replace('owner', 'batch', { mode: 'batch', minutes: 1 });
    const first = notice('ses_one', 'short');
    assert.equal(store.accept('owner', 'one', first, true, false), 'deferred');
    assert.equal(store.accept('owner', 'one', first, true, false), 'replay');
    store.accept('owner', 'two', notice('ses_two', 'long'.repeat(3000)), true, false);
    assert.deepEqual(store.pendingChildren('owner'), ['ses_one', 'ses_two']);
    time += 61000;
    const [due] = store.due();
    store.advance(due, null);
    store.advance(due, null);
    const [batch] = store.deliveries();
    assert.equal(store.deliveries().length, 1);
    assert.equal(batch.text.length, 8000);
    assert.match(batch.text, /short/);
    assert.equal(store.rotateDeliveryId(batch.id, 'next').metadata.batchId, 'next');
    const page = store.read('owner', { limit: '1' }, true);
    assert.equal(page.events[0].batchId, 'next');
    assert.equal(page.hasMore, true);
    store.ack('next');
    store.archive('owner');
    assert.equal(store.read('owner', {}).events.length, 2);
    store.forget('owner');
    assert.equal(store.read('owner', {}).events.length, 0);
    store.close();
    closed = true;
    const sent = [];
    const deferred = [];
    const inbox = [];
    const session = {
      active: async () => ({}), inbox: { list: async () => inbox }, get: async () => ({ time: { idle: 0 } }),
      async synthetic({ id, metadata, ...rest }) {
        assert.equal(id, metadata.batchId);
        sent.push(rest);
      },
    };
    runtime = createWatchServer({ dataDir, client: () => ({ session }), broadcast: event => deferred.push(event),
      archiveState: async () => 'active', lead: { check: async () => true, known: () => true },
      recordReport: async () => {}, readWork: async () => ({ busy: true, completed: [] }) });
    const input = { wakeOnDone: { note: 'review' } };
    const handoff = prepareWake('session.send', input, 'owner', true, runtime);
    assert.notEqual(handoff.input, input);
    assert.equal(handoff.input.returnResult, true);
    const result = { sessionId: 'ses_one', promptDispatched: true, resultDelivery: { status: 'scheduled' } };
    handoff.assigned(result);
    assert.match(result.resultDelivery.note, /Completion wakes you once/);
    await runtime.reconcile();
    await runtime.reports.accept('owner', 'msg', first, true);
    await runtime.reconcile();
    assert.equal(sent.length, 1);
    assert.equal(sent[0].delivery, 'queue');
    assert.match(sent[0].text, /review/);
    assert.throws(() => runtime.validateGroup('owner', [{ group: 'new', total: 2 }]), /true, false or/);
    runtime.started('owner', [{ item: 'squad_1/a', choice: { group: 'g', total: 2 } }]);
    assert.throws(() => runtime.validateGroup('owner', [{ group: 'g', total: 3 }]), /pending wake expects 2/);
    const { revision } = runtime.wakes.read('owner');
    runtime.wakes.change('owner', 'squad_1/a', false, revision);
    assert.throws(() => runtime.wakes.change('owner', 'squad_1/a', false, revision), { statusCode: 409 });
    const muted = prepareWake('session.create', { prompt: 'Go', ownWork: true, wakeOnDone: false }, 'owner', true, runtime);
    const squad = prepareWake('squad.enqueue', { squad: { tasks: [{ key: 'a', wakeOnDone: true }] } }, 'owner', true, runtime);
    assert.equal('wakeOnDone' in squad.input.squad.tasks[0], false);
    assert.ok(squad.bind);
    const db = openOrchestrator(dataDir);
    const task = (key, attempts, question, attempt) => ({ key, attempts, question, attempt });
    const pool = tasks => db.run('INSERT OR REPLACE INTO pools VALUES(?,?,1,?,?)', ['squad_1', 'owner', JSON.stringify({ state: 'running', tasks }), '{}']);
    pool([task('a', 1, 'Which?'), task('b', 1, 'Where?')]);
    inbox.push({ type: 'user' });
    for (const [key, question] of [['a', 'Which?'], ['b', 'Where?']]) await runtime.reports.acceptNote('owner', {
      id: `question-${key}`, squad: 'squad_1', kind: 'question', key, text: question, pending: { poolId: 'squad_1', key, attempt: 1, question },
    });
    await runtime.reconcile();
    await runtime.reconcile();
    assert.equal(sent.length, 1);
    pool([task('a', 2), task('b', 1, 'Where?')]);
    inbox.length = 0;
    runtime.processPayload({ type: 'session.idle', properties: { sessionID: 'owner' } });
    await runtime.reconcile();
    await runtime.reconcile();
    assert.equal(sent.length, 2);
    assert.match(sent[1].text, /Where/);
    assert.doesNotMatch(sent[1].text, /Which/);
    const silence = { poolId: 'squad_1', at: 50 };
    pool([task('coordinator', 1, undefined, { stallAt: 50, progressAt: 60 })]);
    await runtime.reports.acceptNote('owner', { id: 'quiet', squad: 'squad_1', kind: 'stall', text: 'Quiet', silence });
    await runtime.reconcile();
    await runtime.reconcile();
    assert.equal(sent.length, 2);
    pool([task('coordinator', 1, undefined, { stallAt: 50, progressAt: 40 })]);
    await runtime.reports.acceptNote('owner', { id: 'silent', squad: 'squad_1', kind: 'stall', text: 'Quiet', silence });
    await runtime.reconcile();
    await runtime.reconcile();
    assert.match(sent[2].text, /coordinator silent/);
    db.close();
    runtime.processPayload({ type: 'session.deleted', properties: { sessionID: 'owner' } });
    assert.equal(runtime.read('owner', {}).events.length, 0);
    return { page, text: batch.text, sent, deferred, result, muted: muted.input, squad: squad.input };
  } finally {
    if (!closed) store.close();
    runtime?.stop();
    await rm(dataDir, { recursive: true, force: true });
  }
}
assert.deepEqual(await exercise(process.argv[3]), await exercise(process.argv[2]));
console.log('Watch paging, batch budgets, stale advancement, handoff, combined questions, silence, wake changes and deletion match');
