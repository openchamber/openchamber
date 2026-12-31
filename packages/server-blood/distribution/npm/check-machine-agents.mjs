import assert from 'node:assert/strict';
import { EventEmitter, once } from 'node:events';
import { mkdtemp, rm } from 'node:fs/promises';
import { createRequire } from 'node:module';
import { tmpdir } from 'node:os';
import { join, resolve } from 'node:path';
import { pathToFileURL } from 'node:url';

const [consumer, reference] = process.argv.slice(2);
const express = createRequire(resolve(reference, 'server.js'))('express');
const require = createRequire(resolve(consumer, 'consumer.mjs'));
const load = path => import(pathToFileURL(path));
const settle = () => new Promise(done => { setTimeout(done, 25); });

async function transit(file) {
  const { createNoTransitGuard, skipRemotesForHub, NO_TRANSIT } = await load(file('nodes/no-transit'));
  const { hubServerIdOfRequest } = await load(file('upstreams/own-origin'));
  const looked = [], trace = [];
  const guard = createNoTransitGuard({
    hubOfToken: async token => { looked.push(token); if (token.endsWith('broken')) throw new Error('store'); return token.includes('hub') ? { hubServerId: 'desk' } : null; },
    hubOfUrlToken: req => req.url.includes('minted') ? { hubServerId: 'desk' } : null, marksHub: (method, path) => method === 'POST' && path === '/api/marked',
  });
  const remote = skipRemotesForHub((_req, _res, next) => { trace.push('remote'); next(); });
  const ask = async (url, token, method = 'GET', headers = {}) => {
    const req = { url, method, headers: { ...(token && { authorization: `bearer oc_client_${token}` }), ...headers } };
    let answer = 'next';
    const res = { status(code) { answer = code; return this; }, json(body) { answer = [answer, body]; } };
    guard.middleware(req, res, () => remote(req, res, () => undefined));
    await settle();
    trace.push([url, token, answer, hubServerIdOfRequest(req)]);
    return answer;
  };
  const elsewhere = '/api/session?directory=%2Fnodes%2Fabcdef123456%2Fapp';
  assert.deepEqual(await ask(elsewhere, 'hub'), [400, { error: NO_TRANSIT.message, code: 'no_transit' }]);
  assert.equal(await ask(elsewhere, 'phone'), 'next');
  await ask('/api/spaces/one', 'hub');
  await ask('/API/SPACES/one', undefined);
  await ask('/api/session', 'hub');
  await ask('/api/session/ses_1/message', 'hub');
  await ask('/api/other', 'hub');
  await ask('/api/marked', 'hub', 'POST');
  await ask('/api/session', 'broken');
  await ask('/api/spaces/minted');
  await ask('/api/fs', 'hub', 'GET', { 'x-opencode-directory': '%2Fspaces%2Fone', 'x-opencode-directory-encoding': 'uri' });
  const upgrade = async (url, token) => {
    const socket = Object.assign(new EventEmitter(), { sent: '', write(text) { this.sent += text; }, destroy() { this.sent += '<end>'; } });
    const req = { url, headers: token ? { authorization: `Bearer oc_client_${token}` } : {} };
    let passed = null;
    guard.guardUpgrade(request => { passed = request.url; })(req, socket, Buffer.alloc(0));
    const during = req.url;
    await settle();
    trace.push([token, during, passed, socket.sent]);
  };
  for (const token of ['hub', 'new-hub', 'new-hub', 'phone', undefined]) await upgrade(`/api/terminal/ws?directory=/nodes/abcdef123456/app`, token);
  await upgrade('/api/terminal/ws?directory=/app', 'hub');
  await upgrade('/api/terminal/ws?minted&directory=/spaces/one', undefined);
  for (let i = 0; i < 257; i++) await guard.identify({ headers: { authorization: `Bearer oc_client_hub-${i}` } });
  const before = looked.length;
  await upgrade('/api/terminal/ws?directory=/spaces/one', 'hub-0');
  assert.equal(looked.length, before + 1);
  return { trace, looked };
}

async function agents(file) {
  const { registerNodeWorkflowAgents, turnEntryId } = await load(file('node-self/workflow-agents'));
  const { createDispatchOutboxStore } = await load(file('node-self/outbox'));
  const { WorkflowAgentStopped } = await load(file('workflows/agent-session'));
  const dataDir = await mkdtemp(join(tmpdir(), 'oc-agents-'));
  const trace = [], ends = [], held = [];
  let clock = Date.now(), off = false, gone = false, schema = true, slots = 1, prompted = false, fail = null;
  const outcome = text => ({ state: 'completed', text, errorMessage: '', idleId: 'evt_1' });
  const run = async (kind, input) => {
    const { signal, admission, onSession, onPrompt, ...rest } = input;
    trace.push([kind, rest, admission && { id: admission.id, afterIdleId: admission.afterIdleId }]);
    if (fail) throw fail;
    if (onSession) await onSession('ses_1');
    if (admission) await admission.beforePrompt('evt_0');
    if (onPrompt) await onPrompt('evt_0');
    return new Promise((done, reject) => { ends.push(done); signal.addEventListener('abort', () => reject(new WorkflowAgentStopped())); });
  };
  const sessions = {
    start: async input => ({ sessionId: 'ses_1', outcome: await run('start', input) }), followUp: input => run('follow', input), attach: input => run('attach', input),
    interrupt: async (...args) => { trace.push(['interrupt', ...args]); }, readUsage: async () => null, sessionGone: async () => gone, hasPrompt: async () => prompted,
  };
  const store = createDispatchOutboxStore({ dataDir, now: () => clock });
  const create = () => {
    const app = express();
    const api = registerNodeWorkflowAgents(app, {
      dataDir, sessions, outbox: () => store, schemaEnabled: async () => schema, now: () => clock, logger: { warn: message => trace.push(message) },
      hubOf: async req => req.headers.hub ? { hub: req.headers.hub, hubLabel: 'Desk' } : null, agentsOff: async () => off,
      holdAnswer: (id, slot) => { held.push([id, slot.submitted]); trace.push(['hold', id, slot.submitted, slot.value ?? null]); held.slot = slot; return () => trace.push('released answer'); },
      reserveSlot: async () => { if (!slots) throw Object.assign(new Error('full'), { statusCode: 409, code: 'no_slots' }); slots--; return { bind: id => trace.push(['slot', id]), release: () => { slots++; } }; },
    });
    const server = app.listen(0, '127.0.0.1');
    return { api, server };
  };
  let current = create();
  await once(current.server, 'listening');
  const call = async (action, input, headers = { hub: 'hub' }) => {
    const response = await fetch(`http://127.0.0.1:${current.server.address().port}/api/openchamber/node/workflow-agent`, {
      method: 'POST', headers: { 'content-type': 'application/json', ...headers }, body: JSON.stringify({ action, input }) });
    const body = await response.json();
    await settle();
    trace.push([action, response.status, body]);
    return [response.status, body];
  };
  const base = { runId: 'wf_1', agentKey: 'a', directory: '/repo', requestId: 'r1', text: 'Do it', title: 'Task' };
  const answerSchema = { type: 'object', properties: { ok: { type: 'boolean' } } };
  try {
    assert.equal((await call('workflow-agent.start', base, {}))[0], 403);
    assert.equal((await call('workflow-agent.start', {}))[0], 400);
    assert.equal((await call('workflow-agent.start', { ...base, directory: '/nodes/abcdef123456/x' }))[1].code, 'no_transit');
    schema = false;
    assert.equal((await call('workflow-agent.start', { ...base, schema: answerSchema }))[1].code, 'workflow_schema_unavailable');
    schema = true;
    const first = await call('workflow-agent.start', { ...base, schema: answerSchema, requireSlot: true });
    assert.deepEqual(first, [200, { sessionId: 'ses_1', afterIdleId: 'evt_0' }]);
    assert.deepEqual(await call('workflow-agent.start', { ...base, schema: answerSchema, requireSlot: true }), first, 'a repeated request started another turn');
    assert.equal(ends.length, 1);
    assert.equal((await call('workflow-agent.start', { ...base, requestId: 'r2', requireSlot: true }))[0], 409);
    await held.slot.saveAnswer({ ok: true });
    ends.shift()(outcome('Done'));
    await settle();
    assert.equal(slots, 1);
    const [entry] = await store.list('hub');
    assert.equal(entry.id, turnEntryId('hub', entry.metadata.outcome.turn));
    assert.deepEqual(entry.metadata.outcome.answer, { value: { ok: true } });

    current.api.close(); current.server.close();
    current = create();
    await once(current.server, 'listening');
    assert.deepEqual(await call('workflow-agent.start', { ...base, schema: answerSchema }), first);
    assert.equal(trace.filter(row => row[0] === 'attach').length, 1);
    const next = { runId: 'pool_1', agentKey: 'a', directory: '/repo', requestId: 'r3', text: 'More', sessionId: 'ses_1' };
    await call('node.squad.v1', { action: 'workflow-agent.follow-up', input: next });
    ends.at(-1)(outcome('More done'));
    await settle();
    assert.deepEqual(await call('workflow-agent.attach', { ...next, afterIdleId: 'evt_0' }), [200, { armed: false }]);
    fail = Object.assign(new Error('gone'), { statusCode: 404, _tag: 'SessionNotFoundError' });
    await call('workflow-agent.follow-up', { ...next, requestId: 'r4' });
    fail = new Error('offline');
    await call('workflow-agent.start', { ...base, requestId: 'r5' });
    fail = null;
    await call('workflow-agent.usage', { directory: '/repo', sessionId: 'ses_1' });
    await call('workflow-agent.interrupt', { directory: '/repo', sessionId: 'ses_1' });
    await call('workflow-agent.cancel-admission', { directory: '/repo', requestId: 'r1' });
    await call('workflow-agent.team-rules', { directory: '', rules: '', members: [] });
    gone = true;
    assert.deepEqual(await call('workflow-agent.attach', { runId: 'wf_2', agentKey: 'b', directory: '/repo', sessionId: 'ses_9', afterIdleId: null }), [200, { armed: false }]);
    off = true;
    assert.equal((await call('workflow-agent.usage', { directory: '/repo', sessionId: 'ses_1' }))[0], 403);
    await call('workflow-agent.attach', { runId: 'wf_3', agentKey: 'c', directory: '/repo', sessionId: 'ses_8', afterIdleId: null });
    current.api.close();
    off = false;
    await call('workflow-agent.usage', { directory: '/repo', sessionId: 'ses_1' });
    return JSON.parse(JSON.stringify({ trace, entries: await store.list('hub') }).replaceAll(new Date(clock).toISOString(), 'now'));
  } finally {
    current.api.close(); current.server.close(); current.server.closeAllConnections();
    await rm(dataDir, { recursive: true, force: true });
  }
}
const own = name => require.resolve(`@openchamber/web/server/lib/${name}.js`);
const old = name => resolve(reference, 'lib', `${name}.js`);
const now = Date.now;
const start = now();
Date.now = () => start;
for (const run of [transit, agents]) assert.deepEqual(await run(own), await run(old));
Date.now = now;
const { validateJsonSchema } = await load(own('workflows/json-schema'));
assert.equal(validateJsonSchema({ type: 'object', properties: {}, additionalProperties: false }, { '': 1 }), ' is not allowed');
console.log('No-transit guard, machine workflow turns, receipts, restarts, refusals and reports match');
