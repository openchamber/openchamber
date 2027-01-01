import './profile-guard.mjs';
import assert from 'node:assert/strict';
import { execFileSync, spawn } from 'node:child_process';
import { randomUUID } from 'node:crypto';
import { once } from 'node:events';
import { existsSync, mkdirSync, mkdtempSync, rmSync, symlinkSync, writeFileSync } from 'node:fs';
import { createServer } from 'node:http';
import { createInterface } from 'node:readline';

const root = mkdtempSync('/tmp/opencode/oc-start-');
const profile = mkdtempSync('/tmp/opencode/oc-profile-');
const identityDist = process.argv[3] === '--identity' ? mkdtempSync('/tmp/opencode/oc-dist-') : '';
const token = randomUUID();
const auth = `Basic ${randomUUID()}`;
const headers = { authorization: `Bearer ${token}`, 'content-type': 'application/json' };
const calls = [];
const info = [
  [200, '{"version":"v2.4.0","extra":"private"}', { version: '2.4.0' }],
  [200, '{"version":"vv2"}', { version: 'v2' }],
  [200, '{"version":42}', { version: null }],
  [200, '{', { version: null }],
  [503, '{"error":"Not ready","extra":"private"}', { version: null, error: 'Not ready' }],
  [404, '', { version: null, error: 'Not Found' }],
];
let infos = 0;
const sent = [];
let streams = 0;
const skillCalls = [];
let skillMode = 'ready';
let permissionIndex = false;
let permissionPartial = false;
let permissionFlags = {};
let permissionMetadata = { permissions: { mode: 'ask', extra: 7 }, openchamber: { markedUnread: { at: 20 } } };
let permissionWrites = 0;
let permissionReads = 0;
let rejectPatch = false;
const sessionState = process.argv[3] === '--session-state';
const sessionId = 'ses_permission';
const instructions = `/api/experimental/session/${sessionId}/instructions/entries`;
const pinned = [];
const pings = [];
const upstream = createServer((req, res) => {
  assert.ok(req.headers.authorization === auth, 'Unexpected upstream authorization');
  assert.ok(req.headers.cookie === undefined, 'Cookie forwarded upstream');
  if (sessionState) {
    if (req.url === '/api/session/active' && req.method === 'GET') return res.end('{"data":{}}');
    if (req.url === instructions && req.method === 'GET') return res.end('{"data":[]}');
    const ping = req.url === `/api/session/${sessionId}/generate?directory=${encodeURIComponent(root)}` && req.method === 'POST';
    if (ping || (req.url === `${instructions}/openchamber.pinned` && req.method === 'PUT')) {
      assert.equal(req.headers['x-opencode-directory'], ping ? undefined : encodeURIComponent(root));
      let raw = '';
      req.on('data', chunk => { raw += chunk; });
      req.on('end', () => {
        (ping ? pings : pinned).push(JSON.parse(raw));
        res.end('{"data":{}}');
        if (ping) upstream.emit('ping');
      });
      return;
    }
    if (req.method !== 'GET') {
      assert.equal(req.method, 'PATCH');
      assert.equal(req.url, `/api/session/${sessionId}`);
    }
    if (req.url === '/api/model') return res.end('{"data":[]}');
    if (req.url === '/api/plugin') return res.end('{"data":[{"id":"ready"}]}');
  }
  if (req.url === '/api/info') {
    assert.equal(req.method, 'GET');
    assert.equal(req.headers.accept, 'application/json');
    assert.equal(req.headers['x-opencode-directory'], undefined);
    const [status, body] = info[infos++];
    res.writeHead(status, { 'content-type': 'application/json' });
    return res.end(body);
  }
  const walk = req.url.startsWith('/api/session?limit=500');
  const refresh = req.url === '/api/session/ses_permission' && !req.headers['x-opencode-directory'];
  const todo = req.url.startsWith(`/api/session/${sessionState ? sessionId : 'ses_todo'}/message?`);
  if (walk || refresh || todo || req.url.startsWith('/api/session/ses_todo') || req.url.startsWith('/api/session?limit=200')) {
    assert.equal(req.headers['x-opencode-directory'], undefined);
  }
  else assert.equal(decodeURIComponent(req.headers['x-opencode-directory']), root, req.url);
  if (req.url.startsWith('/api/session?limit=200')) return res.end('{"data":[]}');
  if (permissionIndex && (walk || req.url === '/api/session/ses_permission')) {
    const row = { id: 'ses_permission', location: { directory: root }, metadata: permissionMetadata };
    if (sessionState) row.model = { id: 'fixture', providerID: 'local' };
    if (refresh) permissionReads++;
    if (req.method === 'PATCH') {
      assert.equal(req.url, '/api/session/ses_permission');
      if (rejectPatch) return res.writeHead(500).end();
      let raw = '';
      req.on('data', chunk => { raw += chunk; });
      req.on('end', () => {
        permissionMetadata = JSON.parse(raw).metadata;
        permissionWrites++;
        res.writeHead(204).end();
      });
      return;
    }
    if (!walk) return res.end(JSON.stringify({ data: row }));
    if (req.url.endsWith('&cursor=end')) return res.end('{"data":[]}');
    if (req.url.endsWith('&cursor=next')) {
      if (permissionPartial) return res.writeHead(503).end();
      return res.end(JSON.stringify({ data: [row], cursor: { next: 'end' }, ...permissionFlags }));
    }
    return res.end(JSON.stringify({ data: [{ id: 'ses_hidden', directory: root, metadata: { hidden: true, permissions: { mode: 'auto' } } }],
      cursor: { next: 'next' } }));
  }
  if (req.url === '/api/plugin' || req.url === '/api/skill' || req.url.startsWith('/api/experimental/skill/')) {
    skillCalls.push(req.url);
    if (req.url.startsWith('/api/experimental/')) {
      assert.equal(req.url, '/api/experimental/skill/core%3Aone/file/SKILL.md');
      return res.end('Built-in instructions');
    }
    res.setHeader('content-type', 'application/json');
    if (req.url === '/api/plugin') return res.end(JSON.stringify({ data: skillCalls.length === 1 ? [] : [{}] }));
    if (skillMode === 'failed') return res.writeHead(503).end();
    const data = [
      { name: 'one', id: skillMode === 'late' ? 'core:updated' : 'core:one', path: '/builtin/one', description: 'First' },
      { name: 'local:private', path: 'skill://local/private' },
      { name: 'foreign', path: '/outside/SKILL.md' },
    ];
    const reply = () => res.end(JSON.stringify({ data, location: { directory: root } }));
    if (skillMode === 'late') return setTimeout(reply, 1800);
    return reply();
  }
  if (req.url === '/api/event') {
    streams++;
    res.writeHead(200, { 'content-type': 'text/event-stream' });
    res.write(': connected\n\n');
    return;
  }
  if (req.url === '/api/session' || req.url === '/api/session/active' || req.url.startsWith('/api/session/ses_queue')) {
    res.setHeader('content-type', 'application/json');
    if (req.url === '/api/session/active') return res.end('{"data":{}}');
    if (req.url === '/api/session/ses_queue') return res.end(JSON.stringify({ data: { id: 'ses_queue', location: { directory: root } } }));
    if (req.url.startsWith('/api/session/ses_queue/message/msg_')) {
      res.statusCode = 404;
      return res.end('{"_tag":"MessageNotFoundError"}');
    }
    if (req.method === 'POST') {
      let raw = '';
      req.on('data', chunk => { raw += chunk; });
      req.on('end', () => {
        sent.push({ path: req.url, body: JSON.parse(raw) });
        res.writeHead(204);
        res.end();
        upstream.emit('delivered');
      });
      return;
    }
    return res.end('{"data":[],"cursor":{}}');
  }
  calls.push(`${req.method} ${req.url}`);
  const id = req.url.split('/').at(-1);
  if (id === 'ses_empty') { res.writeHead(204); return res.end(); }
  if (id === 'ses_accepted' && req.method === 'PATCH') { res.writeHead(202); return res.end(); }
  if (req.url === '/api/config') return res.end(JSON.stringify([{ type: 'document', info: { experimental: { todo: true } } }]));
  if (todo) {
    const tool = { type: 'tool', name: 'todowrite', state: { status: 'completed', input: { todos: [{ content: 'first' }] } } };
    return res.end(JSON.stringify({ data: [{ time: { created: 1 }, content: [tool] }], cursor: {} }));
  }
  if (id === 'ses_todo') return res.end(JSON.stringify({ data: { id, location: { directory: root } } }));
  const metadata = { openchamber: { project_context_pins: { copies: [{ kind: 'note', id: 'copy', body: 'Private copy', title: '' }] } } };
  if (id === 'ses_project') metadata.openchamber.project_context_pins = { notes: ['note'], plans: ['plan'] };
  if (id === 'ses_goal') metadata.openchamber.goal = { id: 'target', status: 'active', objectiveFile: true };
  res.writeHead(id === 'ses_failed' ? 503 : 200, { 'content-type': 'application/json' });
  res.end(JSON.stringify({ data: { id, directory: id === 'ses_foreign' ? '/other' : root, metadata } }));
});
upstream.listen(0, '127.0.0.1');
await once(upstream, 'listening');
const home = `${profile}/home`;
mkdirSync(`${home}/.config/opencode`, { recursive: true });
const env = { HOME: home, PATH: '/nonexistent', OPENCHAMBER_LOCAL_DIRECTORY: root,
  OPENCHAMBER_LOCAL_TOKEN: token, OPENCHAMBER_LOCAL_PROFILE: profile, OPENCHAMBER_VERSION: '1.2.3',
  OPENCHAMBER_LOCAL_OPENCODE_HOME: home, OPENCHAMBER_LOCAL_DISPOSABLE_OPENCODE: '1',
  OPENCHAMBER_LOCAL_OPENCODE_PORT: String(upstream.address().port), OPENCHAMBER_LOCAL_OPENCODE_AUTHORIZATION: auth };
async function run(extra, check, port) {
  const child = spawn(process.argv[2], port ? ['--port', port] : [], { env: { ...env, ...extra } });
  const exit = once(child, 'exit');
  try {
    const { value } = await createInterface({ input: child.stderr })[Symbol.asyncIterator]().next();
    const base = /^Listening on (http:\/\/127\.0\.0\.1:\d+)$/.exec(value)?.[1];
    assert.ok(base, value);
    await check(async (path, status = 200, method = 'GET', body) => {
      const response = await fetch(`${base}/api/${path}`, { headers, method, body: JSON.stringify(body) });
      assert.equal(response.status, status, `${method} ${path}: ${response.status}`);
      if (path.startsWith('client-auth/') || path.startsWith('fs/search?') || path.startsWith('fs/find-in-files?') || path.startsWith('config/skills')) {
        assert.equal(response.headers.get('cache-control'), 'no-store');
      }
      if (status !== 204) return response.json();
    }, base);
  } finally {
    child.kill('SIGTERM');
    const [code] = await exit;
    if (sessionState) assert.equal(code, 0);
  }
}
async function checkDesktopPairing(read, base, serverId, status) {
  const { importDesktopHostPairing } = await import('../ui/src/lib/desktopHosts.ts');
  const { probeSavedHost } = await import('../ui/src/lib/savedHostProbe.ts');
  const { readOpenCodeWatchCommand } = await import('../ui/src/lib/openCodeProxyNotice.ts');
  const { readPairingResponse } = await import('../ui/src/lib/pairingResponse.ts');
  assert.equal(readOpenCodeWatchCommand(status), null);
  const { pairing } = await read('client-auth/pairing/sessions', 201, 'POST', { allowedClientKinds: ['desktop'] });
  const link = `openchamber://connect?v=2&p=${Buffer.from(JSON.stringify({
    v: 2, pairingId: pairing.id, secret: pairing.secret, candidates: [{ type: 'lan', url: base }],
  })).toString('base64url')}`;
  const hosts = [
    { id: 'other', label: 'Other', url: base, serverId: randomUUID(), clientToken: 'unchanged' },
    { id: 'desk', label: 'Fixture', url: base, serverId, clientToken: 'expired' },
  ];
  assert.equal((await probeSavedHost(hosts[0], base)).status, 'auth');
  await assert.rejects(importDesktopHostPairing(link, hosts, hosts[0].serverId), /connection-failed/);
  const result = await importDesktopHostPairing(link, hosts, serverId);
  assert.equal(result.hosts.length, 2);
  assert.ok(result.hosts.find(host => host.id === 'other')?.clientToken === 'unchanged');
  const renewed = result.hosts.find(host => host.id === 'desk');
  assert.equal(renewed?.serverId, serverId);
  assert.ok(renewed.clientToken && renewed.clientToken !== 'expired');
  const replay = await fetch(`${base}/api/client-auth/pairing/redeem`, {
    method: 'POST', headers: { 'content-type': 'application/json' },
    body: JSON.stringify({ pairingId: pairing.id, secret: pairing.secret, clientKind: 'desktop' }),
  });
  assert.equal((await readPairingResponse(replay, serverId)).kind, 'rejected');
  console.log('Desktop: renewed only the matching issuer at a shared address, replay rejected, no watch warning');
  return { base, clientToken: renewed.clientToken };
}
async function checkIdentity() {
  const password = randomUUID();
  for (const serverId of ['   ', randomUUID()]) {
    const config = { OPENCHAMBER_LOCAL_SERVER_ID: serverId, OPENCHAMBER_LOCAL_DIST: identityDist,
      OPENCHAMBER_LOCAL_UI_PASSWORD: password };
    let saved;
    await run(config, async (read, base) => {
      const login = await fetch(`${base}/auth/session`, { method: 'POST', body: JSON.stringify({ password }),
        headers: { origin: base, 'sec-fetch-site': 'same-origin', 'content-type': 'application/json' } });
      assert.equal(login.status, 200);
      assert.ok(login.headers.has('set-cookie'));
      assert.deepEqual(await login.json(), { authenticated: true });
      const created = await read('client-auth/clients', 201, 'POST', { clientKind: 'mobile' });
      assert.ok(created.token && created.client.id);
      const { pairing } = await read('client-auth/pairing/sessions', 201, 'POST', { allowedClientKinds: ['mobile'] });
      const redeem = { pairingId: pairing.id, secret: pairing.secret, clientKind: 'mobile' };
      const grant = await read('client-auth/pairing/redeem', 200, 'POST', redeem);
      assert.ok(grant.clientToken && grant.client.id);
      for (const answer of [created, grant]) assert.equal(answer.serverId, serverId.trim() || undefined);
      const replay = await read('client-auth/pairing/redeem', 400, 'POST', redeem);
      assert.equal(replay.serverId, undefined);
      assert.equal(replay.clientToken, undefined);
      if (serverId.trim()) {
        const health = await fetch(`${base}/health`);
        assert.equal(health.status, 200);
        const status = await health.json();
        assert.equal(status.serverId, serverId);
        assert.equal(status.openCodeWatchShortage, null);
        if (process.argv.includes('--client')) saved = await checkDesktopPairing(read, base, serverId, status);
      }
    });
    if (saved) {
      const { serverIdAt } = await import('../ui/src/lib/desktopHosts.ts');
      await run(config, async (_, base) => {
        assert.equal(base, saved.base);
        assert.equal(await serverIdAt(base), serverId);
        const session = await fetch(`${base}/auth/session`, {
          headers: { authorization: `Bearer ${saved.clientToken}` },
        });
        assert.equal(session.status, 200);
        assert.deepEqual(await session.json(), { authenticated: true, scope: 'client' });
        console.log('Desktop: mismatched issuer refused before redemption, client session restored after restart');
      }, new URL(saved.base).port);
    }
  }
  console.log('Machine identity: client, pairing, replay, blank ID and cookie-only login');
}
async function checkStartup() {
  const started = Date.now();
  let initialRevision;
  await run({ OPENCHAMBER_LOCAL_SERVER_ID: randomUUID() }, async (read, base) => {
    const invites = 'client-auth/pairing/sessions';
    assert.equal((await fetch(`${base}/api/${invites}`)).status, 401);
    assert.deepEqual(await read(invites), { pending: [] });
    const issue = () => read(invites, 201, 'POST', { allowedClientKinds: ['hub'], label: 'Local' });
    const { pairing } = await issue();
    const list = await fetch(`${base}/api/${invites}`, { headers });
    assert.equal(list.headers.get('cache-control'), 'no-store');
    const pending = await list.json();
    assert.ok(!JSON.stringify(pending).includes(pairing.secret));
    const { id, createdAt, expiresAt, fingerprint } = pairing;
    assert.deepEqual(pending, { pending: [{ id, createdAt, expiresAt, fingerprint, label: 'Local',
      usedAt: null, cancelledAt: null, clientId: null, allowedClientKinds: ['hub'], createdByClientId: null,
      usesRelay: false, localOnly: true }] });
    await read(`${invites}/${id}`, 200, 'DELETE');
    assert.deepEqual(await read(invites), { pending: [] });
    const second = (await issue()).pairing;
    const grant = await read('client-auth/pairing/redeem', 200, 'POST', {
      pairingId: second.id, secret: second.secret, clientKind: 'hub', hubServerId: randomUUID(),
    });
    assert.equal((await fetch(`${base}/api/${invites}`, { headers: { authorization: `Bearer ${grant.clientToken}` } })).status, 403);
    assert.deepEqual(await read(invites), { pending: [] });
    for (const path of ['version', 'opencode/version', 'environment', 'openchamber/enterprise-policy', 'fs/search', 'fs/find-in-files', 'fs/find-by-name', 'session-knowledge/summary']) {
      assert.equal((await fetch(`${base}/api/${path}`)).status, 401);
    }
    const version = await read('version');
    assert.deepEqual(await read('version'), version);
    assert.match(version.runtime, /^(desktop|web)$/);
    assert.equal(version.openchamberVersion, '1.2.3');
    assert.ok(Number.isFinite(Date.parse(version.startedAt)));
    assert.equal(infos, 0);
    for (const [status, , expected] of info) assert.deepEqual(await read('opencode/version', status), expected);
    assert.equal(infos, info.length);
    assert.deepEqual(await read('environment'), { names: [], secrets: [] });
    writeFileSync(`${profile}/environment.json`, JSON.stringify({ version: 1, user: {
      variables: { Z: 'private', A: 'private' }, secrets: { SECRET: 'private' },
    }, projects: {} }));
    assert.deepEqual(await read('environment'), { names: ['A', 'Z'], secrets: ['SECRET'] });
    writeFileSync(`${profile}/environment.json`, '{');
    await read('environment', 500);
    const directory = encodeURIComponent(root);
    const summary = `session-knowledge/summary?directory=${directory}`;
    assert.deepEqual((await read(summary)).notes, []);
    assert.deepEqual((await read(`${summary}&sessionId=ses_ok`)).notes, [{ id: 'copy', body: 'Private copy' }]);
    await read(`${summary}&sessionId=ses_foreign`, 500);
    await read(`${summary}&sessionId=ses_failed`, 500);
    const mark = { patch: { openchamber: { markedUnread: { at: 123 } } } };
    await read('openchamber/sessions/ses_ok/metadata', 502, 'POST', mark);
    assert.deepEqual(calls, ['GET /api/session/ses_ok', 'GET /api/session/ses_foreign', 'GET /api/session/ses_failed',
      'GET /api/session/ses_ok', 'PATCH /api/session/ses_ok']);
    await read('session-todos/ses_todo?directory=%2F', 403);
    await read(`session-todos/ses_todo?directory=${directory}&directory=${directory}`, 400);
    const tasks = await read(`session-todos/ses_todo?directory=${directory}`);
    assert.equal(tasks.state, 'ready');
    assert.deepEqual(tasks.todos.map(t => t.content), ['first']);
    assert.deepEqual(calls.slice(5), ['GET /api/session/ses_todo', 'GET /api/config',
      'GET /api/session/ses_todo/message?limit=50&order=desc&type=assistant']);
    await read('openchamber/sessions/ses_accepted/metadata', 502, 'POST', mark);
    await read('openchamber/sessions/ses_empty/metadata', 502, 'POST', mark);
    assert.deepEqual(calls.slice(8), ['GET /api/session/ses_accepted', 'PATCH /api/session/ses_accepted', 'GET /api/session/ses_empty']);
    const project = `${profile}/projects/path_${Buffer.from(root).toString('base64url')}`;
    mkdirSync(project, { recursive: true });
    writeFileSync(`${project}/context.json`, JSON.stringify({
      notes: [{ id: 'note', body: 'Pinned' }, { id: 'extra', body: 'Unpinned' }],
      plans: [{ id: 'plan', title: 'Release', file: 'plan.md' }],
    }));
    const entries = [{ id: 'a', title: 'Alpha', body: 'First' }, { id: 'b', title: 'Beta', body: 'Second' }];
    writeFileSync(`${profile}/memory.json`, JSON.stringify({ entries: entries.slice(0, 1) }));
    writeFileSync(`${project}/memory.json`, JSON.stringify({ entries }));
    assert.deepEqual((await read(summary)).memory, { global: 0, project: 0 });
    writeFileSync(`${profile}/settings.json`, JSON.stringify({ agentMemoryToolEnabled: true }));
    assert.deepEqual(await read(`${summary}&sessionId=ses_project`), {
      notes: [{ id: 'note', body: 'Pinned', origin: null }], plans: [{ id: 'plan', title: 'Release' }],
      memory: { global: 1, project: 2 },
    });
    const queue = 'message-queue/sessions/ses_queue';
    const empty = await read('message-queue');
    assert.deepEqual(empty.sessions, []);
    initialRevision = empty.revision;
    const item = { content: 'Queued message', sendConfig: { providerID: 'local', modelID: 'fixture' } };
    const enqueue = () => read(`${queue}/items`, 200, 'POST', { directory: root, item, clientKey: 'key-123456' });
    const { itemId } = await enqueue();
    assert.ok(itemId);
    assert.equal((await enqueue()).itemId, itemId);
    assert.equal((await read('message-queue')).sessions.length, 1);
    assert.equal((await read(`${queue}/items/${itemId}/take`, 200, 'POST', {})).item.content, item.content);
    assert.deepEqual((await read('message-queue')).sessions, []);
    mkdirSync(`${root}/.git`);
    writeFileSync(`${root}/.gitignore`, 'ignored.txt\n');
    writeFileSync(`${root}/ignored.txt`, 'needle\n');
    writeFileSync(`${root}/visible.txt`, 'needle\n');
    symlinkSync(`${profile}/environment.json`, `${root}/outside.txt`);
    const listing = await read(`fs/list?path=${directory}&respectGitignore=true`);
    assert.ok(!listing.entries.some(x => x.name === 'ignored.txt'));
    assert.deepEqual((await read('fs/search?query=visible')).files.map(f => f.relativePath), ['visible.txt']);
    assert.deepEqual((await read('fs/find-in-files?query=needle')).matches.map(f => f.relativePath), ['visible.txt']);
    assert.equal((await read('fs/find-in-files?query=needle&respectGitignore=false')).matches.length, 2);
    mkdirSync(`${root}/src`);
    writeFileSync(`${root}/src/visible-inner.txt`, 'needle\n');
    symlinkSync(profile, `${root}/escape`);
    for (const [route, query, key] of [['search', 'visible', 'files'], ['find-in-files', 'needle', 'matches']]) {
      const path = `fs/${route}?query=${query}&directory=${directory}`;
      assert.deepEqual((await read(`${path}/src`))[key].map(f => f.relativePath), ['visible-inner.txt']);
      const byName = route === 'search';
      assert.deepEqual(await read(`${path}/missing`, byName ? 404 : 400),
        { error: 'Directory not found', ...(byName && { reason: 'not-found' }) });
      assert.deepEqual(await read(`${path}/visible.txt`, 400),
        { error: 'Specified path is not a directory', ...(byName && { reason: 'not-directory' }) });
      await read(`${path}/escape`, 403);
      await read(`${path}/../`, 403);
    }
    await read('fs/search?query=test&directory=%2F', 403);
    await read('fs/find-in-files?query=%5B&regex=true', 400);
    await read('fs/find-in-files?query=%20', 400);
    assert.equal((await read('fs/find-in-files?query=needle&respectGitignore=false&limit=-5')).stopped, 'limit');
    assert.deepEqual(await read('fs/find-by-name?name=visible-inner.txt'), { paths: [`${root}/src/visible-inner.txt`] });
    assert.deepEqual(await read('fs/find-by-name?name=src%2Fvisible-inner.txt'), { paths: [`${root}/src/visible-inner.txt`] });
    assert.deepEqual(await read('fs/find-by-name?name=ignored.txt'), { paths: [] });
    for (const name of ['', '*.txt', '..%2Fvisible.txt', '%2Fetc%2Fpasswd']) await read(`fs/find-by-name?name=${name}`, 400);
    await read('fs/find-by-name?name=visible.txt&directory=%2F', 403);
    console.log('Startup: version, redacted environment, summary scope, todos, unexpected 2xx, ignore-aware search');
    const changed = await read('config/model-visibility', 200, 'PUT', { providerID: 'p', modelIDs: ['x'], action: 'hide' });
    assert.deepEqual(await read('config/model-visibility'), changed);
    const commands = await read('config/command-configs?name=example&name=example');
    assert.equal(commands.commands.length, 2);
    await read('config/disabled-agents');
    assert.deepEqual(await read('config/snippets'), []);
    await read('config/snippets?directory=%2F', 403);
    await read('config/snippets/example', 200, 'POST', { content: 'Example' });
    assert.deepEqual(await read('config/snippets/expand', 200, 'POST', { text: '#example' }), { text: 'Example' });
    await read('config/snippets/example', 200, 'DELETE');
    await read('config/commands/example', 200, 'POST', { template: 'Example' });
    await read('config/commands/example', 400, 'DELETE', { scope: 'project' });
    assert.match(JSON.stringify(await read('config/commands/example/config')), /Example/);
    await read('config/commands/example', 200, 'DELETE');
    console.log('Composer: visibility, disabled agents, snippet expansion, command creation and deletion');
  });
  await run({ OPENCHAMBER_ENTERPRISE_MODE: '1', OPENCHAMBER_LOCAL_SERVER_ID: randomUUID() }, async read => {
    assert.equal((await read('openchamber/enterprise-policy')).devicesBlocked, true);
    await read('client-auth/pairing/sessions', 403, 'POST', { allowedClientKinds: ['hub'] });
    await read('config/agents/example', 403, 'PATCH', { disabled: true });
  });
  await run({ OPENCHAMBER_LOCAL_DISPOSABLE_OPENCODE: '0' }, async read => {
    await read('message-queue/sessions/ses_queue/items', 200, 'POST', { directory: root, item: {
      content: 'After restart', sendConfig: { providerID: 'local', modelID: 'fixture', keepSessionModel: true },
    } });
  });
  const before = streams;
  await run({}, async (read, base) => {
    await once(upstream, 'delivered', { signal: AbortSignal.timeout(8000) });
    assert.equal(streams, before + 1);
    assert.equal(sent.length, 1);
    assert.equal(sent[0].path, '/api/session/ses_queue/prompt');
    assert.equal(sent[0].body.text, 'After restart');
    assert.match(sent[0].body.id, /^msg_/);
    console.log('Queue: checkpoint restored and dispatched once without a browser');
    const invalid = await fetch(`${base}/api/config/model-visibility`, { headers, method: 'PUT', body: '{}' });
    assert.equal(invalid.status, 400);
    assert.equal(await invalid.text(), 'Bad Request');
    console.log('Visibility: invalid PUT returned 400 with exact Bad Request body');
    assert.ok(initialRevision >= started && initialRevision <= Date.now());
    await read(`session-todos/ses_todo?directory=${encodeURIComponent(root)}&x=1&x=2`);
    const folder = `${root}/.opencode/skills/sample`;
    mkdirSync(`${folder}/docs`, { recursive: true });
    writeFileSync(`${folder}/SKILL.md`, '---\nname: sample\ndescription: Example\n---\nRead me\n');
    writeFileSync(`${folder}/docs/notes.txt`, 'текст');
    const skills = 'config/skills';
    assert.equal((await fetch(`${base}/api/${skills}`)).status, 401);
    await read(`${skills}?directory=%2Foutside`, 403);
    assert.deepEqual(skillCalls, []);
    const list = await read(skills);
    assert.deepEqual(skillCalls, ['/api/plugin', '/api/plugin', '/api/skill']);
    assert.deepEqual(list.skills.map(row => row.name), ['one', 'local:private', 'sample']);
    assert.deepEqual(list.modelSkillIds, ['core:one']);
    assert.equal(list.openCodeSkillsUnavailable, undefined);
    assert.equal((await read(`${skills}/one`)).sources.md.instructions, 'Built-in instructions');
    assert.equal((await read(`${skills}/sample`)).scope, 'project');
    assert.deepEqual(await read(`${skills}/sample/files/docs/notes.txt`), { path: 'docs/notes.txt', content: 'текст' });
    const encoded = `${skills}/sample/files/${encodeURIComponent('docs/info.txt')}?directory=${encodeURIComponent(root)}`;
    for (const content of ['Привіт 1', 'Привіт 2']) {
      writeFileSync(`${folder}/docs/info.txt`, content);
      assert.deepEqual(await read(encoded), { path: 'docs/info.txt', content });
    }
    assert.equal((await fetch(`${base}/api/config/skills/ab%2Fcd`, { headers })).status, 400);
    assert.equal((await fetch(`${base}/api/config/skills/ab%2Fcd/files/info`, { headers })).status, 400);
    symlinkSync(`${profile}/settings.json`, `${folder}/docs/external`);
    await read(`${skills}/sample/files/docs%2Fexternal`, 403);
    const beforeInvalid = skillCalls.length;
    for (const bad of ['docs%2F..%2Foutside', '..%2Fsecret', 'docs%2f%2e%2e%2foutside']) {
      const url = `${base}/api/${skills}/sample/files/${bad}?directory=${encodeURIComponent(root)}`;
      for (const init of [{ headers }, {}]) {
        const invalidFile = await fetch(url, init);
        assert.equal(invalidFile.status, 400);
        assert.equal(invalidFile.headers.get('cache-control'), 'no-store');
        assert.deepEqual(await invalidFile.json(), { error: 'Invalid file path' });
      }
    }
    for (const path of ['session/docs%2F..%2Foutside', `${skills}/sample/files/docs%ZZ`, `${skills}/bad%2Fname/files/docs%2F..%2Fx`]) {
      const response = await fetch(`${base}/api/${path}`, { headers });
      assert.equal(response.status, 400);
      assert.equal(await response.text(), 'Bad Request\n');
    }
    assert.equal(skillCalls.length, beforeInvalid);
    await read(`${skills}/sample/files/absent`, 404);
    assert.deepEqual((await read(`${skills}?machineOnly=1`)).skills.map(row => row.name), ['one']);
    skillMode = 'failed';
    const failedSkills = await read(skills);
    assert.equal(failedSkills.openCodeSkillsUnavailable, true);
    assert.deepEqual(failedSkills.modelSkillIds, ['core:one']);
    skillMode = 'late';
    const start = Date.now();
    assert.deepEqual(await read(skills), { skills: [list.skills[2], list.skills[0], list.skills[1]], modelSkillIds: ['core:one'] });
    assert.ok(Date.now() - start < 1700);
    skillMode = 'failed';
    const deadline = Date.now() + 4000;
    let updated;
    do {
      await new Promise(resolve => setTimeout(resolve, 100));
      updated = await read(skills);
    } while (!updated.openCodeSkillsUnavailable && Date.now() < deadline);
    assert.equal(updated.openCodeSkillsUnavailable, true);
    assert.deepEqual(updated.modelSkillIds, ['core:updated']);
    skillMode = 'ready';
    const restored = await read(skills);
    assert.equal(restored.openCodeSkillsUnavailable, undefined);
    assert.deepEqual(restored.modelSkillIds, ['core:one']);
    console.log('Skills: cold plugin activation, built-in body, project files, denied paths, machine scope and warm fallback');
    permissionIndex = true;
    const permissions = 'permission-auto-accept';
    const update = `${permissions}/sessions/ses_permission`;
    const initial = await read(permissions);
    assert.deepEqual(initial.modes, { ses_permission: 'ask' });
    await read(update, 400, 'PUT', { mode: 'invalid' });
    await read(update, 403, 'PUT', { mode: 'auto', directory: '/other' });
    assert.equal(permissionWrites, 0);
    const saved = await read(update, 200, 'PUT', { mode: 'safety', directory: root });
    assert.ok(saved.revision > initial.revision);
    assert.deepEqual(saved.modes, { ses_permission: 'safety' });
    assert.deepEqual(permissionMetadata, { permissions: { mode: 'safety', extra: 7 }, openchamber: { markedUnread: { at: 20 } } });
    const refreshed = permissionReads;
    await read(update, 200, 'PUT', { mode: 'safety' });
    assert.equal(permissionWrites, 1);
    assert.equal(permissionReads, refreshed + 1);
    rejectPatch = true;
    await read(update, 500, 'PUT', { mode: 'auto' });
    rejectPatch = false;
    assert.deepEqual((await read(permissions)).modes, { ses_permission: 'safety' });
    assert.equal(permissionReads, refreshed + 1);
  });
  for (permissionFlags of [{ partial: true }, { complete: false }, { cursor: { next: null }, next: 'next' }, { cursor: { next: 'next' } }]) {
    await run({}, read => read('permission-auto-accept', 503));
  }
  permissionFlags = {};
  permissionPartial = true;
  await run({}, async read => {
    await read('permission-auto-accept', 503);
    const partial = await read('permission-auto-accept/sessions/ses_permission', 200, 'PUT', { enabled: false });
    assert.deepEqual(partial, { sessions: { ses_permission: false }, modes: { ses_permission: 'ask' } });
    assert.equal(permissionWrites, 2);
  });
  permissionIndex = false;
  console.log('Permissions: settled pages, refresh on no-op, failed PATCH, incomplete and cyclic walks');
  if (process.argv[3] === '--through-permissions') return;
  await run({}, async (read, base) => {
    const search = 'openchamber/message-search';
    assert.equal((await fetch(`${base}/api/${search}/status`)).status, 401);
    assert.equal((await fetch(`${base}/api/${search}/index`, { method: 'DELETE' })).status, 401);
    assert.equal((await read(`${search}/status`)).state, 'on');
    await read(`${search}/status?directory=%2Foutside`, 403);
    await read(`${search}/index?directory=%2Foutside`, 403, 'DELETE');
    assert.deepEqual(await read(`${search}?q=a`), { status: 'query-too-short', hits: [], next: null });
    assert.deepEqual(await read(`${search}/sessions?q=a`), { status: 'query-too-short', hits: [] });
    assert.deepEqual(await read(`${search}/sessions?q=test&before=bad`, 400), { error: 'Invalid message search cursor' });
    assert.equal((await read(`${search}/index`, 200, 'DELETE')).state, 'on');
    writeFileSync(`${profile}/settings.json`, JSON.stringify({ messageSearchEnabled: false }));
    assert.equal((await read(`${search}/status`)).state, 'off');
    assert.deepEqual(await read(`${search}?q=abc`, 503), { error: 'Message search is off on this server' });
  });
  const other = `${root}/other`;
  mkdirSync(other);
  for (const extra of [{ OPENCHAMBER_LOCAL_DIRECTORY: other }, { OPENCHAMBER_LOCAL_DISPOSABLE_OPENCODE: '0' }]) {
    await run(extra, async read => {
      await read('openchamber/message-search/status', 403);
      await read('openchamber/message-search/index', 403, 'DELETE');
    });
  }
  await run({}, async (read, base) => {
    assert.equal((await read('openchamber/message-search/status')).state, 'off');
    console.log('Search: scoped status, queries, disabled mode, deletion and cross-runtime refusals');
    const themes = 'config/themes';
    const roles = keys => Object.fromEntries(keys.split(' ').map(key => [key, '#ff0099']));
    const theme = {
      metadata: { id: '../../escape', name: 'Forest', variant: 'dark', author: 'Me' },
      colors: {
        primary: roles('base'), surface: roles('background foreground muted mutedForeground elevated'),
        interactive: roles('border'), status: roles('error warning success info'),
        syntax: { base: roles('keyword string number function variable type comment operator') },
      },
    };
    assert.deepEqual(await read(themes), { themes: [] });
    assert.deepEqual(await read(themes, 400, 'POST', {}), { error: 'invalid' });
    const saved = await read(themes, 201, 'POST', { theme });
    assert.ok(!saved.theme.metadata.id.includes('/'));
    for (const suffix of ['%20', '%20%20%20']) {
      const path = `${themes}/${suffix}`;
      const invalid = await fetch(`${base}/api/${path}`, { method: 'DELETE', headers });
      assert.equal(invalid.status, 400);
      assert.equal(invalid.headers.get('cache-control'), 'no-store');
      assert.deepEqual(await invalid.json(), { error: 'delete' });
      assert.equal((await fetch(`${base}/api/${path}`, { method: 'DELETE' })).status, 404);
      const cross = await fetch(`${base}/api/${path}`, { method: 'DELETE', headers: { ...headers, origin: 'https://other.invalid' } });
      assert.equal(cross.status, 403);
    }
    for (const path of [themes, `${themes}/`, `${themes}/${saved.theme.metadata.id}%20`]) await read(path, 404, 'DELETE');
    assert.deepEqual(await read(`${themes}/%20${saved.theme.metadata.id}`, 200, 'DELETE'), { success: true });
    assert.deepEqual(await read(themes), { themes: [saved.theme] });
    assert.deepEqual(await read(`${themes}/${saved.theme.metadata.id}`, 200, 'DELETE'), { success: true });
    assert.deepEqual(await read(themes), { themes: [] });
    const objective = 'goals/objective/ses_goal';
    assert.deepEqual(await read(objective, 404), { error: 'objective not found' });
    assert.deepEqual(await read(objective, 200, 'PUT', { content: '  перша  ' }), { ok: true });
    assert.deepEqual(await read(objective, 409, 'PUT', { goalId: 'old', content: 'stale' }), { error: 'goal changed' });
    assert.deepEqual(await read(objective), { content: 'перша' });
    assert.deepEqual(await read(objective, 200, 'PUT', { goalId: 'target', content: 'нова' }), { ok: true, goalId: 'target' });
    assert.deepEqual(await read(objective), { content: 'нова' });
    await read('goals/objective/ses_foreign', 404, 'PUT', { content: 'invalid' });
    await read(`${objective}?directory=%2Foutside`, 403, 'DELETE');
    assert.deepEqual(await read(objective, 200, 'DELETE'), { ok: true });
    await read(objective, 404);
    console.log('Themes and objectives: import, read, stale update, cross-directory refusal and deletion');
  });
}
async function checkSessionState() {
  permissionIndex = true;
  permissionMetadata.openchamber.goal = { id: 'target', status: 'active', objectiveFile: true };
  const scope = { directory: root, sessionId };
  const projectId = `path_${Buffer.from(root).toString('base64url')}`;
  const store = `${profile}/projects/${projectId}`;
  mkdirSync(store, { recursive: true });
  writeFileSync(`${profile}/settings.json`, JSON.stringify({ agentMemoryToolEnabled: true }));
  writeFileSync(`${store}/memory.json`, JSON.stringify({ version: 1, entries: [
    { id: 'fact', title: 'Fact', body: 'old', type: 'fact', createdAt: 1, updatedAt: 1 },
  ] }));
  const context = `project-context/${projectId}`;
  const memory = `scope=project&projectId=${projectId}`;
  const objective = `goals/objective/${sessionId}`;
  const todos = `session-todos/${sessionId}?directory=${encodeURIComponent(root)}`;
  const permissions = 'permission-auto-accept';
  const folder = { id: 'local', name: 'Local', parentId: null, createdAt: 1 };
  const draft = { directory: root, projectId, targetFolderId: folder.id, text: 'Unsent' };
  let project, note;
  await run({}, async read => {
    ({ project } = await read('projects/session-directory', 200, 'POST', scope));
    assert.equal(project.id, projectId);
    await read('session-folders', 200, 'PATCH', { changes: [
      { type: 'create', scopeKey: root, folder },
      { type: 'assign', scopeKey: root, folderId: folder.id, sessionIds: [sessionId] },
    ] });
    await read('session-drafts/d1', 200, 'PUT', draft);
    await read(objective, 200, 'PUT', { goalId: 'target', content: 'Keep state' });
    ({ note } = await read(`${context}/notes`, 201, 'POST', { body: 'Pinned fixture' }));
    await read(`${context}/todos`, 201, 'POST', { id: 'check', text: 'Check state' });
    await read('session-knowledge/pin', 200, 'POST', { ...scope, kind: 'note', id: note.id, pinned: true });
    await read(`agent-memory/fact?${memory}`, 200, 'PATCH', { body: 'Updated fact' });
    await read(`${permissions}/sessions/${sessionId}`, 200, 'PUT', { mode: 'safety', directory: root });
    assert.deepEqual((await read(todos)).todos.map(t => t.content), ['first']);
    await read('session-warming/mode', 200, 'PUT', { mode: 'session' });
  });
  await run({}, async read => {
    const [restored] = (await read('session-folders')).foldersMap[root];
    assert.equal(restored.id, folder.id);
    assert.deepEqual(restored.sessionIds, [sessionId]);
    const [saved] = (await read('session-drafts')).drafts;
    for (const [key, value] of Object.entries(draft)) assert.equal(saved[key], value, key);
    assert.deepEqual(await read(objective), { content: 'Keep state' });
    const data = await read(context);
    assert.equal(data.notes.find(n => n.id === note.id).body, note.body);
    assert.equal(data.todos.find(t => t.id === 'check').text, 'Check state');
    assert.deepEqual((await read(todos)).todos.map(t => t.content), ['first']);
    assert.equal((await read(`agent-memory?${memory}`)).entries[0].body, 'Updated fact');
    assert.deepEqual((await read(permissions)).modes, { [sessionId]: 'safety' });
    assert.equal(permissionMetadata.openchamber.goal.id, 'target');
    assert.equal(permissionMetadata.openchamber.markedUnread.at, 20);
    const summary = await read(`session-knowledge/summary?${new URLSearchParams(scope)}`);
    assert.equal(summary.notes.find(n => n.id === note.id).body, note.body);
    assert.equal(summary.memory.project, 1);
    await read('session-knowledge/sync', 403, 'POST', { ...scope, directory: '/other' });
    assert.equal(pinned.length, 0);
    assert.equal((await read('session-knowledge/sync', 200, 'POST', scope)).synced, true);
    assert.equal(pinned.length, 1);
    assert.match(pinned[0].value, /Pinned fixture/);
    assert.deepEqual((await read('projects/session-directory', 200, 'POST', scope)).project, project);
    assert.equal((await read('session-warming')).enabled, true);
    await read(`session-warming/sessions/${sessionId}`, 200, 'PUT', { warm: true, directory: root });
    if (!pings.length) await once(upstream, 'ping', { signal: AbortSignal.timeout(8000) });
    assert.match(pings[0].prompt, /keep-alive/);
  });
  assert.equal(pings.length, 1);
  console.log('Session state: project, folder, draft, objective, note, project and session todos, memory, permission mode, pinned instruction and one targeted warming ping after restart');
}
async function checkExtensions() {
  const { parseInstallAnswerJson, parseGuestCatalogJson } = await import('../ui/src/lib/guests/parse.ts');
  const { getGuestSourceUrl } = await import('../ui/src/lib/guests/source-url.ts');
  const config = { OPENCHAMBER_LOCAL_OPENCODE_PORT: undefined, OPENCHAMBER_LOCAL_OPENCODE_AUTHORIZATION: undefined,
    OPENCHAMBER_LOCAL_DISPOSABLE_OPENCODE: undefined, XDG_STATE_HOME: process.env.XDG_STATE_HOME,
    OPENCHAMBER_LOCAL_SERVER_ID: randomUUID() };
  const id = 'quiet-panel';
  const url = `https://example.test/${id}.git`;
  const path = `guests/${id}`;
  const request = { method: 'GET', path: '/version' };
  const denied = async read => assert.equal((await read(`${path}/service/request`, 400, 'POST', request)).error, 'NO_SERVICE');
  const service = async (read, version) => {
    const result = await read(`${path}/service/request`, 200, 'POST', request);
    assert.equal(result.status, 200);
    const value = JSON.parse(result.body);
    assert.equal(value.version, version);
    assert.equal(value.path, request.path);
    assert.ok(Number.isSafeInteger(value.pid) && value.pid > 0);
    return value.pid;
  };
  const grant = async (read, granted) => (await read(`${path}/capabilities`, 200, 'PUT', { granted })).guest;
  const panel = async (read, base, version) => {
    const { grant } = await read(`${path}/frame-grant?inline=1`, 200, 'POST');
    const src = `${base}/api/guest-files/${grant}/index.html`;
    const response = await fetch(src);
    assert.equal(response.status, 200);
    assert.ok((await response.text()).includes(`Quiet panel ${version}`));
    return src;
  };
  const stored = async read => assert.equal((await read(`${path}/storage`, 200, 'POST', { op: 'get', key: 'note' })).value, 'kept');
  let storage;
  const registry = `${profile}/mixed-native.json`;
  await run(config, async read => {
    const installed = await read('guests', 201, 'POST', { url, gitIdentityId: 'private-identity' });
    const first = parseInstallAnswerJson(JSON.stringify(installed));
    assert.equal(first?.version, '1.0.0');
    assert.equal(getGuestSourceUrl(first), 'https://example.test/quiet-panel');
    assert.deepEqual(installed.guest.origin, { url });
    await denied(read);
    storage = (await grant(read, ['service'])).storageId;
    assert.ok(storage);
    await service(read, '1.0.0');
    await read(`${path}/storage`, 200, 'POST', { op: 'set', key: 'note', value: 'kept' });
    assert.equal((await read('guests/updates/check', 200, 'POST', {})).updates[id].version, '2.0.0');
    execFileSync('mount', ['--bind', registry, registry]);
    try {
      assert.equal((await read(`${path}/update`, 400, 'POST')).error, 'swap-failed');
    } finally {
      execFileSync('umount', [registry]);
    }
    await stored(read);
    await service(read, '1.0.0');
  });
  await run(config, async (read, base) => {
    const pid = await service(read, '1.0.0');
    const oldPanel = await panel(read, base, '1.0.0');
    const { guest } = await read(`${path}/update`, 200, 'POST');
    assert.equal(guest.version, '2.0.0');
    assert.deepEqual(guest.capabilities.granted, []);
    assert.throws(() => process.kill(pid, 0), { code: 'ESRCH' });
    assert.equal((await fetch(oldPanel)).status, 403);
    await read(`${path}/capabilities`, 400, 'PUT', { granted: ['service'] });
    await denied(read);
    assert.equal((await grant(read, guest.capabilities.requested)).storageId, storage);
    await panel(read, base, '2.0.0');
    await stored(read);
    await service(read, '2.0.0');
  });
  await run({ ...config, OPENCHAMBER_ENTERPRISE_MODE: '1' }, async read => {
    await read('guests', 404, 'POST', { url });
    await read(`${path}/service/request`, 404, 'POST', request);
  });
  await run(config, async (read, base) => {
    const pid = await service(read, '2.0.0');
    const events = await fetch(`${base}/api/openchamber/events`, { headers, signal: AbortSignal.timeout(8000) });
    assert.equal(events.status, 200);
    const pending = read(`${path}/service/request`, 409, 'POST', { method: 'GET', path: '/pending' });
    const deadline = AbortSignal.timeout(5000);
    while (!existsSync(`${profile}/guest-data/${id}/pending`)) {
      deadline.throwIfAborted();
      await Bun.sleep(10);
    }
    await grant(read, []);
    await pending;
    assert.throws(() => process.kill(pid, 0), { code: 'ESRCH' });
    const reader = events.body.pipeThrough(new TextDecoderStream()).getReader();
    let frames = '';
    while (!frames.includes('openchamber:guests-changed')) {
      const { value, done } = await reader.read();
      assert.ok(!done, 'Control stream closed before revocation notice');
      frames += value;
    }
    await reader.cancel();
    const catalog = parseGuestCatalogJson(JSON.stringify(await read('guests')));
    assert.equal(catalog?.guests[0]?.service?.granted, false);
    assert.equal(getGuestSourceUrl(catalog.guests[0]), 'https://example.test/quiet-panel');
    await denied(read);
  });
  await run(config, async read => {
    await denied(read);
    await read(path, 204, 'DELETE');
    assert.deepEqual((await read('guests')).guests, []);
    assert.ok(!existsSync(`${profile}/guest-data/${id}`));
    assert.ok(!existsSync(`${profile}/guest-storage/${id}.json`));
  });
  await run(config, async read => assert.deepEqual((await read('guests')).guests, []));
  console.log('Extensions: install, failed swap, restart, update, renewed approval, storage, enterprise refusal, in-flight revocation and removal');
}
try {
  if (process.argv[3] === '--extensions') await checkExtensions();
  else if (process.argv[3] === '--identity') await checkIdentity();
  else if (sessionState) await checkSessionState();
  else await checkStartup();
} finally {
  upstream.closeAllConnections();
  upstream.close();
  for (const dir of [root, profile, identityDist].filter(Boolean)) rmSync(dir, { recursive: true, force: true });
}
