import assert from 'node:assert/strict';
import { once } from 'node:events';
import { mkdtemp, realpath, rm, symlink } from 'node:fs/promises';
import { createRequire } from 'node:module';
import { tmpdir } from 'node:os';
import { join, resolve } from 'node:path';
import { pathToFileURL } from 'node:url';

const [consumer, reference] = process.argv.slice(2);
const express = createRequire(resolve(reference, 'server.js'))('express');
const require = createRequire(resolve(consumer, 'consumer.mjs'));
const load = path => import(pathToFileURL(path));

async function exercise(file) {
  const { registerHubAgentGate, registerNodeSelfRoutes, NODE_SELF_ROUTE } = await load(file('node-self/routes'));
  const { createDispatchOutboxStore } = await load(file('node-self/outbox'));
  const root = await realpath(await mkdtemp(join(tmpdir(), 'oc-self-')));
  await symlink(root, join(root, 'link'));
  const trace = [];
  let off = false, broken = null;
  const outbox = createDispatchOutboxStore({ dataDir: root });
  const app = express();
  const agentsOff = async () => { if (broken) throw broken; return off; };
  registerHubAgentGate(app, agentsOff, express);
  app.use(['/api/openchamber/control', '/api/openchamber/node/agent-action'], (req, res) => res.json({ passed: req.body?.action ?? null }));
  registerNodeSelfRoutes(app, {
    readStatus: async () => { if (broken) throw broken; return { name: 'desk', slots: { total: 3, busy: 0, free: 3 } }; }, readProjects: async () => ['project'], readSidebar: async () => ({ groups: [] }),
    chatsRoots: () => [join(root, 'link'), join(root, 'missing')], isActiveClientToken: async token => token === 'live', agentsOff, outbox,
    hubOf: async req => req.headers.hub ? { hub: req.headers.hub, hubLabel: 'Hub' } : null,
    writeSlotSetting: async total => { trace.push(['slots', total]); }, writeIcon: async icon => { trace.push(['icon', icon]); },
  });
  app.use((error, _req, res, _next) => res.status(error.status ?? 500).json({ caught: error.type ?? error.message }));
  const server = app.listen(0, '127.0.0.1');
  await once(server, 'listening');
  const call = async (method, path, body, headers = { hub: 'one' }, raw) => {
    const response = await fetch(`http://127.0.0.1:${server.address().port}${path}`, {
      method, headers: { 'content-type': 'application/json', ...headers }, body: raw ?? (body && JSON.stringify(body)) });
    const answer = [response.status, await response.json(), response.headers.get('cache-control')];
    trace.push([method, path, ...JSON.parse(JSON.stringify(answer).replaceAll(root, '/root'))]);
    return answer;
  };
  const metadata = { source: 'openchamber-session', sessionID: 'ses_1', state: 'completed', title: 'Task', status: 'done' };
  const entry = (id, recipient, extra) => ({ id, hub: 'one', recipient, sessionId: 'ses_1', text: 'private', description: 'd', metadata: { ...metadata, ...extra }, wake: false, at: new Date(4e12).toISOString(), acked: false });
  try {
    assert.equal(NODE_SELF_ROUTE, '/api/openchamber/node');
    const base = NODE_SELF_ROUTE;
    for (const token of ['Bearer live', 'Bearer old']) await call('GET', `${base}/status`, undefined, { authorization: token });
    await call('GET', `${base}/projects`);
    await outbox.write(entry('msg_aaaaaaaa', { kind: 'session', sessionId: 'ses_p' }));
    await outbox.write(entry('msg_bbbbbbbb', { kind: 'workflow-agent', runId: 'r', agentKey: 'a' }, { outcome: { turn: 't', requestId: 'q', errorMessage: '', usage: null, answer: { value: 1 } } }));
    await outbox.write(entry('msg_cccccccc', { kind: 'workflow-agent', runId: 'r', agentKey: 'b' }, { outcome: { kind: 'other' } }));
    assert.equal((await call('GET', `${base}/outbox`, undefined, {}))[0], 403);
    assert.equal((await call('GET', `${base}/outbox?after=bad`))[0], 400);
    await call('GET', `${base}/outbox?after=msg_aaaaaaaa`);
    await call('GET', `${base}/outbox`, undefined, { hub: 'two' });
    off = true;
    const [, withheld] = await call('GET', `${base}/outbox`);
    assert.equal(withheld.entries.length, 2);
    assert(!JSON.stringify(withheld).includes('private'), 'a turned-off machine still sent its answers');
    const control = '/api/openchamber/control';
    for (const action of ['lead.answer', 'lead.handover', 'session.create', 'leads.list', undefined]) await call('POST', control, { action });
    await call('POST', `${control}/more`, {});
    await call('GET', control);
    await call('POST', `${base}/agent-action`, { action: 'usage.read' });
    await call('POST', control, undefined, undefined, '{');
    off = false;
    await call('POST', control, { action: 'session.create' });
    await call('POST', `${base}/outbox/ack`, { ids: ['msg_aaaaaaaa', 'msg_unknown1'] });
    for (const [path, body] of [['outbox/ack', {}], ['icon', { icon: 'server' }], ['icon', { icon: 'x' }], ['slots', { total: 5 }], ['slots', { total: 65 }]]) {
      await call(path === 'outbox/ack' ? 'POST' : 'PUT', `${base}/${path}`, body);
    }
    broken = new Error('');
    await call('GET', `${base}/status`);
    await call('GET', `${base}/outbox`);
    broken = new Error('store');
    await call('POST', control, {});
    return trace;
  } finally { server.close(); server.closeAllConnections(); await rm(root, { recursive: true, force: true }); }
}
assert.deepEqual(await exercise(name => require.resolve(`@openchamber/web/server/lib/${name}.js`)), await exercise(name => resolve(reference, 'lib', `${name}.js`)));
console.log('Machine status, projects, outbox pages, withheld answers, agent gate, icon and slots match');
