import assert from 'node:assert/strict';
import { once } from 'node:events';
import { createRequire } from 'node:module';
import { resolve } from 'node:path';
import { pathToFileURL } from 'node:url';

const [consumer, reference] = process.argv.slice(2);
const require = createRequire(resolve(consumer, 'consumer.mjs'));
const express = createRequire(resolve(reference, 'server.js'))('express');
async function exercise(file) {
  const load = name => import(pathToFileURL(file(`lib/${name}.js`)));
  const { createTurnMessages, turnOfStamp } = await load('nodes/turn-messages');
  const { markHubRequest } = await load('upstreams/own-origin');
  const api = await load('nodes/push-rule');
  assert.equal(api.admittedSessionOf('POST', '/api/session/%xx/prompt'), null);
  const trace = [];
  const turns = createTurnMessages({ graceMs: 1, newTurnId: () => 'new' });
  const stamp = (type, inboxID, item) => {
    const input = { type: `session.${type}`, data: { sessionID: 's', inboxID, item } };
    const result = turns.stamp(input);
    if (!result.data.openchamberTurn) assert.equal(result, input);
    else assert.notEqual(input.data, result.data);
    return result.data.openchamberTurn;
  };
  const app = express();
  app.use((req, _res, next) => { markHubRequest(req, 'hub'); next(); });
  app.use(api.createViaRecorder({ ...turns, writeVia: async (...args) => trace.push(args) }));
  app.post('/api/session/s/prompt', (_req, res) => {
    stamp('execution.started');
    stamp('inbox.enqueued', 'msg', { type: 'user' });
    stamp('inbox.delivered', 'msg');
    res.sendStatus(202);
  });
  const server = app.listen(0, '127.0.0.1');
  await once(server, 'listening');
  try {
    const response = await fetch(`http://127.0.0.1:${server.address().port}/api/session/s/prompt`, { method: 'POST' });
    assert.equal(response.status, 202);
    await turns.whenAdmitted('s');
    assert.deepEqual(trace, [['s', { hub: 'hub', messageId: 'msg' }]]);
  } finally { server.close(); }
  const turn = stamp('execution.succeeded');
  assert.deepEqual(turnOfStamp(turn), { messageId: 'msg', turnId: 'new' });
  stamp('execution.started');
  stamp('inbox.enqueued', 'report', { type: 'synthetic', payload: { metadata: { source: 'subagent' } } });
  stamp('inbox.delivered', 'report');
  assert.deepEqual(stamp('execution.interrupted'), turn);
  assert.equal(stamp('execution.failed'), undefined);
  const via = Object.fromEntries(Array.from({ length: 22 }, (_, at) => [`m${at}`, { hub: 'hub', at }]));
  const metadata = api.admissionPatch({ openchamber: { via } }, 'msg', 'hub', 100);
  assert.deepEqual(Object.keys(metadata.openchamber.via), ['m2', 'm1', 'm0', 'msg']);
  let attempts = 0;
  await api.deliverOnRemote({ messageId: 'msg', turnId: 'new', hub: 'hub', read: async () => metadata,
    compareAndSet: async (before, patch) => {
      assert.equal(before, metadata);
      trace.push(patch);
      return { conflict: ++attempts < 3 };
    } });
  assert.equal(attempts, 3);
  let now = 100;
  const mark = api.viaOf(metadata, 'msg');
  const gate = api.createTurnPushGate({ ...turns, ownServerId: async () => 'hub', readLocalVia: async () => mark,
    markLocal: async (...args) => trace.push(args), markNode: async (...args) => trace.push(args), readNodeVia: async () => mark,
    announce: event => trace.push(event), wait: async ms => trace.push(ms), now: () => now });
  assert.equal(await gate('s', null, null, 'ready', null), api.pushNow);
  await (await gate('s', null, turn, 'ready', null)).settled();
  const push = await gate('s', 'node:remote', { hubTurn: { ...turn, receivedAt: 100, announcedAt: 80 } }, 'ready', null);
  assert.equal(push.deadlineAt, 20080);
  assert(await push.confirm());
  now = 20081;
  assert(!await push.confirm());
  return trace;
}
assert.deepEqual(await exercise(path => require.resolve(`@openchamber/web/server/${path}`)), await exercise(path => resolve(reference, path)));
console.log('Real HTTP admission, inbox identity, subagent reports, conflict retries and push deadline match');
