import './profile-guard.mjs';
import assert from 'node:assert/strict';
import { spawn } from 'node:child_process';
import { randomUUID } from 'node:crypto';
import { once } from 'node:events';
import { mkdirSync, mkdtempSync, readFileSync, rmSync, writeFileSync } from 'node:fs';
import { createServer } from 'node:http';
import { createInterface } from 'node:readline';

const [root, profile, dist] = ['control', 'profile', 'dist'].map(name => mkdtempSync(`/tmp/opencode/oc-${name}-`));
const token = randomUUID();
const password = randomUUID();
const upstreamAuth = `Basic ${randomUUID()}`;
const cli = { authorization: `Bearer ${token}` };
const control = '/api/openchamber/control';
const node = '/api/openchamber/node/agent-action';
const agent = '/api/openchamber/agent-tool';
const forged = { sessionID: 'ses_owner', messageID: 'msg_1', callID: 'call_1', tool: 'openchamber',
  input: { action: 'session.list', limit: 2 } };
const calls = [];
const held = Promise.withResolvers();
let peerPage;
let partial = false;
let withLocation = true;
let silent = false;
const upstream = createServer((req, res) => {
  assert.equal(req.method, 'GET');
  assert.ok(req.headers.authorization === upstreamAuth, 'Unexpected upstream authorization');
  assert.ok(req.headers.cookie === undefined, 'Cookie forwarded upstream');
  assert.equal(decodeURIComponent(req.headers['x-opencode-directory']), root);
  calls.push(req.url);
  res.setHeader('content-type', 'application/json');
  if (req.url === '/api/plugin') return res.end('{"data":[{}]}');
  if (req.url === '/api/skill') return res.end(JSON.stringify({
    location: withLocation ? { directory: root } : undefined,
    data: [{ name: 'fixture:read', path: 'skill://fixture/read' }, { name: 'other:read', path: 'skill://other/read' }],
  }));
  if (req.url === '/api/form') return res.end('{"data":[]}');
  if (req.url === '/api/permission/request') {
    if (silent) res.statusCode = 503;
    return res.end('{"data":[]}');
  }
  if (req.url === '/api/session/active') return res.end('{"data":{"ses_owner":{"type":"busy"}}}');
  if (peerPage && req.url === '/api/session?limit=500') {
    peerPage.resolve(() => res.end(JSON.stringify({ data: [{ id: 'ses_owner', directory: root }], cursor: { next: 'page' } })));
    return;
  }
  if (req.url === '/api/session?limit=500') return res.end(JSON.stringify({
    data: [
      { id: 'ses_owner', location: { directory: root }, title: 'Owner', metadata: { private: 'omit' } },
      { id: 'ses_foreign', location: { directory: dist } },
      { id: 'ses_invisible', location: { directory: root }, metadata: { hidden: true } },
      { id: 'ses_child', location: { directory: root }, parentID: 'ses_owner' },
      { id: 'ses_archived', location: { directory: root }, time: { archived: 12 } },
    ], cursor: { next: 'page' },
  }));
  if (req.url === '/api/session?limit=500&cursor=page') return res.end(JSON.stringify({
    partial, data: [{ id: 'ses_worker', location: { directory: root }, title: 'Worker' }], cursor: { next: 'end' },
  }));
  if (req.url === '/api/session?limit=500&cursor=end') return res.end('{"data":[],"cursor":{"next":null}}');
  const id = req.url.split('/').at(-1);
  const answer = () => res.end(JSON.stringify({ data: { id, location: { directory: id === 'ses_foreign' ? dist : root },
    metadata: { hidden: id === 'ses_hidden' } } }));
  if (id === 'ses_held') return held.resolve(answer);
  answer();
});
upstream.listen(0, '127.0.0.1');
await once(upstream, 'listening');
const model = { providerID: 'fixture', modelID: 'local' };
const home = `${profile}/home`;
const cfg = `${home}/.config/opencode`;
mkdirSync(cfg, { recursive: true });
writeFileSync(`${cfg}/opencode.json`, JSON.stringify({ mcp: { fixture: {
  type: 'local', command: ['never-run'], enabled: false, environment: { KEY: 'private' },
} } }));
writeFileSync(`${profile}/settings.json`, JSON.stringify({
  projects: [{ id: 'one', path: root, label: 'Allowed' }, { id: 'two', path: dist, label: 'Other' }],
  defaultModel: 'fixture/local', favoriteModels: [model],
}));
const child = spawn(process.argv[2], [], { env: {
  HOME: home, PATH: '', OPENCHAMBER_LOCAL_DIRECTORY: root, OPENCHAMBER_LOCAL_PROFILE: profile,
  OPENCHAMBER_LOCAL_OPENCODE_HOME: home,
  OPENCHAMBER_LOCAL_TOKEN: token, OPENCHAMBER_LOCAL_SERVER_ID: randomUUID(),
  OPENCHAMBER_LOCAL_DIST: dist, OPENCHAMBER_LOCAL_UI_PASSWORD: password,
  OPENCHAMBER_LOCAL_DISPOSABLE_OPENCODE: '1', OPENCHAMBER_LOCAL_OPENCODE_PORT: String(upstream.address().port),
  OPENCHAMBER_LOCAL_OPENCODE_AUTHORIZATION: upstreamAuth,
} });
const exit = once(child, 'exit');
try {
  const { value } = await createInterface({ input: child.stderr })[Symbol.asyncIterator]().next();
  const base = /^Listening on (http:\/\/127\.0\.0\.1:\d+)$/.exec(value)?.[1];
  assert.ok(base);
  const send = (path, fields, body, method = 'POST') => fetch(base + path, { method,
    headers: { 'content-type': 'application/json', ...fields }, body: JSON.stringify(body), signal: AbortSignal.timeout(6000) });
  const check = async (path, fields, body, status = 200, method = 'POST') => {
    const response = await send(path, fields, body, method);
    assert.equal(response.status, status, `${path} ${body?.action ?? ''}`);
    assert.equal(response.headers.get('cache-control'), 'no-store');
    return response.json();
  };
  const origin = { origin: base, 'sec-fetch-site': 'same-origin' };
  const login = await send('/auth/session', origin, { password });
  assert.equal(login.status, 200);
  const ui = { ...origin, cookie: login.headers.get('set-cookie').split(';')[0] };
  const projects = { action: 'projects.list' };
  const models = { action: 'models.list' };
  const status = sessionId => ({ action: 'session.status', input: { sessionId } });
  await check(control, {}, projects, 401);
  await check(control, { ...cli, ...ui }, projects, 401);
  await check(control, { ...cli, origin: 'https://other.invalid' }, projects, 403);
  await check(control, { authorization: `Bearer ${randomUUID()}` }, projects, 401);
  for (const action of ['terminal.list', 'terminal.read', 'actions.list', 'actions.logs']) {
    const body = { action, input: { sessionId: 'ses_owner', directory: root } };
    await check(control, {}, body, 401);
    for (const owner of [cli, ui]) {
      const tool = `openchamber_${action.split('.')[0]}`;
      assert.deepEqual(await check(control, owner, body, 403), {
        error: `${action} is available only to agents through the ${tool} tool`,
      });
    }
  }
  const command = { cwd: root, commands: ['exit 0'] };
  await check('/api/fs/exec', {}, command, 401);
  await check('/api/fs/exec', cli, { ...command, background: true }, 400);
  await check('/api/fs/exec', cli, { ...command, cwd: home }, 403);
  assert.match((await check('/api/fs/exec', cli, command, 501)).error, /trusted project command runner/);
  await check('/api/fs/exec/missing', cli, undefined, 404, 'GET');
  await check(control, cli, { action: 'secret.run' }, 403);
  await check(control, cli, { action: 'secret.forget' }, 400);
  await check(control, cli, { action: 'secret.request', input: { label: 'Test', reason: 'Fixture' } }, 400);
  for (const owner of [cli, ui]) {
    assert.deepEqual(await check(agent, owner, forged, 401), { error: 'Unauthorized' });
    await check(node, owner, projects, 403);
    for (const [action, input, error] of [
      ['session.archive', { sessionId: 'ses_owner' }, 'session.archive needs a calling session'],
      ['watch.start', { childIds: ['ses_worker'] }, 'Use Watch from the session receiving the reports'],
      ['wait.stop', { waitId: 'pending' }, 'wait.stop must be called from a session'],
      ['workflow.list', {}, 'Workflow actions need the calling session'],
      ['workflow.stop', { runId: 'running' }, 'Workflow actions need the calling session'],
    ]) {
      assert.deepEqual(await check(control, owner, { action, input }, 400), { error });
    }
    assert.deepEqual(await check(control, owner, { action: 'session.send', input: { sessionId: 'ses_owner', text: 'not dispatched' } }, 400), { error: 'prompt is required' });
    await check(control, owner, { ...projects, contextDirectory: dist }, 403);
    await check(control, owner, { action: 'schedule.create', input: { target: { kind: 'node', node: 'other' } } }, 403);
    assert.deepEqual(await check(control, owner, { action: 'fixture.unknown' }, 400), { error: 'Unsupported OpenChamber action: fixture.unknown' });
    const result = await check(control, owner, projects);
    assert.equal(result.projects.length, 1);
    assert.equal(result.projects[0].path, root);
    assert.equal(result.projects[0].id, `path_${Buffer.from(root).toString('base64url')}`);
    assert.equal(result.projects[0].label, 'Allowed');
    assert.deepEqual(await check(control, owner, models), { defaultModel: 'fixture/local', defaultVariant: null,
      defaultAgent: null, favoriteModels: [model], recentModels: [] });
  }
  assert.equal((await send(control, cli, { ...projects, pad: 'x'.repeat(1048576) })).status, 413);
  const invite = (await check('/api/client-auth/pairing/sessions', cli, { allowedClientKinds: ['hub'] }, 201)).pairing;
  const grant = await check('/api/client-auth/pairing/redeem', cli, { pairingId: invite.id, secret: invite.secret,
    clientKind: 'hub', hubServerId: randomUUID() });
  const hub = { authorization: `Bearer ${grant.clientToken}` };
  for (const route of ['/api/notifications/channels', '/api/usage-history', '/api/agent-memory/all']) {
    await check(route, hub, undefined, 403, 'GET');
  }
  await check('/api/agent-memory/item?scope=global', hub, { body: 'forbidden' }, 403, 'PATCH');
  await check(control, hub, projects, 403);
  await check(agent, hub, forged, 401);
  for (const body of [{ ...projects, contextDirectory: root },
    { ...projects, input: { directory: '\u00a0/nodes/other\ufeff' } },
    { ...projects, input: { directory: '\ufeff/spaces/other\u00a0' } }]) {
    const refusal = await check(node, hub, body, 400);
    assert.equal(refusal.code, 'no_transit');
  }
  {
    const clients = `${profile}/remote-clients.json`;
    const state = JSON.parse(readFileSync(clients, 'utf8'));
    const row = state.clients.find(item => item.id === grant.client.id);
    assert.ok(row && row.agentsOff === false);
    for (const value of [undefined, null, 'false', 0, {}, true]) {
      row.agentsOff = value;
      writeFileSync(clients, JSON.stringify(state));
      const refusal = await send(node, hub, { action: 'session.list', input: { limit: 1 } });
      assert.ok([401, 403].includes(refusal.status));
      await refusal.body.cancel();
    }
    row.agentsOff = false;
    writeFileSync(clients, JSON.stringify(state));
    const settings = `${profile}/settings.json`;
    const savedSettings = readFileSync(settings, 'utf8');
    writeFileSync(settings, JSON.stringify({ ...JSON.parse(savedSettings), agentControlToolEnabled: false }));
    await check(node, hub, projects, 403);
    await check(control, cli, projects);
    writeFileSync(settings, '{');
    await check(node, hub, projects, 403);
    writeFileSync(settings, savedSettings);
    for (const action of [projects, models]) assert.deepEqual(await check(node, hub, action), await check(control, cli, action));
  }
  assert.deepEqual(calls, []);
  const mcp = '/api/config/mcp';
  const machine = '/api/config/machine-mcp';
  const get = async (path, fields, status = 200) => {
    const r = await fetch(base + path, { headers: fields });
    assert.equal(r.status, status, path);
    assert.equal(r.headers.get('cache-control'), 'no-store');
    return r.json();
  };
  const publicServer = { name: 'fixture', type: 'local', scope: 'user', disabled: true };
  assert.deepEqual(await get(machine, cli), [publicServer]);
  assert.deepEqual(await get(`${machine}/fixture`, ui), publicServer);
  assert.deepEqual(await get(mcp, hub), [publicServer]);
  assert.deepEqual(await get(`${mcp}/fixture`, hub), publicServer);
  assert.deepEqual((await get(`${mcp}/fixture`, cli)).environment, { KEY: 'private' });
  const encoded = { ...cli, 'x-opencode-directory': encodeURIComponent(root) };
  for (const fields of [{ ...cli, 'x-opencode-directory': root }, { ...encoded, 'x-opencode-directory-encoding': 'uri' }]) {
    assert.deepEqual(await get(machine, fields), [publicServer]);
  }
  await get(machine, encoded, 400);
  assert.equal((await send(machine, { ...cli, 'x-opencode-directory': dist }, undefined, 'GET')).status, 403);
  await get(`${mcp}?directory=${encodeURIComponent(dist)}`, cli, 403);
  await get(mcp, {}, 401);
  await check(`${mcp}/new`, hub, { command: ['never-run'] }, 403);
  const save = await send(`${mcp}/new`, cli, { command: ['never-run'], disabled: true });
  assert.equal(save.status, 200);
  assert.equal((await get(`${mcp}/new`, cli)).disabled, true);
  const saved = readFileSync(`${cfg}/opencode.json`, 'utf8');
  const update = await send(`${mcp}/new?directory=${encodeURIComponent(root)}`, cli, { disabled: false }, 'PATCH');
  assert.equal(update.status, 403);
  assert.equal(readFileSync(`${cfg}/opencode.json`, 'utf8'), saved);
  assert.equal((await send(`${mcp}/new`, cli, { codemode: true }, 'PATCH')).status, 200);
  assert.equal((await get(`${mcp}/new`, ui)).codemode, true);
  assert.equal((await send(`${mcp}/new`, cli, undefined, 'DELETE')).status, 200);
  await get(`${mcp}/new`, cli, 404);
  assert.deepEqual(calls, []);
  console.log('MCP: owner and machine projections, hub redaction, user edits and denied project activation');
  const configured = `${root}/extra/one`;
  mkdirSync(configured, { recursive: true });
  writeFileSync(`${configured}/SKILL.md`, '---\nname: extra\ndescription: Local\n---\nRead\n');
  writeFileSync(`${dist}/SKILL.md`, '---\nname: other\ndescription: Outside\n---\nDenied\n');
  writeFileSync(`${cfg}/opencode.jsonc`, JSON.stringify({ skills: { paths: ['extra', dist] } }));
  const skillNames = async suffix => (await get(`/api/config/skills${suffix}`, cli)).skills.map(row => row.name);
  assert.deepEqual(await skillNames(''), ['fixture:read', 'other:read', 'extra']);
  assert.deepEqual(await skillNames('?machineOnly=1'), ['fixture:read']);
  withLocation = false;
  assert.deepEqual(await skillNames('?machineOnly=1'), []);
  withLocation = true;
  assert.deepEqual(calls, Array(3).fill(['/api/plugin', '/api/skill']).flat());
  calls.length = 0;
  const list = input => ({ action: 'session.list', input });
  for (const input of [{ leads: true }, { mine: true }, { peers: true }, { unknown: true }]) {
    await check(control, cli, list(input), 400);
  }
  assert.deepEqual(calls, []);
  for (const owner of [cli, ui]) {
    const result = await check(control, owner, list({ limit: 2 }));
    assert.deepEqual(result.sessions.map(row => row.id), ['ses_owner', 'ses_worker']);
    assert.equal(result.directory, null);
    assert.ok(!JSON.stringify(result).includes('private'));
  }
  assert.deepEqual((await check(control, cli, list({ busy: true }))).sessions.map(row => row.id), ['ses_owner']);
  assert.deepEqual((await check(control, cli, list({ query: 'worker' }))).sessions.map(row => row.id), ['ses_worker']);
  assert.deepEqual((await check(control, cli, list({ children: true, all: true }))).sessions.map(row => row.id),
    ['ses_owner', 'ses_child', 'ses_archived', 'ses_worker']);
  const types = async () => (await check(control, cli, list({ withStatus: true }))).sessions.map(row => row.status);
  assert.deepEqual(await types(), [{ type: 'busy' }, { type: 'idle' }]);
  silent = true;
  assert.deepEqual(await types(), [{ type: 'unknown' }, { type: 'unknown' }]);
  await check(control, cli, list({ busy: true }), 503);
  silent = false;
  partial = true;
  await check(control, cli, list({}), 503);
  partial = false;
  assert.equal(calls.filter(path => path.endsWith('cursor=end')).length, 7);
  calls.length = 0;
  await check(control, cli, status('ses_invisible'), 404);
  assert.deepEqual(calls, []);
  console.log('Session list: scoped pagination, hidden IDs, filters, partial refusal and terminal page');
  const folder = { id: 'a', name: 'Local', parentId: null, createdAt: 1 };
  const created = await send('/api/session-folders', cli, { changes: [{ type: 'create', scopeKey: root, folder }] }, 'PATCH');
  assert.equal(created.status, 200);
  assert.deepEqual(await check(control, ui, { action: 'folder.list', input: { directory: root } }), {
    scopeKey: root, folders: [{ id: 'a', name: 'Local', parentId: null, memberCount: 0 }], currentFolder: null,
  });
  for (const id of ['ses_foreign', 'ses_hidden']) await check(control, cli, status(id), 404);
  for (const [id, type] of [['ses_owner', 'busy'], ['ses_idle', 'idle']]) {
    assert.deepEqual(await check(control, ui, status(id)), { sessionId: id, directory: root, sessionStatus: { type } });
  }
  const pending = check(control, ui, status('ses_held'), 401);
  const resume = await Promise.race([held.promise, pending.then(() => assert.fail('Missing upstream read'))]);
  assert.equal((await send('/auth/logout', ui, {})).status, 200);
  resume();
  await pending;
  await check(control, ui, projects, 401);
  await check(control, cli, projects);
  assert.deepEqual(calls, ['/api/session/ses_foreign', '/api/session/ses_hidden', '/api/session/ses_owner',
    '/api/session/active', '/api/form', '/api/permission/request', '/api/session/ses_idle', '/api/session/active', '/api/session/ses_held']);
  {
    calls.length = 0;
    peerPage = Promise.withResolvers();
    const pendingList = check(node, hub, list({ limit: 2 }), 401);
    const answer = await Promise.race([peerPage.promise, pendingList.then(() => assert.fail('Missing paired list read'))]);
    const revoked = await send(`/api/client-auth/clients/${encodeURIComponent(grant.client.id)}`, cli, undefined, 'DELETE');
    assert.equal(revoked.status, 200);
    answer();
    await pendingList;
    await check(node, hub, projects, 401);
    await check(node, hub, { ...projects, contextDirectory: root }, 401);
    await check(control, cli, projects);
    assert.deepEqual(calls, ['/api/session?limit=500']);
    console.log('Node agent: explicit false, disabled owner setting, invalid grants, revocation during pagination');
  }
  console.log('CALL: owner reads, hub isolation, invalid plugin, revoked in-flight cookie, no upstream writes');
} finally {
  child.kill('SIGTERM');
  upstream.closeAllConnections();
  upstream.close();
  await exit;
  for (const dir of [root, profile, dist]) rmSync(dir, { recursive: true, force: true });
}
