import assert from 'node:assert/strict';
import { createServer } from 'node:http';
import { once } from 'node:events';
import { resolve } from 'node:path';
import { pathToFileURL } from 'node:url';
import { setTimeout as wait } from 'node:timers/promises';
const { createSessionWorkRuntime } = await import(pathToFileURL(resolve(process.argv[2], 'build/server/lib/session-work/runtime.js')));
const reply = 'answer_published_a';
const metadata = { openchamber: { leadPublished: { [reply]: true }, leadReplies: { [reply]: { text: 'Ready.', at: 5 } } } };
const requests = [];
const http = createServer((req, res) => {
  requests.push([req.url, req.headers['x-opencode-directory']]);
  res.setHeader('content-type', 'application/json');
  res.end(JSON.stringify(req.url.includes('message')
    ? { data: [{ type: 'idle', outcome: 'succeeded' }, { type: 'assistant', id: 'answer', time: { created: 4 } }], cursor: {} }
    : { data: { id: 's', location: { directory: '/test' }, metadata } }));
});
http.listen(0, '127.0.0.1');
await once(http, 'listening');
let stopped = 0;
let reads = 0;
let active = false;
let wire;
const patches = [];
const verdicts = [];
let archived = true;
let notify;
const opened = new Promise(resolve => { notify = resolve; });
let mark;
const checked = new Promise(resolve => { mark = resolve; });
const runtime = createSessionWorkRuntime({
  buildOpenCodeUrl: () => `http://127.0.0.1:${http.address().port}/`,
  getOpenCodeAuthHeaders: () => ({}), now: () => 10,
  getSettings: () => ({ enabled: true, doneHint: true, pinnedInWork: false, reviewOffer: false }),
  openRetryDelaysMs: [1], doneHintDelayMs: 5,
  globalEventHub: { subscribeEvent(callback) { wire = callback; return () => stopped++; } },
  async readMetadata() {
    if (++reads === 1) throw new Error('retry');
    return patches.length ? { openchamber: { work: { state: 'open' } } } : null;
  },
  async updateMetadata(id, patch) {
    const change = patch(patches.length ? { openchamber: { work: { state: 'open' } } } : null);
    if (change) patches.push(change);
    notify();
    return { changed: !!change };
  },
  async isSessionArchived() { mark(); return archived; },
  classifierEndpoint: async () => ({}),
  jev: { async ask(query) {
    assert.equal(query.state.answer, 'Ready.');
    return { answers: { report: { noul: 1 }, agent_continues: { noul: 0 }, offers_agent: { noul: 0 }, waits_reader: { noul: 0 } } };
  } },
  activityProbe: {
    fetchRunningBackgroundJobs: async () => active ? [{ kind: 'shell', startedAt: 4 }] : [],
    fetchActiveSessionStatuses: async () => ({}), hasWorkingChildren: async () => false,
  },
});
try {
  const message = { type: 'message.updated', properties: { sessionID: 's', directory: '/test', info: { role: 'user', id: 'm' } } };
  runtime.processPayload(message);
  runtime.processPayload(message);
  const deadline = wait(2500, null, { ref: false }).then(() => { throw new Error(JSON.stringify({ reads, requests, patches })); });
  await Promise.race([checked, deadline]);
  archived = false;
  runtime.processPayload({ type: 'session.unarchived', properties: { sessionID: 's' } });
  await Promise.race([opened, deadline]);
  assert.equal(reads, 3);
  assert.equal(patches[0].openchamber.work.state, 'open');
  assert.equal(requests[0][1], '%2Ftest');
  const evaluate = () => runtime.evaluateTurnEnd({ sessionId: 's', directory: '/test', assist: { suggestion: true, recap: true },
    notifications: { workDone: true, waitingOnYou: true }, notificationReplyId: reply, onVerdict: row => verdicts.push(row) });
  assert.deepEqual(await evaluate(), { recap: true, suggestion: false });
  assert.equal(verdicts[0].kind, 'workDone');
  assert.equal(verdicts[0].isCurrent(), true);
  wire({ payload: { type: 'session.revert.committed', data: { sessionID: 's' } }, directory: 'global' });
  assert.equal(verdicts[0].isCurrent(), false);
  active = true;
  assert.deepEqual(await evaluate(), { recap: true, suggestion: false });
  await wait(20);
  assert.equal(verdicts.length, 1);
  assert.equal(patches.length, 1);
  active = false;
  await evaluate();
  await wait(20);
  assert.equal(patches[1].openchamber.work.suggestDoneAt, 10);
  runtime.stop();
  assert.equal(stopped, 1);
  assert.equal(verdicts.at(-1).isCurrent(), false);
  console.log('SDK reads, retry, deduplication, archive restoration, live verdict, cancellation and delayed suggestion passed.');
} finally {
  http.close();
  http.closeAllConnections();
}
