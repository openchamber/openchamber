import assert from 'node:assert/strict';
import { createHash } from 'node:crypto';
import { resolve } from 'node:path';
import { pathToFileURL } from 'node:url';
import { setImmediate } from 'node:timers/promises';
const { createSessionLeadRuntime, sleepSummaryText } = await import(pathToFileURL(resolve(process.argv[2], 'lib/session-lead/runtime.js')));
const log = [];
const id = 'lead';
const dir = '/work here';
const digest = { questions: [{ id: 'key', title: 'Pick', recommended: 'yes' }], suggestions: ['More'] };
log.push(sleepSummaryText({ sessionId: id, digest, children: [{ id: 'a', title: 'Title', status: { type: 'busy' } }, { id: 'b' }] }));
for (const mode of ['ok', 'stale', 'failure', 'blocked', 'busy', 'cold', 'archive', 'warm', 'inventory', 'expired', 'changed', 'cancel', 'deleted', 'disabled', 'rearm']) {
  const timers = [];
  let now = 1760000000000;
  let running;
  let tries = 0;
  const emit = (type, extra) => runtime.processPayload({ type: `session.${type}`, properties: { sessionID: id, ...extra } }, dir);
  const runtime = createSessionLeadRuntime({
    now: () => now,
    readSessionMetadata: async () => ({ openchamber: { lead: { at: 1 } } }),
    readModel: async () => ({ id: 'claude-test', window: 100000 }),
    briefs: { read: async () => 'Brief', remove: async key => log.push(['remove', key]) },
    readSettings: async () => ({ leadsAutoCompact: mode !== 'disabled' }),
    getOpenCodeAuthHeaders: () => ({}), buildOpenCodeUrl: route => route,
    readArchiveOverlay: async () => mode === 'blocked' ? { [id]: 1 } : null,
    inboxEmpty: async (key, directory, signal) => {
      if (mode === 'archive') { emit('archived'); assert.equal(signal.aborted, true); }
      if (mode === 'changed') emit('status', { status: { type: 'retry' } });
      return true;
    },
    listLeads: async signal => {
      assert.equal(signal.aborted, false);
      if (tries++ === 0) throw new Error('offline');
      return [{ id, directory: dir }];
    },
    listChildren: async () => [{ id: 'child' }], isSessionWarm: () => mode === 'warm',
    runInArchiveQueue: (key, callback) => callback(),
    clearInherited: async (...args) => { log.push(['inherited', ...args]); return { changed: true }; },
    quiet: { mark: async key => log.push(['mark', key]), unmark: key => log.push(['unmark', key]) },
    warn: (...args) => log.push(['warning', ...args]),
    setTimer: (run, delay) => { log.push(['set', delay]); timers.push({ run, delay }); return timers.length; },
    clearTimer: key => log.push(['clear', key]),
    fetchImpl: async (route, init) => {
      log.push([mode, route, init.headers['x-opencode-directory']]);
      const json = data => Response.json({ data });
      if (route.endsWith('/active')) return json(mode === 'busy' ? { lead: {} } : {});
      if (route.endsWith('/context')) {
        const last = { type: 'assistant', tokens: { input: mode === 'cold' ? 100 : 75000 }, time: { completed: mode === 'rearm' ? now : 1 } };
        return json(running ? [last, { type: 'compaction', id: running, status: 'running' }] : [last]);
      }
      if (route.endsWith('/compact')) {
        assert.equal(init.method, 'POST');
        if (mode === 'failure') return new Response('fail', { status: 503 });
        running = JSON.parse(init.body).id;
        assert.equal(typeof running, 'string');
        return json({ id: running });
      }
      assert.equal(route, '/api/session/lead');
      return json({ id, time: {} });
    },
  });
  if (mode === 'inventory') {
    await runtime.resumeSleep();
    assert.equal(timers.shift().delay, 1000);
    await runtime.resumeSleep();
  } else {
    emit('created', { info: { parentID: 'parent' } });
    emit('idle');
    if (mode === 'cancel') emit('status', { status: { type: 'busy' } });
  }
  await setImmediate();
  if (mode === 'cancel') { assert.equal(timers.length, 0); runtime.stop(); continue; }
  const timer = timers.shift();
  assert.equal(timer.delay, mode === 'inventory' ? 0 : 330000);
  now += 330000;
  await timer.run();
  if (mode === 'deleted') emit('deleted');
  if (mode === 'expired') now += 120001;
  if (mode === 'stale') running = 'other';
  const summary = await runtime.sleepSummary(id, dir);
  if (mode === 'ok' || mode === 'inventory') assert.match(summary, /child/);
  else assert.equal(summary, null);
  assert.equal(await runtime.sleepSummary(id, dir), null);
  log.push([summary, await runtime.isBusy(id)]);
  runtime.stop();
}
console.log(createHash('sha256').update(JSON.stringify(log)).digest('hex'));
