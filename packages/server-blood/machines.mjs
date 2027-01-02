import './profile-guard.mjs';
import { checkMove } from './machine-move.mjs';
import assert from 'node:assert/strict';
import { execFileSync, spawn } from 'node:child_process';
import { createHash, generateKeyPairSync, randomBytes, randomUUID } from 'node:crypto';
import { once } from 'node:events';
import { chmodSync, mkdirSync, mkdtempSync, readdirSync, readFileSync, renameSync, rmSync, symlinkSync, writeFileSync } from 'node:fs';
import { createServer, request } from 'node:http';
import { hostname } from 'node:os';
import { createInterface } from 'node:readline';
import { setTimeout as delay } from 'node:timers/promises';

const root = mkdtempSync('/tmp/opencode/oc-café%2F-');
const profile = mkdtempSync('/tmp/opencode/oc-profile-');
const token = randomUUID();
const moveLive = process.argv[3] === '--move-live';
const restartOnly = process.argv[3] === '--restart-only';
const transfer = process.argv[3] === '--transfer';
const oauth = process.argv[3] === '--oauth';
const focused = oauth || transfer || moveLive || restartOnly || ['--clone-only', '--source-only'].includes(process.argv[3]);
const linkOnly = focused || process.argv[3] === '--link-only';
const hooks = await Promise.all(process.argv.slice(linkOnly ? 4 : 3).map(path => import(path)));
if (focused && !restartOnly && !transfer && !moveLive && !oauth) assert.ok(hooks.length && hooks.every(hook => typeof hook.run === 'function'));
const machine = async (root, profile, token) => {
  let serverId = randomBytes(32).toString('base64url');
  if (transfer || moveLive) {
    const pair = () => {
      const { publicKey, privateKey } = generateKeyPairSync('ec', { namedCurve: 'prime256v1' });
      return { publicJwk: publicKey.export({ format: 'jwk' }), privateJwk: privateKey.export({ format: 'jwk' }) };
    };
    const signingKey = pair();
    const canonical = JSON.stringify(signingKey.publicJwk, ['crv', 'kty', 'x', 'y']);
    serverId = createHash('sha256').update(canonical).digest('base64url');
    writeFileSync(`${profile}/relay-identity.json`, JSON.stringify({ signingKey, encryptionKey: pair() }), { mode: 0o600 });
  }
  for (const hook of hooks) serverId = await hook.setup?.({ root, profile, serverId }) ?? serverId;
  return { root, profile, token, serverId };
};
const local = await machine(root, profile, token);
const otherRoot = mkdtempSync('/tmp/opencode/oc-machine-');
const otherProfile = mkdtempSync('/tmp/opencode/oc-profile-');
const remote = await machine(otherRoot, otherProfile, randomUUID());
const auth = `Basic ${randomUUID()}`;
const remoteAuth = oauth ? `Basic ${randomUUID()}` : auth;
const key = randomUUID();
const fields = { authorization: `Bearer ${token}` };
const calls = [];
const oauthStart = '/api/integration/provider/connect/oauth';
const oauthCalls = [];
const listCalls = [];
let remoteStatus = 0;
let credentials = [{ active: true, integrationID: 'openai', value: { type: 'oauth', access: key } },
  { active: false, integrationID: 'anthropic', value: { type: 'oauth', access: key } }];
const upstream = createServer((req, res) => {
  if (oauth && req.url.startsWith('/api/session')) {
    assert.ok(req.headers.authorization === auth);
    res.setHeader('content-type', 'application/json');
    return res.end('{"data":[],"cursor":{}}');
  }
  if (oauth && ['/api/provider', '/api/websearch/provider'].includes(req.url)) {
    assert.ok(req.headers.authorization === remoteAuth && !req.headers.cookie);
    const directory = decodeURIComponent(req.headers['x-opencode-directory']);
    listCalls.push([req.url, directory]);
    const provider = { id: 'remote', name: 'Remote', activation: 'auto', package: '@ai-sdk/openai' };
    if (req.url === '/api/provider') provider.settings = { private: true };
    res.setHeader('content-type', 'application/json');
    return res.end(JSON.stringify({ location: { directory }, data: [provider] }));
  }
  if (oauth && ['/api/plugin', '/api/integration', '/api/integration/provider'].includes(req.url)) {
    assert.ok(req.headers.authorization === remoteAuth && !req.headers.cookie);
    assert.ok([encodeURIComponent(remote.root), encodeURIComponent(`${remote.profile}/home/.config/opencode`)]
      .includes(req.headers['x-opencode-directory']));
    res.setHeader('content-type', 'application/json');
    return res.end(JSON.stringify({ data: [{ id: 'provider', methods: [{ id: 'oauth' }] }] }));
  }
  if (oauth && req.url.startsWith(oauthStart)) {
    assert.ok(req.headers.authorization === remoteAuth && !req.headers.cookie);
    oauthCalls.push([req.method, req.url, req.headers['x-opencode-directory']]);
    req.resume();
    res.setHeader('content-type', 'application/json');
    const url = new URL('https://provider.invalid/');
    url.searchParams.set('redirect_uri', `http://127.0.0.1:${upstream.address().port}/sign-in`);
    url.searchParams.set('state', 'example');
    return res.end(JSON.stringify({ data: req.url === oauthStart
      ? { mode: 'auto', attemptID: 'attempt', instructions: '', url, time: { expires: Date.now() + 60000 } }
      : { status: 'pending' } }));
  }
  if (oauth && req.url.startsWith('/sign-in?')) {
    assert.equal(req.headers.authorization, undefined);
    oauthCalls.push([req.method, req.url]);
    return res.end();
  }
  if (moveLive) {
    req.resume();
    res.writeHead(200, { 'content-type': 'text/event-stream' });
    for (const [delta, finish_reason] of [[{ role: 'assistant', content: 'Answer from fixture' }, null], [{}, 'stop']]) {
      res.write(`data: ${JSON.stringify({ id: 'c', object: 'chat.completion.chunk', created: 1, model: 'local', choices: [{ index: 0, delta, finish_reason }] })}\n\n`);
    }
    return res.end('data: [DONE]\n\n');
  }
  assert.equal(req.method, 'GET');
  assert.ok([auth, remoteAuth].includes(req.headers.authorization) && !req.headers.cookie);
  calls.push(req.url);
  res.setHeader('content-type', 'application/json');
  if (req.url === '/api/credential') {
    assert.equal(req.headers['x-opencode-directory'], undefined);
    if (!credentials) res.statusCode = 503;
    return res.end(JSON.stringify({ data: credentials, error: key }));
  }
  assert.ok([root, remote.root].map(encodeURIComponent).includes(req.headers['x-opencode-directory']));
  if (req.url === '/api/model' && req.headers['x-opencode-directory'] === encodeURIComponent(remote.root)) remoteStatus++;
  if (req.url === '/api/model') return res.end(JSON.stringify({ data: [
    { providerID: 'fixture', id: 'one' }, { providerID: 'fixture', id: 'hidden' },
  ] }));
  assert.equal(req.url, '/api/info');
  res.end('{"version":"2.4.0"}');
});
upstream.listen(0, '127.0.0.1');
await once(upstream, 'listening');
const cfg = `${profile}/home/.config/opencode`;
mkdirSync(cfg, { recursive: true });
if (!linkOnly) mkdirSync(`${profile}/nodes`, { mode: 0o700 });
const node = { id: '0123456789ab', name: 'desk', serverId: 'remote', clientId: 'client', source: 'manual', auto: true,
  addedAt: 'today', lastSeenAt: null, last: { version: '1', platform: 'linux', capabilities: [], private: key },
  routes: [{ kind: 'relay', relayUrl: 'wss://relay.invalid', serverId: 'remote',
    hostEncPubJwk: { kty: 'EC', crv: 'P-256', x: 'x', y: 'y' } }], satellite: [] };
const save = (path, data) => writeFileSync(`${profile}/${path}`, JSON.stringify(data), { mode: 0o600 });
save('settings.json', { nodeAgentSlots: 7, hiddenModels: [{ providerID: 'fixture', modelID: 'hidden' }] });
if (!linkOnly) save('nodes/nodes.json', { version: 1, nodes: [node] });
const config = `${root}/opencode.json`;
if (!moveLive) writeFileSync(config, JSON.stringify({ mcp: { shadow: { type: 'local', enabled: false, command: ['never-run'] } } }));
const original = moveLive ? undefined : readFileSync(config);
if (moveLive) {
  for (const peer of [local, remote]) {
    const config = `${peer.profile}/opencode/config/opencode`;
    mkdirSync(config, { recursive: true });
    writeFileSync(`${config}/opencode.json`, JSON.stringify({ model: 'fixture/local', providers: {
      fixture: { name: 'Fixture', package: 'aisdk:@ai-sdk/openai-compatible',
        settings: { baseURL: `http://127.0.0.1:${upstream.address().port}/v1`, apiKey: 'fixture' },
        models: { local: { modelID: 'local', name: 'Local', limit: { context: 2000000, output: 4096 } } } },
    } }));
    const git = (...args) => execFileSync('/usr/bin/git', args, { cwd: peer.root, env: {
      ...process.env, GIT_AUTHOR_DATE: '1700000000 +0000', GIT_COMMITTER_DATE: '1700000000 +0000',
    } });
    git('init', '-q', '-b', 'main');
    git('remote', 'add', 'origin', 'https://example.invalid/team/demo.git');
    git('-c', 'user.email=test@example.test', '-c', 'user.name=Test', 'commit', '--allow-empty', '-qm', 'initial');
    git('update-ref', 'refs/remotes/origin/main', 'HEAD');
  }
}
const core = moveLive ? { PATH: '/usr/bin:/bin', OPENCHAMBER_LOCAL_OPENCODE_BINARY: process.env.OCPROCESS_TEST_BINARY } : {
  PATH: '', OPENCHAMBER_LOCAL_DISPOSABLE_OPENCODE: '1', OPENCHAMBER_LOCAL_OPENCODE_PORT: String(upstream.address().port),
  OPENCHAMBER_LOCAL_OPENCODE_AUTHORIZATION: auth,
};
const start = (peer, args = []) => {
  const env = { ...core, HOME: `${peer.profile}/home`, OPENCHAMBER_LOCAL_DIRECTORY: peer.root, OPENCHAMBER_LOCAL_PROFILE: peer.profile };
  if (oauth && peer === remote) env.OPENCHAMBER_LOCAL_OPENCODE_AUTHORIZATION = remoteAuth;
  env.OPENCHAMBER_LOCAL_TOKEN = peer.token;
  env.OPENCHAMBER_LOCAL_OPENCODE_HOME = `${peer.profile}/home`;
  env.OPENCHAMBER_LOCAL_SERVER_ID = peer.serverId;
  Object.assign(env, peer.gitGrant);
  return spawn(process.argv[2], args, { cwd: moveLive ? peer.root : undefined, env });
};
let child = start(local);
let exit = once(child, 'exit');
try {
  const { value } = await createInterface({ input: child.stderr })[Symbol.asyncIterator]().next();
  const base = /^Listening on (http:\/\/127\.0\.0\.1:\d+)$/.exec(value)?.[1];
  assert.ok(base);
  const read = (path, headers = fields, status = 200, method = 'GET') => new Promise((resolve, reject) => {
    const req = request(base + path, { method, headers, signal: AbortSignal.timeout(6000) }, res => {
      let raw = '';
      res.setEncoding('utf8');
      res.on('data', chunk => { raw += chunk; });
      res.on('end', () => {
        try {
          assert.equal(res.statusCode, status, path);
          assert.ok(![token, key, auth, 'oc_client_fixture'].some(secret => raw.includes(secret)));
          if (/^\/api\/(openchamber\/|quota\/|notifications\/|usage-history)/.test(path)) assert.equal(res.headers['cache-control'], 'no-store');
          resolve(JSON.parse(raw));
        } catch (error) { reject(error); }
      });
    });
    req.on('error', reject);
    req.end();
  });
  const status = '/api/openchamber/node/status';
  const nodes = '/api/openchamber/nodes';
  if (!linkOnly) {
    await localReads(read, nodes, status);
    rmSync(`${profile}/nodes`, { recursive: true });
  }
  local.origin = base;
  await checkLink(read, nodes);
} finally {
  child.kill('SIGTERM');
  upstream.closeAllConnections();
  upstream.close();
  await exit;
  for (const dir of [root, profile, otherRoot, otherProfile]) rmSync(dir, { recursive: true, force: true });
}

async function localReads(read, nodes, status) {
  const providers = '/api/quota/providers';
  const channels = '/api/notifications/channels';
  const history = '/api/usage-history';
  for (const route of [status, nodes, providers, channels, history]) await read(route, {}, 401);
  assert.deepEqual(await read(channels), { channels: [] });
  assert.deepEqual((await read(history)).days, []);
  await read(`${history}?from=bad`, fields, 400);
  for (const bound of ['from', 'to']) {
    assert.deepEqual(await read(`${history}?${bound}=2026-10-13&${bound}=2026-10-14`, fields, 400),
      { error: 'from and to must be YYYY-MM-DD dates' });
  }
  assert.deepEqual(await read(`${history}?other=1&other=2`, fields, 400), { error: 'Invalid query' });
  const day = { sessions: 1, subagents: 0, prompts: 2, steps: 3, models: [],
    unattributed: { tokens: { input: 5, output: 6, reasoning: 0, cacheRead: 0, cacheWrite: 0 }, cost: 0.1 } };
  save('usage-history.json', { version: 1, timeZone: 'Europe/Kyiv', projects: { local: { canonical: root, name: null, cursor: null } },
    days: { '2026-10-12': { local: day }, '2026-10-13': { local: day } }, baselines: {} });
  const report = await read(`${history}?from=2026-10-13&to=2026-10-13`);
  assert.equal(report.timeZone, 'Europe/Kyiv');
  assert.equal(report.projects[0].path, root);
  assert.deepEqual(report.days, [{ date: '2026-10-13', project: report.projects[0].key, ...day }]);
  for (const [file, route] of [['usage-history.json', history], ['notification-channels.json', channels]]) {
    rmSync(`${profile}/${file}`, { force: true });
    symlinkSync(config, `${profile}/${file}`);
    await read(route, fields, 500);
    rmSync(`${profile}/${file}`);
    await read(route);
  }
  console.log('Owner-only channels and usage history: date range, invalid bounds, symlink refusal and recovery');
  assert.deepEqual(calls, []);
  const machine = await read(status);
  assert.equal(machine.serverId, (await read('/health')).serverId);
  assert.equal(machine.name, hostname());
  assert.deepEqual(machine.slots, { total: 1, busy: 0, free: 1 }, 'ignore legacy nodeAgentSlots');
  assert.equal(machine.running, 0);
  assert.ok(machine.resources.diskFree > 0);
  assert.ok(machine.resources.memoryAvailable > 0);
  assert.deepEqual(machine.models, ['fixture/one']);
  assert.equal((await read(nodes)).nodes[0].errorCode, 'node_refused');
  save('nodes/credentials.json', { [node.id]: { token: 'oc_client_fixture' } });
  const cold = await read(nodes);
  assert.equal(cold.nodes[0].reach, 'checking');
  assert.equal(cold.demand, undefined);
  save('nodes/credentials.json', {});
  assert.equal((await read(nodes)).nodes[0].reach, 'refused');
  save('nodes/nodes.json', { version: 2 });
  assert.equal((await read(nodes, fields, 500)).code, 'nodes_failed');
  assert.deepEqual(await read(providers), { providers: ['codex'] });
  credentials = [{ active: true, integrationID: 'anthropic', value: { type: 'oauth', access: key } }];
  assert.deepEqual(await read(providers), { providers: ['claude'] });
  credentials = [];
  assert.deepEqual(await read(providers), { providers: [] });
  credentials = null;
  assert.deepEqual(await read(providers, fields, 500), { error: 'Failed to list quota providers' });
  assert.deepEqual(calls, ['/api/model', ...Array(4).fill('/api/credential')]);
  calls.length = 0;
  const raw = { ...fields, 'x-opencode-directory': root };
  const legacy = { ...fields, 'x-opencode-directory': encodeURIComponent(root) };
  const marked = { ...legacy, 'x-opencode-directory-encoding': 'uri' };
  const mcp = '/api/config/mcp/shadow';
  for (const headers of [raw, marked]) assert.equal((await read(mcp, headers)).scope, 'project');
  await read(mcp, legacy, 400);
  assert.equal((await read(`${mcp}?directory=${encodeURIComponent(root)}`, legacy)).scope, 'project');
  await read(mcp, { ...marked, 'x-opencode-directory': encodeURIComponent(encodeURIComponent(root)) }, 400);
  await read(`${mcp}?directory=${encodeURIComponent(root)}`, { ...legacy, 'x-opencode-directory': encodeURIComponent(profile) }, 403);
  for (const headers of [raw, marked, legacy]) await read('/api/info', headers);
  assert.deepEqual(calls, Array(3).fill('/api/info'));
  calls.length = 0;
  await read(`${mcp}?directory=${encodeURIComponent(profile)}`, marked, 403, 'DELETE');
  await read(`${mcp}?location%5Bdirectory%5D=${encodeURIComponent(profile)}`, raw, 403, 'DELETE');
  await read('/api/info', { ...marked, 'x-opencode-directory': encodeURIComponent(encodeURIComponent(root)) }, 403);
  await read('/api/info', { ...raw, 'x-opencode-directory-encoding': 'other' }, 400);
  await read('/api/info', { ...fields, 'x-opencode-directory-encoding': 'uri' }, 400);
  assert.deepEqual(readFileSync(config), original);
  assert.deepEqual(calls, []);
  console.log('Nodes: current registry, redaction, slots, models; quota: login, switch, logout, failure; directory: Latin-1, URI and literal %2F');
}

async function checkNetworkClone({ api, send, reopenRemote, seed, hub, revoke }) {
  const home = `${seed}/home`, parent = `${home}/projects`, destination = `${parent}/widget-2`;
  mkdirSync(home, { mode: 0o700 });
  const env = { HOME: home, GIT_CONFIG_NOSYSTEM: '1', XDG_CONFIG_HOME: home, PATH: '/usr/bin:/bin' };
  const git = (cwd, ...args) => execFileSync('/usr/bin/git', args, { cwd, env, encoding: 'utf8' }).trim();
  let fault = 'interrupt', uploads = 0;
  const service = createServer(async (req, res) => {
    const ad = req.method === 'GET' && req.url === '/team/widget.git/info/refs?service=git-upload-pack';
    if (!ad && !(req.method === 'POST' && req.url === '/team/widget.git/git-upload-pack')) {
      res.writeHead(404).end();
      return;
    }
    const chunks = [];
    for await (const chunk of req) chunks.push(chunk);
    if (!ad) {
      uploads++;
      if (fault === 'interrupt') return res.destroy();
      if (fault === 'collision') mkdirSync(destination);
      if (fault === 'grant') writeFileSync(`${home}/.gitconfig`, '');
      if (fault === 'permissions') chmodSync(parent, 0o770);
    }
    const pack = execFileSync('/usr/bin/git', ['upload-pack', '--stateless-rpc', ...(ad ? ['--advertise-refs'] : []), '.'],
      { cwd: seed, env, input: Buffer.concat(chunks) });
    res.setHeader('content-type', `application/x-git-upload-pack-${ad ? 'advertisement' : 'result'}`);
    res.end(ad ? Buffer.concat([Buffer.from('001e# service=git-upload-pack\n0000'), pack]) : pack);
  });
  service.listen(0, '127.0.0.1');
  await once(service, 'listening');
  try {
    const origin = `http://127.0.0.1:${service.address().port}/team/widget.git`;
    const route = '/api/openchamber/node/projects/clone';
    const clone = { kind: 'clone' };
    const existing = { kind: 'existing', directory: destination };
    git(root, 'remote', 'set-url', 'origin', origin);
    remote.gitGrant = { ...env, PATH: '', OPENCHAMBER_LOCAL_GIT_LIVE_URL: origin };
    await reopenRemote(seed);
    await api(remote, route, 403, 'POST', { origin }, hub);
    remote.gitGrant.OPENCHAMBER_LOCAL_GIT_WRITES = '1';
    await reopenRemote(seed);
    await api(remote, route, 403, 'POST', { origin });
    await api(remote, route, 403, 'POST', { origin: `${origin}x` }, hub);
    await api(remote, route, 403, 'POST', { origin, directory: `${seed}/chosen` }, hub);
    await send({ ...clone, directory: destination }, [], 400);
    const preview = await api(remote, route, 200, 'POST', { origin }, hub);
    assert.equal(preview.directory, `${parent}/widget`);
    assert.ok(!readdirSync(home).includes('projects'), 'planning must not create the projects folder');
    symlinkSync(otherRoot, parent);
    await send(clone, [], 409);
    rmSync(parent);
    mkdirSync(parent);
    const planned = await api(remote, route, 200, 'POST', { origin }, hub);
    assert.equal(planned.directory, `${parent}/widget`);
    mkdirSync(planned.directory);
    await api(remote, route, 403, 'POST', { origin, directory: planned.directory }, hub);
    await send(clone, ['.gitignore'], 409);
    assert.equal(uploads, 0);
    await send(clone, ['.env'], 409);
    assert.equal(uploads, 1);
    assert.deepEqual(readdirSync(parent), ['widget']);
    fault = 'grant';
    await send(clone, ['.env'], 409);
    rmSync(`${home}/.gitconfig`);
    assert.deepEqual(readdirSync(parent), ['widget']);
    fault = 'permissions';
    await send(clone, ['.env'], 409);
    chmodSync(parent, 0o700);
    assert.deepEqual(readdirSync(parent), ['widget']);
    fault = 'collision';
    await send(clone, ['.env'], 409);
    assert.deepEqual(readdirSync(destination), []);
    rmSync(destination, { recursive: true });
    fault = '';
    const lock = `${otherProfile}/settings.json.lock`;
    mkdirSync(lock);
    try {
      await send(clone, ['.env'], 409);
      assert.equal(git(destination, 'rev-parse', 'HEAD'), git(seed, 'rev-parse', 'HEAD'));
      assert.ok(!readdirSync(destination).includes('.env'));
      const settings = await api(remote, '/api/config/settings', 200);
      assert.ok(!settings.projects.some(p => p.path === destination));
      await send(existing, ['.env'], 409);
      assert.equal(uploads, 5);
    } finally {
      rmSync(lock, { recursive: true });
    }
    await reopenRemote(seed);
    const sent = await send(clone, ['.env']);
    assert.equal(uploads, 5, 'retry registers the published clone without a second upload');
    assert.equal(sent.directory, destination);
    assert.equal(sent.cloned, true);
    assert.equal(sent.written, 1);
    assert.equal(git(destination, 'rev-parse', 'HEAD'), git(seed, 'rev-parse', 'HEAD'));
    assert.equal(git(destination, 'remote', 'get-url', 'origin'), origin);
    assert.deepEqual(readdirSync(parent).sort(), ['widget', 'widget-2']);
    assert.equal(readFileSync(`${destination}/.env`, 'utf8'), 'synthetic');
    writeFileSync(`${destination}/.env`, 'preserve');
    await reopenRemote(seed);
    const settings = await api(remote, '/api/config/settings', 200);
    assert.deepEqual(settings.projects.filter(p => p.path === destination).map(p => p.label), ['widget-2']);
    assert.deepEqual((await send(existing, ['.env'])).kept, ['.env']);
    assert.equal(readFileSync(`${destination}/.env`, 'utf8'), 'preserve');
    git(destination, 'remote', 'set-url', 'origin', `${origin}x`);
    await send(existing, ['.env'], 409);
    git(destination, 'remote', 'set-url', 'origin', origin);
    renameSync(`${destination}/.git`, `${destination}/saved`);
    git(destination, 'init', '-q', '-b', 'main');
    git(destination, 'remote', 'add', 'origin', origin);
    await send(existing, ['.env'], 409);
    rmSync(`${destination}/.git`, { recursive: true });
    renameSync(`${destination}/saved`, `${destination}/.git`);
    await revoke();
    await send(existing, ['.env'], 409);
    await send(clone, [], 409);
    assert.equal(uploads, 5);
  } finally {
    service.close();
    service.closeAllConnections();
  }
}

async function checkLink(read, nodes) {
  mkdirSync(`${otherProfile}/home/.config/opencode`, { recursive: true });
  let other;
  let stopped;
  const connect = async (args = []) => {
    other = start(remote, args);
    stopped = once(other, 'exit');
    const { value } = await createInterface({ input: other.stderr })[Symbol.asyncIterator]().next();
    remote.origin = /^Listening on (http:\/\/127\.0\.0\.1:\d+)$/.exec(value)?.[1];
    assert.ok(remote.origin, 'remote listener');
  };
  const stop = async () => {
    other.kill('SIGTERM');
    await stopped;
  };
  const api = async (peer, path, status, method = 'GET', body, bearer = peer.token) => {
    const reply = await fetch(peer.origin + path, { method, headers: {
      authorization: `Bearer ${bearer}`, 'content-type': 'application/json',
    }, body: JSON.stringify(body), signal: AbortSignal.timeout(6000) });
    assert.equal(reply.status, status, `${method} ${path}: ${reply.status}`);
    return reply.json();
  };
  try {
    await connect();
    const clients = '/api/client-auth/clients';
    const sessions = '/api/client-auth/pairing/sessions';
    const issue = async (peer, kinds) => api(peer, sessions, 201, 'POST', { allowedClientKinds: kinds });
    const { pairing, server } = await issue(remote, ['hub']);
    const invite = (serverId = server.serverId) => ({ method: 'pairing', link: `openchamber://connect?v=2&p=${Buffer.from(JSON.stringify({
      v: 2, pairingId: pairing.id, secret: pairing.secret, fingerprint: pairing.fingerprint, serverId,
      expiresAt: pairing.expiresAt, candidates: server.candidates, label: server.label,
    })).toString('base64url')}&computer=1` });
    if (!focused) {
      assert.deepEqual((await read(nodes)).nodes, []);
      await api(local, nodes, 403, 'POST', invite(randomBytes(32).toString('base64url')));
      assert.deepEqual((await read(nodes)).nodes, []);
    }
    const added = await api(local, nodes, 201, 'POST', invite());
    assert.equal(added.node.reach, 'online');
    assert.equal(added.node.serverId, remote.serverId);
    assert.equal(added.updated, false);
    assert.ok(!JSON.stringify(added).includes(pairing.secret));
    if (!focused) await api(local, nodes, 403, 'POST', invite());
    const [linked] = JSON.parse(readFileSync(`${profile}/nodes/nodes.json`, 'utf8')).nodes;
    const hub = JSON.parse(readFileSync(`${profile}/nodes/credentials.json`, 'utf8'))[linked.id].token;
    assert.ok(!JSON.stringify(added).includes(hub));
    const port = new URL(remote.origin).port;
    const reopenRemote = async newRoot => {
      await stop();
      remote.root = newRoot;
      await connect(['--port', port]);
    };
    const runHooks = async () => {
      if (oauth) {
        const key = `/nodes/${linked.id}${remote.root}`;
        const settings = `/nodes/${linked.id}@settings`;
        const get = async (path, directory) => {
          const response = await fetch(local.origin + path, { headers: { ...fields, ...(directory && {
            'x-opencode-directory': encodeURIComponent(directory), 'x-opencode-directory-encoding': 'uri',
          }) }, signal: AbortSignal.timeout(20000) });
          return { status: response.status, data: await response.json() };
        };
        const capability = '/api/openchamber/settings/capability';
        const session = await get('/api/session?limit=100');
        const support = await get(capability, settings);
        const plugin = await get('/api/plugin', settings);
        const integrations = await get('/api/integration', key);
        assert.deepEqual([session.status, !!session.data.nodes, support.status, plugin.status, integrations.status],
          [200, true, 200, 200, 200]);
        assert.equal(session.data.nodes[0].id, linked.id);
        assert.equal(session.data.nodes[0].reach, 'online');
        assert.equal(session.data.nodes[0].projects[0].directory, key);
        assert.equal(support.data.machineSettings, 1);
        assert.equal(plugin.data.data[0].id, 'provider');
        assert.equal(integrations.data.data[0].methods[0].id, 'oauth');
        assert.equal((await get('/api/integration', settings)).data.data[0].methods[0].id, 'oauth');
        assert.equal((await get('/api/provider/disabled', settings)).status, 200);
        for (const path of ['/api/provider', '/api/websearch/provider']) {
          for (const [scope, directory] of [[key, remote.root], [settings, `${remote.profile}/home/.config/opencode`]]) {
            const list = await get(path, scope);
            assert.equal(list.status, 200, `${path} ${scope}`);
            assert.deepEqual(list.data.data, [{ id: 'remote', name: 'Remote', activation: 'auto', package: '@ai-sdk/openai' }]);
            assert.deepEqual(listCalls.shift(), [path, directory]);
          }
          assert.equal((await get(path, `/nodes/${linked.id}${root}`)).status, 403);
          assert.equal((await get(`${path}?directory=${encodeURIComponent(key)}`, settings)).status, 403);
        }
        const raw = await fetch(`${remote.origin}/api/provider`, { headers: { authorization: `Bearer ${hub}` } });
        assert.equal(raw.status, 403);
        assert.deepEqual(listCalls, []);
        const owner = await api(remote, '/api/provider', 200);
        assert.deepEqual(owner.data[0].settings, { private: true });
        assert.deepEqual(listCalls.shift(), ['/api/provider', remote.root]);
        assert.equal((await get(`/api/plugin?location%5Bdirectory%5D=${encodeURIComponent(key)}`)).status, 200);
        assert.equal((await get('/api/integration/provider', key)).data.data[0].id, 'provider');
        assert.equal((await get('/api/integration', `/nodes/${linked.id}${root}`)).status, 403);
        assert.equal((await get(capability, `/nodes/${linked.id}${remote.profile}`)).status, 403);
        const call = async (directory, status, suffix = '', method = 'POST', body = { methodID: 'oauth' }, peer = local, bearer = peer.token) => {
          const response = await fetch(peer.origin + oauthStart + suffix, { method, headers: {
            authorization: `Bearer ${bearer}`, 'content-type': 'application/json',
            'x-opencode-directory': encodeURIComponent(directory), 'x-opencode-directory-encoding': 'uri',
          }, body: method === 'POST' ? JSON.stringify(body) : undefined, signal: AbortSignal.timeout(20000) });
          assert.equal(response.status, status, `${method} ${suffix}: ${response.status}`);
          return status === 200 ? (await response.json()).data : response.text();
        };
        assert.equal((await call(key, 200)).machineCallback, true);
        assert.equal((await call(key, 200, '/attempt', 'GET')).status, 'pending');
        const code = `http://127.0.0.1:${upstream.address().port}/sign-in?state=example&code=test`;
        await call(key, 204, '/attempt/callback', 'POST', { code });
        await call(key, 410, '/attempt/callback', 'POST', { code });
        await call(key, 200, '/attempt/complete', 'POST', { code: 'example' });
        await call(key, 200, '/attempt', 'DELETE');
        assert.equal((await call(settings, 200)).machineCallback, true);
        await call(settings, 200, '/attempt', 'DELETE');
        const dir = encodeURIComponent(remote.root);
        const globalDir = encodeURIComponent(`${remote.profile}/home/.config/opencode`);
        assert.deepEqual(oauthCalls, [
          ['POST', oauthStart, dir], ['GET', `${oauthStart}/attempt`, dir], ['GET', `${oauthStart}/attempt`, dir],
          ['GET', '/sign-in?state=example&code=test'], ['POST', `${oauthStart}/attempt/complete`, dir],
          ['DELETE', `${oauthStart}/attempt`, dir],
          ['POST', oauthStart, globalDir], ['DELETE', `${oauthStart}/attempt`, globalDir],
        ]);
        await call(remote.root, 403);
        await call(`/nodes/${linked.id}${root}`, 403);
        await call(`/nodes/${linked.id}${remote.profile}`, 403);
        await call(`/nodes/ffffffffffff${remote.root}`, 403);
        await call(key, 403, `?location%5Bdirectory%5D=${encodeURIComponent(root)}`);
        await call(key, 403, '', 'POST', {}, remote, hub);
        await call(key, 401, '', 'POST', {}, local, randomUUID());
        renameSync(remote.root, `${remote.root}-away`);
        try {
          await call(key, 403);
        } finally {
          renameSync(`${remote.root}-away`, remote.root);
        }
        await api(remote, `${clients}/${linked.clientId}`, 200, 'DELETE');
        await call(key, 403);
        for (const path of ['/api/provider', '/api/websearch/provider']) {
          assert.equal((await get(path, settings)).status, 403);
        }
        assert.deepEqual(listCalls, []);
        assert.equal(oauthCalls.length, 8);
        console.log('Machine OAuth: remote start, status, callback once, complete, cancel, folder bounds and revocation OK');
        return;
      }
      if (transfer) {
        const origin = 'https://example.test/team/widget.git';
        const seed = `${otherRoot}/mirror`, copy = `${otherRoot}/new copy`;
        mkdirSync(seed);
        for (const cwd of [root, seed]) {
          const git = (...args) => execFileSync('/usr/bin/git', args, { cwd });
          git('init', '-q', '-b', 'main');
          git('remote', 'add', 'origin', origin);
          writeFileSync(`${cwd}/.gitignore`, '.env\ncache/\nnode_modules/\n');
          git('add', '.gitignore');
          git('-c', 'user.email=test@example.test', '-c', 'user.name=Test', 'commit', '-qm', 'initial');
        }
        writeFileSync(`${root}/.env`, 'synthetic');
        mkdirSync(`${root}/node_modules`);
        writeFileSync(`${root}/node_modules/.env`, 'excluded');
        const list = '/api/openchamber/node/projects';
        const to = `${nodes}/${linked.id}/projects`;
        const send = (target, files, status = 200) =>
          api(local, `${to}/send`, status, 'POST', { directory: root, files, target });
        const clone = { kind: 'clone' };
        const existing = { kind: 'existing', directory: copy };
        const request = { remoteUrl: seed, destinationPath: copy, unverifiedConfirmed: true,
          projectTransfer: { origin, hubClientId: linked.clientId } };
        const candidates = await api(local, `${nodes}/carry-candidates?directory=${encodeURIComponent(root)}`, 200);
        assert.deepEqual(candidates.files.map(file => file.path), ['.env']);
        await send(clone, [], 409);
        await api(remote, '/api/fs/clone', 200, 'POST', request);
        await api(remote, '/api/fs/clone', 409, 'POST', request);
        const sub = `${seed}/packages/ui`, tree = `${seed}/trees/review`;
        mkdirSync(sub, { recursive: true });
        execFileSync('/usr/bin/git', ['worktree', 'add', '-q', '--detach', tree], { cwd: seed });
        writeFileSync(`${otherProfile}/settings.json`, JSON.stringify({
          projects: [sub, tree].map((path, i) => ({ path, id: `project-${i}`, addedAt: 1, lastOpenedAt: 1 })),
        }), { mode: 0o600 });
        await reopenRemote(seed);
        const match = await api(local, `${to}/match?directory=${encodeURIComponent(root)}`, 200);
        assert.deepEqual(match.checkouts.map(row => row.directory), [seed, sub, tree]);
        for (const directory of [sub, tree]) {
          assert.equal((await send({ kind: 'existing', directory }, ['.env'])).written, 1);
          assert.equal(readFileSync(`${directory}/.env`, 'utf8'), 'synthetic');
        }
        await send(existing, ['.env'], 409);
        await reopenRemote(copy);
        await api(remote, `${list}/register`, 403, 'POST', { directory: seed }, hub);
        await send(clone, ['.gitignore'], 409);
        const settingsPath = `${otherProfile}/settings.json`;
        const before = readFileSync(settingsPath);
        writeFileSync(settingsPath, '{invalid');
        await send(clone, [], 409);
        assert.equal(readFileSync(settingsPath, 'utf8'), '{invalid');
        writeFileSync(settingsPath, before);
        const sent = await send(clone, ['.env']);
        assert.equal(sent.directory, copy);
        assert.equal(sent.cloned, true);
        assert.equal(sent.written, 1);
        assert.equal(readFileSync(`${copy}/.env`, 'utf8'), 'synthetic');
        writeFileSync(`${copy}/.env`, 'keep');
        await reopenRemote(copy);
        const settings = await api(remote, '/api/config/settings', 200);
        assert.deepEqual(settings.projects.filter(p => p.path === copy).map(p => p.label), ['new copy']);
        for (const path of [sub, tree]) assert.ok(settings.projects.some(p => p.path === path));
        const opened = await fetch(`${remote.origin}/api/fs/raw?path=${encodeURIComponent(`${copy}/.gitignore`)}`, {
          headers: { authorization: `Bearer ${remote.token}` }, signal: AbortSignal.timeout(6000),
        });
        assert.equal(opened.status, 200);
        assert.equal(await opened.text(), readFileSync(`${root}/.gitignore`, 'utf8'));
        await send(clone, [], 409);
        assert.deepEqual((await send(existing, ['.env'])).kept, ['.env']);
        assert.equal(readFileSync(`${copy}/.env`, 'utf8'), 'keep');
        mkdirSync(`${root}/cache`);
        for (const file of ['one', 'two']) writeFileSync(`${root}/cache/${file}`, file);
        mkdirSync(`${copy}/cache/two`, { recursive: true });
        await send(existing, ['cache/one', 'cache/two'], 409);
        assert.equal(readFileSync(`${copy}/cache/one`, 'utf8'), 'one');
        writeFileSync(`${copy}/cache/one`, 'changed');
        rmSync(`${copy}/cache/two`, { recursive: true });
        const retry = await send(existing, ['cache/one', 'cache/two']);
        assert.deepEqual(retry.kept, ['cache/one']);
        assert.equal(retry.written, 1);
        assert.equal(readFileSync(`${copy}/cache/one`, 'utf8'), 'changed');
        assert.equal(readFileSync(`${copy}/cache/two`, 'utf8'), 'two');
        await checkNetworkClone({ api, send, reopenRemote, seed, hub,
          revoke: () => api(remote, `${clients}/${linked.clientId}`, 200, 'DELETE') });
        await send(existing, ['.env'], 409);
        console.log('Transfer: confirmed local and pinned HTTP clones, collision, interrupted retry, restart, ignored files and revocation');
        return;
      }
      const recovery = moveLive || restartOnly ? {
        pauseLocal: () => child.kill('SIGSTOP'),
        resumeLocal: () => child.kill('SIGCONT'),
        pauseRemote: () => other.kill('SIGSTOP'),
        resumeRemote: () => other.kill('SIGCONT'),
        restartLocal: async (crash = false) => {
          child.kill(crash ? 'SIGKILL' : 'SIGTERM');
          await exit;
          if (restartOnly) remoteStatus = 0;
          child = start(local);
          exit = once(child, 'exit');
          const lines = createInterface({ input: child.stderr })[Symbol.asyncIterator]();
          let { value } = await lines.next();
          if (/^(Going on with the OpenCode of|Stopping an OpenCode left by) an earlier server: process \d+$/.test(value)) {
            ({ value } = await lines.next());
          }
          local.origin = /^Listening on (http:\/\/127\.0\.0\.1:\d+)$/.exec(value)?.[1];
          assert.ok(local.origin, 'restarted source listener');
        },
      } : undefined;
      if (moveLive) return checkMove(local, remote, linked.id, recovery, reopenRemote);
      if (restartOnly) {
        assert.ok(remoteStatus > 0, 'remote status observed during linking');
        await recovery.restartLocal();
        const deadline = Date.now() + 7000;
        while (!remoteStatus && Date.now() < deadline) await delay(50);
        assert.equal(remoteStatus, 1, 'one automatic remote status after restart before GET nodes');
        await delay(500);
        const beforeRead = Date.now();
        const readSample = async () => {
          const result = await api(local, nodes, 200);
          assert.equal(result.nodes.length, 1);
          assert.equal(result.nodes[0].id, linked.id);
          return result.nodes[0];
        };
        const online = await Promise.all([readSample(), readSample()]);
        assert.equal(online[0].reach, 'online');
        assert.ok(Date.parse(online[0].checkedAt) < beforeRead);
        assert.equal(online[0].checkedAt, online[1].checkedAt);
        assert.equal(remoteStatus, 1, 'concurrent reads reuse the automatic observation');
        await api(remote, `${clients}/${linked.clientId}`, 200, 'DELETE');
        await delay(16000);
        const beforeRefusalRead = Date.now();
        const refused = await readSample();
        assert.equal(refused.reach, 'refused');
        assert.ok(Date.parse(refused.checkedAt) < beforeRefusalRead);
        await delay(16500);
        assert.equal((await readSample()).checkedAt, refused.checkedAt, 'no retry after refusal');
        assert.equal(remoteStatus, 1);
        assert.deepEqual(JSON.parse(readFileSync(`${profile}/nodes/nodes.json`, 'utf8')).nodes, [linked]);
        assert.ok(JSON.parse(readFileSync(`${profile}/nodes/credentials.json`, 'utf8'))[linked.id].token === hub);
        console.log('Machines: restart before GET nodes, one status, parallel reads, timed refusal, no retry or duplicate');
        return;
      }
      for (const hook of hooks) await hook.run?.({ local, remote, id: linked.id, reopenRemote, recovery });
    };
    if (focused) return await runHooks();
    const machinePath = `${nodes}/${linked.id}`;
    const retry = async reach => {
      const result = await api(local, `${machinePath}/retry`, 200, 'POST');
      assert.equal(result.node.id, linked.id);
      assert.equal(result.node.reach, reach);
      assert.ok(!JSON.stringify(result).includes(hub));
    };
    await api(remote, `${machinePath}/retry`, 403, 'POST', undefined, hub);
    await api(remote, machinePath, 403, 'DELETE', undefined, hub);
    await api(local, `${nodes}/bad/retry`, 404, 'POST');
    assert.deepEqual(await api(local, `${machinePath}?pending=1`, 200, 'DELETE'), { removed: false, revoked: false });
    const pending = { ...linked, id: 'abcdef012345', source: 'desktop', clientId: '', serverId: '', agents: false,
      windows: [{ hostId: 'desk', url: remote.origin }], last: null };
    const link = `${nodes}/link`;
    const saveNodes = (...rows) => save('nodes/nodes.json', { version: 1, nodes: rows });
    await api(local, link, 400, 'POST', { id: 'bad' });
    await api(remote, link, 403, 'POST', {}, hub);
    assert.equal((await api(local, link, 200, 'POST', { id: linked.id })).node.reach, 'online');
    saveNodes(linked, pending);
    const answer = await api(local, link, 200, 'POST', { id: pending.id });
    assert.equal(answer.node?.id, linked.id);
    assert.equal(answer.node.reach, 'online');
    assert.equal(answer.node.route, 'direct');
    assert.ok(!JSON.stringify(answer).includes(hub));
    const saved = JSON.parse(readFileSync(`${profile}/nodes/nodes.json`, 'utf8'));
    assert.equal(saved.nodes.length, 1);
    assert.deepEqual(saved.nodes[0].windows, pending.windows);
    const check = async reach => assert.equal((await read(nodes)).nodes[0].reach, reach);
    await check('online');
    await stop();
    await retry('unreachable');
    await check('unreachable');
    await connect(['--port', port]);
    const beforeRetry = remoteStatus;
    await retry('online');
    await check('online');
    assert.equal(remoteStatus, beforeRetry + 1);
    saveNodes({ ...saved.nodes[0], serverId: randomUUID() });
    await check('unreachable');
    saveNodes(saved.nodes[0]);
    await runHooks();
    await api(remote, `${clients}/${linked.clientId}`, 200, 'DELETE');
    await retry('refused');
    await check('refused');
    console.log('Machines: owner invitation, no manual hub import, replay, no transit, restart, wrong identity, revoked hub');

    const device = async kinds => {
      const { pairing } = await issue(local, kinds);
      return api(local, '/api/client-auth/pairing/redeem', 200, 'POST', {
        pairingId: pairing.id, secret: pairing.secret, clientKind: 'desktop',
      });
    };
    const exchange = `${clients}/hub-exchange`;
    const plain = await device(['desktop']);
    await api(local, exchange, 403, 'POST', { hubServerId: remote.serverId }, plain.clientToken);
    const desktop = await device(['desktop', 'hub']);
    const window = { ...pending, serverId: local.serverId, windows: [{ hostId: 'desk', url: local.origin }], routes: [] };
    const folder = `${otherProfile}/nodes`;
    mkdirSync(folder, { recursive: true, mode: 0o700 });
    writeFileSync(`${folder}/nodes.json`, JSON.stringify({ version: 1, nodes: [window] }), { mode: 0o600 });
    const windowKey = key => writeFileSync(`${folder}/credentials.json`, JSON.stringify({
      [window.id]: { windows: { desk: { clientToken: key } } },
    }), { mode: 0o600 });
    windowKey(plain.clientToken);
    await api(remote, link, 403, 'POST', { id: window.id });
    windowKey(desktop.clientToken);
    const joined = await api(remote, link, 200, 'POST', { id: window.id });
    assert.equal(joined.node.reach, 'online');
    assert.ok(!JSON.stringify(joined).includes(desktop.clientToken));
    await api(local, exchange, 403, 'POST', { hubServerId: remote.serverId }, desktop.clientToken);
    await reopenRemote(otherRoot);
    let restored = (await api(remote, nodes, 200)).nodes[0];
    for (let i = 0; i < 50 && restored.reach === 'checking'; i++) {
      await delay(50);
      restored = (await api(remote, nodes, 200)).nodes[0];
    }
    assert.equal(restored.reach, 'online');
    await api(local, `${clients}/${desktop.client.id}`, 200, 'DELETE');
    assert.equal((await api(remote, `${nodes}/${restored.id}/retry`, 200, 'POST')).node.reach, 'refused');
    assert.equal((await api(remote, nodes, 200)).nodes[0].reach, 'refused');
    console.log('Desktop: plain sign-in refused, explicit invitation accepted once, restart, issuer revocation');
    assert.deepEqual(await api(local, machinePath, 200, 'DELETE'), { removed: true, revoked: false });
    assert.deepEqual((await read(nodes)).nodes, []);
    const fresh = await issue(remote, ['hub']);
    const payload = { v: 2, pairingId: fresh.pairing.id, secret: fresh.pairing.secret, fingerprint: fresh.pairing.fingerprint,
      serverId: fresh.server.serverId, expiresAt: fresh.pairing.expiresAt, candidates: fresh.server.candidates };
    const renewed = await api(local, nodes, 201, 'POST', { method: 'pairing',
      link: `openchamber://connect?v=2&p=${Buffer.from(JSON.stringify(payload)).toString('base64url')}&computer=1` });
    const target = `${nodes}/${renewed.node.id}`;
    const revokedId = JSON.parse(readFileSync(`${profile}/nodes/nodes.json`, 'utf8')).nodes[0].clientId;
    assert.deepEqual(await api(local, target, 200, 'DELETE'), { removed: true, revoked: true });
    assert.ok((await api(remote, clients, 200)).clients.find(row => row.id === revokedId)?.revokedAt);
    assert.deepEqual((await read(nodes)).nodes, []);
    assert.deepEqual(JSON.parse(readFileSync(`${profile}/nodes/credentials.json`, 'utf8')), {});
    await api(local, target, 404, 'DELETE');
    console.log('Machines: forced diagnostics during disconnect, recovery, self-revocation and local removal');
  } finally {
    await stop();
  }
}
