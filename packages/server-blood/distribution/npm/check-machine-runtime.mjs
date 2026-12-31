import assert from 'node:assert/strict';
import { mkdtemp, rm } from 'node:fs/promises';
import { createServer } from 'node:http';
import { createRequire } from 'node:module';
import os from 'node:os';
import { join, resolve } from 'node:path';
import { pathToFileURL } from 'node:url';

const [install, oracle] = process.argv.slice(2).map(path => resolve(path));
const require = createRequire(join(oracle, 'lib/index.js'));
const express = require('express');
const packaged = join(install, 'node_modules/@openchamber/web/build/server');
const load = root => file => import(pathToFileURL(join(root, 'lib', file)));
const listen = async handler => {
  const server = createServer(handler);
  await new Promise(done => server.listen(0, '127.0.0.1', done));
  return { url: `http://127.0.0.1:${server.address().port}`, close: () => { server.closeAllConnections(); server.close(); } };
};

async function trace(root, slots) {
  const modules = load(root);
  const [{ createMachinesRuntime, machineWork, closeMachinesRuntimes }, { createNodeRegistry }, { HUB_CLIENT_KIND: clientKind }] = await Promise.all(
    ['nodes/wiring.js', 'nodes/registry.js', 'client-auth/hub-clients.js'].map(modules));
  const { remoteAssignments } = await modules('openchamber-control/assignment-routing.js');
  const dataDir = await mkdtemp(join(os.tmpdir(), 'machine-runtime-'));
  const asked = [];
  const status = { v: 1, serverId: 'machine-1', name: 'island', version: '9.9.9', platform: 'linux', capabilities: ['node.hub.v1', 'node.agent-tools.v1'], slots: { total: 2, busy: 0, free: 2 } };
  const project = { directory: '/srv/app', name: 'app', identity: 'github.com/acme/app', defaultBranch: 'main', worktrees: [] };
  const machine = await listen(async (req, res) => {
    const body = (await req.toArray()).join('');
    if (req.method !== 'GET') asked.push([req.method, req.url, body && JSON.parse(body)]);
    if (req.url === '/health') return res.end('{"serverId":"machine-1"}');
    if (req.url === '/api/openchamber/node/status') return res.end(JSON.stringify(status));
    if (req.url === '/api/openchamber/node/projects') return res.end(JSON.stringify({ projects: [project] }));
    if (req.url === '/api/openchamber/node/outbox') return res.end('{"entries":[],"next":null}');
    if (req.method === 'POST') return res.end(JSON.stringify({ sessionId: 'ses_new', directory: '/srv/app', promptDispatched: true }));
    res.end('{}');
  });
  const written = [];
  const registry = createNodeRegistry({ directory: join(dataDir, 'nodes') });
  const { node } = await registry.add({ name: 'island', serverId: 'machine-1', source: 'pairing', routes: [{ kind: 'direct', url: machine.url }], clientId: 'c1', token: 'oc_client_hub', last: null });
  await registry.update(node.id, entry => ({ ...entry, agents: true, auto: true }));
  const settings = { nodeAgentSlots: 3, autoIncludesLocal: false, projects: [] };
  const runtime = createMachinesRuntime({
    dataDir, version: '9.9.9', saveMachineIcon: async () => undefined, readSettings: async () => settings, readSessionStates: () => ({}),
    openCodeClient: () => ({ session: { get: async () => { throw Object.assign(new Error('not found'), { _tag: 'SessionNotFoundError' }); } } }),
    getServerId: async () => 'hub', getRelayIdentity: async () => { throw new Error('no relay'); },
    authenticateClientToken: async token => token === 'hub' ? { client: { clientKind, label: 'desk' }, hubServerId: 'other' } : { client: { clientKind: null } },
    readSessionMetadata: async () => undefined, updateSessionMetadata: async () => ({ changed: false }),
    globalEventHub: { subscribeEvent: () => () => undefined, subscribeStatus: () => () => undefined, injectEvent: () => undefined },
    broadcastUiEvent: () => undefined, buildOpenCodeUrl: route => `${machine.url}/opencode${route}`, getOpenCodeAuthHeaders: () => ({}),
    ...(slots && { writeSlotSetting: async total => { written.push(total); } }),
  });
  const app = express();
  runtime.registerRoutes(app, express, { classifyRequestScope: () => 'local' }, { sessions: {}, schemaEnabled: () => false, holdAnswer: async () => undefined });
  const hub = await listen(app);
  const rows = [];
  const scrub = value => JSON.parse(JSON.stringify(value ?? null).replaceAll(node.id, 'NODE').replaceAll(machine.url, 'URL').replaceAll(new URL(machine.url).host, 'HOST').replace(/"\d{4}-\d\d-\d\dT[^"]+"/g, '"TIME"'));
  try {
    await runtime.start();
    for (let tries = 0; tries < 100 && !(await (await fetch(`${hub.url}/api/openchamber/nodes`)).json()).nodes[0]?.last; tries++) await new Promise(done => { setTimeout(done, 50); });
    const send = async (method, path, body, token = 'app') => {
      const answer = await fetch(hub.url + path, { method, headers: { authorization: `Bearer ${token}`, 'content-type': 'application/json' }, body: body && JSON.stringify(body) });
      const json = await answer.json().catch(() => null);
      rows.push([method, path.replace(node.id, 'NODE'), answer.status, scrub(json)]);
    };
    await send('GET', '/api/openchamber/nodes');
    await send('GET', '/api/openchamber/node/status', undefined, 'hub');
    await send('PUT', '/api/openchamber/node/slots', { total: 5 }, 'hub');
    await send('PATCH', `/api/openchamber/nodes/${node.id}`, { slots: 4 });
    await send('POST', '/api/openchamber/nodes/auto', { directory: dataDir });
    const act = async (action, input) => {
      const here = async (...args) => ({ here: args });
      const answer = await machineWork.route(action, input, null, { contextSessionId: 'ses_parent' }, here).catch(({ message, statusCode, code }) => ({ message, statusCode, code }));
      rows.push([action, scrub(answer)]);
    };
    await act('machines.list', {});
    await act('session.create', { prompt: 'x', ownWork: true, target: { kind: 'auto' } });
    await act('session.create', { prompt: 'x', ownWork: true, directory: `/nodes/${node.id}/srv/app`, target: { kind: 'node', node: 'island' } });
    await act('session.list', { mine: true });
    await act('session.stop', { sessionId: 'ses_new' });
    await act('models.search', { target: { kind: 'auto' } });
    const tracked = await machineWork[root === packaged && !slots ? 'trackStart' : 'reserveSlot']();
    tracked.bind('ses_x');
    tracked.release();
    const control = remoteAssignments({ machineWork }, async () => ({}), async () => ({ failedIds: [] }), async () => false);
    const launch = () => control.run('session.create', { requireSlot: true }, { hub: 'other', hubLabel: 'desk' }, async options => {
      await options.beforePrompt(`ses_${rows.length}`);
      return { promptDispatched: true };
    }).catch(({ name, message, statusCode, code }) => ({ name, message, statusCode, code }));
    for (let turn = 0; turn < 4; turn++) rows.push(['launch', await launch()]);
  } finally {
    runtime.close();
    closeMachinesRuntimes();
    hub.close();
    machine.close();
    await rm(dataDir, { recursive: true, force: true, maxRetries: 5, retryDelay: 100 });
  }
  return { rows, written, asked: scrub(asked) };
}
const added = new Set(['activity', 'running', 'localActivity']);
const released = value => JSON.parse(JSON.stringify(value, (key, item) => added.has(key) ? undefined : item));
const [ours, theirs] = [await trace(packaged, true), await trace(oracle, true)];
assert.deepEqual(released(ours), released(theirs));
const listed = ours.rows[0][3];
assert.deepEqual([listed.nodes[0].running, listed.nodes[0].activity.kind], [0, 'unknown']);
const current = await trace(packaged, false);
const find = (log, name) => log.rows.findLast(row => row[0] === name)[1];
assert.equal(find(current, 'models.search').statusCode, 400);
assert.match(find(current, 'models.search').message, /^Automatic machine choice is not available/);
assert.deepEqual(Object.keys(find(current, 'machines.list').thisComputer), ['name', 'reach', 'version', 'directories']);
assert.equal(find(ours, 'launch').code, 'no_free_slot');
assert.deepEqual(find(current, 'launch'), { promptDispatched: true });
assert.equal(current.rows[1][3].slots.free, 1);
assert.ok(current.rows[1][3].capabilities.includes('node.squad.coordinator.v3'));
console.log(`Machine runtime matches with slots; ${ours.rows.length} answers, and follows the resource report without them`);
