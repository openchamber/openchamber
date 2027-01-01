import assert from 'node:assert/strict';
import { execFileSync, spawn, spawnSync } from 'node:child_process';
import { createDecipheriv, createHash, createPublicKey, hkdfSync, randomBytes, verify } from 'node:crypto';
import { once } from 'node:events';
import { mkdirSync, mkdtempSync, readFileSync, symlinkSync, writeFileSync } from 'node:fs';
import { rm } from 'node:fs/promises';
import { createServer } from 'node:http';
import { arch } from 'node:os';
import { join } from 'node:path';
import { createInterface } from 'node:readline';
import { setTimeout as delay } from 'node:timers/promises';
import { checkPeers, invitePeer } from './check-peers.mjs';

const [root, target] = process.argv.slice(2);
assert.equal(process.platform, 'win32');
assert.equal(process.arch, target);
assert.equal(arch(), target);
assert.equal(process.env.PROCESSOR_ARCHITECTURE, target === 'arm64' ? 'ARM64' : 'AMD64');
const binary = join(root, 'bin/openchamber-server.exe');
const home = mkdtempSync(join(process.env.USERPROFILE, 'OC smoke '));
const project = join(home, 'project');
const profile = join(home, '.config/openchamber');
const token = () => randomBytes(32).toString('hex');
const env = {
  SystemRoot: process.env.SystemRoot, PATH: join(process.env.SystemRoot, 'System32'),
  HOME: home, USERPROFILE: home, TEMP: join(home, 'Temp'), TMP: join(home, 'Temp'),
  APPDATA: join(home, 'Roaming'), LOCALAPPDATA: join(home, 'Local'),
  OPENCHAMBER_LOCAL_DIRECTORY: project, OPENCHAMBER_LOCAL_PERSISTENT: '1', OPENCHAMBER_LOCAL_CLI_UI: '1',
  OPENCHAMBER_LOCAL_DIST: join(root, 'dist'), OPENCHAMBER_LOCAL_UI_PASSWORD: token(),
};
const args = ['--port', '0'];
const options = { cwd: project, windowsHide: true };

function refused(path, reason) {
  const result = spawnSync(binary, args, {
    ...options, encoding: 'utf8', timeout: 30000,
    env: { ...env, OPENCHAMBER_LOCAL_TOKEN: token(), OPENCHAMBER_DATA_DIR: path },
  });
  assert.ifError(result.error);
  assert.equal(result.status, 78);
  assert.ok(reason.test(result.stderr), `Expected refusal: ${reason}`);
}

function descendants(pid) {
  const rows = JSON.parse(execFileSync('pwsh.exe', ['-NoProfile', '-NonInteractive', '-Command',
    'Get-CimInstance Win32_Process | Select-Object ProcessId,ParentProcessId,Name | ConvertTo-Json -Compress'],
  { encoding: 'utf8', windowsHide: true, timeout: 15000 }));
  const children = parent => rows.filter(row => row.ParentProcessId === parent)
    .flatMap(row => [row, ...children(row.ProcessId)]);
  const tree = children(pid);
  const server = tree.find(row => row.Name.toLowerCase() === 'server.exe');
  const core = tree.find(row => row.Name.toLowerCase() === 'node.exe' && row.ParentProcessId === server?.ProcessId);
  assert.ok(core, 'Blood must own the Node process that connects to the private pipe');
  return { core: core.ProcessId, pids: tree.map(row => row.ProcessId) };
}

const calls = new Map();
const shares = new Map();
const hash = data => createHash('sha256').update(data).digest('base64url');
async function relay(req, res) {
  const chunks = [];
  for await (const chunk of req) chunks.push(chunk);
  const data = Buffer.concat(chunks);
  const pk = Buffer.from(req.headers['x-openchamber-pk'], 'base64url');
  const meta = req.headers['x-openchamber-share'] ?? '';
  assert.equal(req.headers['content-type'], req.url === '/w' ? 'application/octet-stream' : 'application/json');
  const message = [req.headers['x-openchamber-ts'], 'share', hash(pk), 'POST', req.url, hash(data), meta].join('.');
  assert.ok(verify('sha256', Buffer.from(message), {
    key: createPublicKey({ format: 'jwk', key: JSON.parse(pk) }), dsaEncoding: 'ieee-p1363',
  }, Buffer.from(req.headers['x-openchamber-sig'], 'base64url')));
  const send = result => res.setHeader('content-type', 'application/json').end(JSON.stringify(result));
  if (req.url === '/w') {
    const id = randomBytes(16).toString('base64url');
    const info = JSON.parse(Buffer.from(meta, 'base64url'));
    assert.equal(info.kind, 'walkthrough');
    assert.equal(info.wantsAnswer, false);
    shares.set(id, { info, data, owner: hash(pk) });
    return send({ id, url: `http://127.0.0.1:${model.address().port}/w/${id}` });
  }
  const id = req.url === '/p/states' ? JSON.parse(data).ids[0] : req.url.split('/')[2];
  const row = shares.get(id);
  assert.equal(row.owner, hash(pk));
  if (req.url === '/p/states') return send({ states: [{ id, status: 'open' }] });
  if (req.url === `/p/${id}/close`) {
    shares.delete(id);
    return send({ id, closed: true });
  }
  assert.equal(req.url, `/w/${id}`);
  row.data = data;
  return send({ id });
}

function openWalkthrough(link, html) {
  const { info, data } = shares.get(link.id);
  assert.equal(info.access, link.access);
  const key = Buffer.from(new URL(link.url).hash.slice(1), 'base64url');
  const derive = purpose => hkdfSync('sha256', key, link.pin ?? 'openchamber-public-walkthrough-v1',
    `openchamber-share-v1 ${purpose}`, 32);
  assert.equal(hash(Buffer.from(derive('auth'))), info.authHash);
  assert.equal(data[0], 1);
  const reader = createDecipheriv('aes-256-gcm', derive('enc'), data.subarray(1, 13));
  reader.setAAD(Buffer.from('openchamber-share-v1 document'));
  reader.setAuthTag(data.subarray(-16));
  const doc = JSON.parse(Buffer.concat([reader.update(data.subarray(13, -16)), reader.final()]));
  assert.deepEqual(doc, { v: 1, title: link.title, html });
}

async function pagesCheck(request, secret, previous) {
  const pages = '/api/openchamber/received-pages';
  const walk = '/api/openchamber/share-pages/walkthrough';
  const api = async (path, body, status = 200) => {
    const response = await request(path, secret, body ? 'POST' : 'GET', JSON.stringify(body));
    assert.equal(response.status, status, path);
    return response.json();
  };
  const publish = async (scope, action, fields, status) =>
    (await api(walk, { scope, action, ...fields }, status)).publication;
  if (!previous) {
    const denied = await request(walk, undefined, 'POST', JSON.stringify({ action: 'read', scope: 'pin' }));
    assert.equal(denied.status, 401);
    await denied.body.cancel();
    assert.equal((await api(`${pages}/config`)).available, true);
    const url = `https://share.openchamber.dev/p/${randomBytes(16).toString('base64url')}#${randomBytes(32).toString('base64url')}`;
    const { receivedId } = await api(pages, { url });
    assert.match(receivedId, /^rp_[a-f0-9]{32}$/);
    assert.equal((await api(`${pages}/${receivedId}/archive`, { archived: true })).archived, true);
    for (const access of ['public', 'pin']) {
      const input = { access, title: 'Review', hours: 24, html: '<p>Огляд</p>' };
      const link = await publish(access, 'create', input);
      if (access === 'pin') assert.match(link.pin, /^\d{6}$/);
      else assert.equal(link.pin, null);
      openWalkthrough(link, input.html);
      await publish(access, 'create', input, 409);
    }
    return receivedId;
  }
  assert.ok((await api(`${pages}/${previous}`)).archivedAt);
  for (const scope of ['public', 'pin']) {
    const link = await publish(scope, 'read');
    const update = { id: link.id, title: 'Updated', html: '<p>Updated</p>' };
    const changed = await publish(scope, 'update', update);
    assert.equal(changed.url, link.url);
    openWalkthrough(changed, update.html);
    assert.equal(await publish(scope, 'revoke', { id: link.id }), null);
    assert.equal(await publish(scope, 'read'), null);
  }
  assert.equal(shares.size, 0);
}

const model = createServer(async (req, res) => {
  if (req.method === 'POST' && /^\/[wp](\/|$)/.test(req.url)) return relay(req, res);
  if (req.method !== 'POST' || req.url !== '/v1/chat/completions') {
    res.writeHead(404).end();
    return;
  }
  let raw = '';
  for await (const chunk of req) raw += chunk;
  const { messages, tools } = JSON.parse(raw);
  const last = messages.at(-1);
  const entry = [...calls].find(([marker]) => raw.includes(marker))?.[1];
  let delta = { role: 'assistant', content: 'Complete' };
  if (entry && tools?.length && !messages[0]?.content?.startsWith?.('You name conversations')) {
    if (last.role === 'tool') entry.result = last.content;
    else if (!tools.find(t => t.function.name === 'openchamber')?.function.parameters.properties.action.enum.includes(entry.action)) {
      entry.missing = true;
    } else if (!entry.issued) {
      entry.issued = true;
      delta = { role: 'assistant', tool_calls: [{ index: 0, id: `call_${token()}`, type: 'function',
        function: { name: 'openchamber', arguments: JSON.stringify({ action: entry.action, parameters: entry.parameters }) } }] };
    }
  }
  const choices = [{ index: 0, delta, finish_reason: delta.tool_calls ? 'tool_calls' : 'stop' }];
  res.writeHead(200, { 'content-type': 'text/event-stream' });
  res.end(`data: ${JSON.stringify({ id: 'chatcmpl-win', object: 'chat.completion.chunk', created: 1, model: 'local', choices })}\n\ndata: [DONE]\n\n`);
});

async function toolsCheck(api, reload) {
  const create = async (title, metadata) => (await api('/api/session', { title, metadata,
    location: { directory: project.replaceAll('\\', '/') }, model: { id: 'local', providerID: 'fixture' } })).data.id;
  const lead = await create('Windows lead', { openchamber: { lead: { at: Date.now() } } });
  const other = await create('Unrelated caller');
  const call = async (session, action, parameters = {}) => {
    const text = token();
    const entry = { action, parameters };
    calls.set(text, entry);
    try {
      await api(`/api/session/${session}/prompt`, { text });
      for (let i = 0; i < 200; i++) {
        assert.ok(!entry.missing, `Missing registered ${action}`);
        if (entry.result && !(await api('/api/session/active')).data[session]) {
          return JSON.parse(entry.result);
        }
        await delay(100);
      }
      assert.fail(`No completed ${action} result from managed Core`);
    } finally { calls.delete(text); }
  };
  const send = async () => {
    const prompt = token();
    assert.equal((await call(lead, 'session.send', { sessionId: other, prompt })).ok, true);
    for (let i = 0; i < 200 && (await api('/api/session/active')).data[other]; i++) await delay(100);
    assert.ok(!(await api('/api/session/active')).data[other]);
    const sent = (await api(`/api/session/${other}/message`)).data.filter(row => row.text === prompt);
    assert.equal(sent.length, 1);
    assert.equal(sent[0].metadata.openchamber.promptedBy.sessionID, lead);
  };
  const denied = await call(other, 'lead.decisions');
  assert.equal(denied.ok, false);
  assert.match(denied.error.message, /This session cannot perform this action/);
  await send();
  await reload();
  assert.equal((await call(lead, 'squad.list')).ok, true);
  await send();
}

function alive(pid) {
  try { process.kill(pid, 0); return true; } catch (error) {
    if (error.code !== 'ESRCH') throw error;
    return false;
  }
}

async function withCleanup(run, cleanup) {
  const failures = [];
  let result;
  try { result = await run(); } catch (error) { failures.push(error); }
  try { await cleanup(); } catch (error) { failures.push(error); }
  if (failures.length > 1) throw new AggregateError(failures, 'Windows check and cleanup both failed');
  if (failures.length) throw failures[0];
  return result;
}

async function exercise(previousToken, enterprise = false, identityOnly) {
  const secret = token();
  const profileEnv = { ...env, OPENCHAMBER_LOCAL_TOKEN: secret, ...identityOnly };
  if (enterprise) Object.assign(profileEnv, { OPENCHAMBER_ENTERPRISE_MODE: '1', OPENCHAMBER_RELAY_URL: '' });
  const child = spawn(binary, args, {
    ...options, env: profileEnv, stdio: ['ignore', 'ignore', 'pipe'],
  });
  const exit = once(child, 'close');
  const deadline = setTimeout(() => child.kill(), 180000);
  let tree = [];
  return withCleanup(async () => {
    const lines = createInterface({ input: child.stderr });
    let base;
    for await (const line of lines) {
      base = line.match(/Listening on (http:\/\/127\.0\.0\.1:\d+)/)?.[1];
      if (base) break;
    }
    assert.ok(base, 'Server exited before listening');
    const request = (path, auth, method = 'GET', body) => fetch(base + path, {
      headers: { ...(auth && { authorization: `Bearer ${auth}` }), 'content-type': 'application/json' },
      method, body, redirect: 'error', signal: AbortSignal.timeout(path === '/api/config/reload' ? 45000 : 10000),
    });
    let health = await (await request('/health')).json();
    assert.match(health.runtime, /^(desktop|web)$/);
    // OpenCode starts after the server already takes requests.
    for (let i = 0; i < 300 && !health.isOpenCodeReady; i += 1) {
      await new Promise((resolve) => setTimeout(resolve, 100));
      health = await (await request('/health')).json();
    }
    assert.equal(health.isOpenCodeReady, true);
    const first = descendants(child.pid);
    tree = first.pids;
    if (enterprise) {
      const blocked = await request('/api/openchamber/share-pages/walkthrough', secret, 'POST',
        JSON.stringify({ action: 'read', scope: 'pin' }));
      assert.equal(blocked.status, 403);
      assert.equal((await blocked.json()).code, 'enterprise_mode');
      const config = await request('/api/openchamber/received-pages/config', secret);
      assert.equal((await config.json()).available, false);
      return;
    }
    const serverId = await invitePeer(request, secret);
    assert.equal(serverId, health.serverId);
    if (identityOnly) return serverId;
    if (previousToken) assert.equal(serverId, previousToken.serverId);
    const { signingKey } = JSON.parse(readFileSync(join(profile, 'relay-identity.json')));
    const publicKey = JSON.stringify(signingKey.publicJwk, ['crv', 'kty', 'x', 'y']);
    assert.equal(serverId, createHash('sha256').update(publicKey).digest('base64url'));
    const route = '/api/session-warming';
    const denied = await request(route, previousToken?.secret);
    assert.equal(denied.status, 401);
    await denied.body.cancel();
    let session = previousToken?.session;
    if (!session) {
      refused(profile, /Another server already uses/);
      const created = await request('/api/session', secret, 'POST', JSON.stringify({
        title: 'Windows restart check', location: { directory: project.replaceAll('\\', '/') },
      }));
      assert.equal(created.status, 200);
      session = (await created.json()).data.id;
      assert.match(session, /^ses_[\w-]+$/);
      const saved = await request(`${route}/duration`, secret, 'PUT', JSON.stringify({ scope: 'session', minutes: 180 }));
      assert.equal(saved.status, 200);
      assert.equal((await saved.json()).minutes, 180);
      const api = async (path, body) => {
        const reply = await request(path, secret, body ? 'POST' : 'GET', JSON.stringify(body));
        assert.equal(reply.status, 200, path);
        return reply.json();
      };
      await toolsCheck(api, async () => {
        assert.equal((await api('/api/config/reload', {})).success, true);
        const next = descendants(child.pid);
        tree.push(...next.pids);
        assert.notEqual(next.core, first.core);
        assert.equal(alive(first.core), false);
      });
    }
    const restored = await request(`/api/session/${session}`, secret);
    assert.equal(restored.status, 200);
    assert.equal((await restored.json()).data.title, 'Windows restart check');
    const current = await request(route, secret);
    assert.equal(current.status, 200);
    assert.equal((await current.json()).minutes, 180);
    const projectKey = createHash('sha256').update(project.replaceAll('\\', '/')).digest('hex').slice(0, 16);
    const warming = join(profile, `session-warming.${projectKey}.json`);
    assert.equal(JSON.parse(readFileSync(warming, 'utf8')).minutes, 180);
    const peers = await checkPeers(request, secret, previousToken?.peers);
    const received = await pagesCheck(request, secret, previousToken?.received);
    return { secret, session, received, peers, serverId };
  }, async () => {
    clearTimeout(deadline);
    child.kill();
    await exit;
    for (let i = 0; i < 100 && tree.some(alive); i++) await delay(100);
    assert.deepEqual(tree.filter(alive), [], 'Managed processes survived the launcher');
  });
}

await withCleanup(async () => {
  for (const dir of [project, env.TEMP, env.APPDATA, env.LOCALAPPDATA]) mkdirSync(dir);
  model.listen(0, '127.0.0.1');
  await once(model, 'listening');
  env.OPENCHAMBER_RELAY_URL = `ws://127.0.0.1:${model.address().port}/ws`;
  writeFileSync(join(project, 'opencode.json'), JSON.stringify({
    model: 'fixture/local', providers: { fixture: {
      name: 'Fixture', package: 'aisdk:@ai-sdk/openai-compatible',
      settings: { baseURL: `http://127.0.0.1:${model.address().port}/v1`, apiKey: 'fixture' },
      models: { local: { modelID: 'local', name: 'Local' } },
    } },
  }));
  const first = await exercise();
  await exercise(first);
  const second = { OPENCHAMBER_DATA_DIR: join(home, 'another profile') };
  assert.notEqual(await exercise(undefined, false, second), first.serverId);
  const explicit = randomBytes(32).toString('base64url');
  assert.equal(await exercise(undefined, false, { ...second, OPENCHAMBER_LOCAL_SERVER_ID: explicit }), explicit);
  await exercise(undefined, true);
  const alias = join(home, 'alias');
  symlinkSync(profile, alias, 'junction');
  refused(alias.replaceAll('\\', '/'), /is a link/);
  const shared = join(home, 'shared');
  mkdirSync(shared);
  execFileSync('icacls.exe', [shared, '/grant', '*S-1-1-0:(R)'], { windowsHide: true });
  refused(shared, /Only you, SYSTEM and Administrators/);
}, async () => {
  model.close();
  model.closeAllConnections();
  // Node's asynchronous remover handles Windows read-only files and reports the failing leaf.
  await rm(home, { recursive: true, force: true, maxRetries: 5 });
});
console.log(`Windows ${target}: hub pairing, restart and revocation, Pages, signed public and PIN walkthroughs, session.send, caller refusal, Core reload, Squad, bearer rotation, lock, junction, ACL and job cleanup passed`);
