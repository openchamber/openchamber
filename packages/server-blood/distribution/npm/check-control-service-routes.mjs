import assert from 'node:assert/strict';
import path from 'node:path';
import { createRequire } from 'node:module';
import { pathToFileURL } from 'node:url';
import { once } from 'node:events';
import { request } from 'node:http';

const root = path.resolve(process.argv[2]);
const express = createRequire(path.resolve(process.argv[3] ?? root, 'index.js'))('express');
const load = name => import(pathToFileURL(path.join(root, 'lib', name + '.js')));
const { registerOpenChamberControlRoutes } = await load('openchamber-control/routes');
const { OpenChamberControlError } = await load('openchamber-control/error');
const { markHubRequest } = await load('upstreams/own-origin');
const { NODE_AGENT_ROUTE } = await load('nodes/agent-actions');
const app = express();
const hub = { id: 'peer' };
const started = Promise.withResolvers();
const aborted = Promise.withResolvers();
let callerRequest;
let last;
app.use((req, res, next) => {
  if (req.headers.peer) markHubRequest(req, hub.id);
  next();
});
registerOpenChamberControlRoutes(app, {
  controlService: {
    async execute(action, input, directory, options) {
      last = { action, input, directory, options };
      if (action === 'error') throw new OpenChamberControlError('partial', 409, { code: 'partial', partial: true, partialAction: 'create', sessionId: 's', directory: '/repo' });
      if (action === 'long') {
        options.signal.addEventListener('abort', () => aborted.resolve(), { once: true });
        started.resolve();
        await aborted.promise;
      }
      if (options.hubCaller) {
        assert.equal(options.hubCaller, hub);
        assert.equal(await options.hubStanding(), 'active');
      }
      return { input, action, directory };
    },
    answerPage: input => input, secretFields: input => input, forgetSavedSecret: input => input, answerSecret: input => input,
  },
  laterPages: { load: async () => {}, snapshot: sessionId => ({ sessionId }) },
  hubCallerOf: async req => { callerRequest = req; return req.headers.peer ? hub : null; },
  hubStandingOf: async req => { assert.equal(req, callerRequest); return 'active'; },
});
const server = app.listen(0, '127.0.0.1');
await once(server, 'listening');
const url = `http://127.0.0.1:${server.address().port}`;
const control = '/api/openchamber/control';
async function call(route, status, data, peer = false) {
  const res = await fetch(url + route, { headers: { 'content-type': 'application/json', ...(peer && { peer: '1' }) }, method: data ? 'POST' : 'GET', body: JSON.stringify(data) });
  const body = await res.json();
  assert.equal(res.status, status, JSON.stringify(body));
  return body;
}
try {
  assert.deepEqual(await call(control, 200, { action: 'x', input: [], contextDirectory: '/x' }), { action: 'x', input: {}, directory: '/x' });
  assert.ok(last.options.signal instanceof AbortSignal);
  assert.equal(last.options.signal.aborted, false);
  await call(control, 403, { action: 'secret.list' });
  await call(control, 403, { action: 'projects.list' }, true);
  await call(NODE_AGENT_ROUTE, 403, { action: 'projects.list' });
  await call(NODE_AGENT_ROUTE.toUpperCase() + '/', 200, { action: 'projects.list' }, true);
  assert.equal((await call(NODE_AGENT_ROUTE, 400, { action: 'projects.list', input: { target: 'else' } }, true)).code, 'no_transit');
  assert.deepEqual(await call(control, 409, { action: 'error' }), { error: 'partial', partial: true, code: 'partial', partialAction: 'create', sessionId: 's', directory: '/repo' });
  assert.deepEqual(await call('/api/openchamber/render/answer', 200, { x: 1 }), { x: 1 });
  await call('/api/openchamber/render/later', 400, undefined, true);
  assert.deepEqual(await call('/api/openchamber/render/later?sessionId=s', 200), { sessionId: 's' });
  for (const [route, data] of [['fields', undefined], ['answer', { ok: true }], ['forget-saved', { ok: true }]]) {
    await call('/api/openchamber/secret/' + route, 403, data, true);
    assert.deepEqual(await call('/api/openchamber/secret/' + route, 200, data), data ?? {});
  }
  assert.equal((await call('/api/openchamber/secret/connection', 200)).canSendValues, true);
  const req = request(url + control, { method: 'POST', headers: { 'content-type': 'application/json' } });
  req.on('error', () => {});
  req.write('{"action":');
  req.end('"long"}');
  await started.promise;
  req.destroy();
  await aborted.promise;
  assert.ok(last.options.signal.aborted);
  console.log('control routes: Express, disconnect, peer identity, partial errors and cards passed');
} finally { server.closeAllConnections(); server.close(); }
