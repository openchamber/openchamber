import assert from 'node:assert/strict';
import { once } from 'node:events';
import { createRequire } from 'node:module';
import { resolve } from 'node:path';
import { pathToFileURL } from 'node:url';

const [consumer, reference] = process.argv.slice(2);
const require = createRequire(resolve(consumer, 'consumer.mjs'));
const express = createRequire(resolve(reference, 'lib/guests/service.js'))('express');
async function exercise(file) {
  const load = name => import(pathToFileURL(file(`lib/${name}.js`)).href);
  const { markOwnOriginClient, markHubRequest } = await load('upstreams/own-origin');
  const api = await load('nodes/tool-view');
  const client = {};
  const properties = { sessionId: 'session', projectId: 'project', planId: 'plan', title: 'Release', directory: '/project' };
  const event = { type: 'openchamber:plan-open-request', properties };
  const accept = payload => api.acceptsToolViewEvent(client, payload);
  assert(accept(event));
  markOwnOriginClient(client);
  assert(!accept(event));
  const close = api.registerToolView(client, properties.sessionId, 'hub');
  const events = [event, ...['browser-control-request', 'file-open-request', 'page-settled', 'page-waiting',
    'render-later.updated', 'workflow-run', 'workflow-run-removed', 'heartbeat', 'event-stream-ready', 'irrelevant']
    .map(name => ({ type: `openchamber:${name}`, properties: { ...properties, sessionID: 'other', context: properties,
      run: { parentSessionId: 'session' }, parentSessionId: null } }))];
  const accepted = events.map(accept);
  assert.deepEqual(accepted, [true, true, true, false, false, false, true, false, true, true, false]);
  const read = [];
  const app = express();
  app.use((req, _res, next) => { markHubRequest(req, req.headers['x-test-hub']); next(); });
  api.registerViewedPlanRoute(app, async (...args) => { read.push(args); return { raw: 'content' }; });
  const server = app.listen(0, '127.0.0.1');
  await once(server, 'listening');
  try {
    const grant = () => api.grantViewedPlan(client, event).properties.grant;
    const request = async (key, hub = 'hub') => {
      const response = await fetch(`http://127.0.0.1:${server.address().port}/api/openchamber/sessions/session/tool-plan`, {
        method: 'POST', headers: { 'Content-Type': 'application/json', 'x-test-hub': hub }, body: JSON.stringify({ grant: key }),
      });
      return [response.status, response.headers.get('cache-control'), await response.json()];
    };
    const stale = grant();
    const current = grant();
    const results = [await request(stale), await request(current, 'other'), await request(current), await request(current)];
    const last = grant();
    close();
    results.push(await request(last));
    assert.deepEqual(results.map(([status]) => status), [403, 403, 200, 403, 403]);
    assert.deepEqual(read, [['project', 'plan']]);
    assert.equal(api.grantViewedPlan(client, event), null);
    return { accepted, results };
  } finally { close(); server.close(); }
}
assert.deepEqual(await exercise(path => require.resolve(`@openchamber/web/server/${path}`)), await exercise(path => resolve(reference, path)));
console.log('Own-origin client identity, scoped events and single-use plan handoff match');
