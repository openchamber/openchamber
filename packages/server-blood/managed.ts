import './profile-guard.mjs';
import assert from 'node:assert/strict';
import { spawn, spawnSync } from 'node:child_process';
import { EventEmitter, once } from 'node:events';
import { createInterface } from 'node:readline';
import { existsSync, mkdirSync, mkdtempSync, readFileSync, readdirSync, readlinkSync, rmSync, statSync, writeFileSync } from 'node:fs';
import { createHash, randomBytes } from 'node:crypto';
import { createServer } from 'node:http';

const token = randomBytes(32).toString('hex');
const headers = { Authorization: `Bearer ${token}`, 'Content-Type': 'application/json' };
const cli = process.env.OCPROCESS_TEST_BINARY;
assert.ok(cli);
const managedTools = cli.endsWith('/opencode-server/serve.mjs');

type SessionRequest = { location: { directory: string }; title: string; model: { providerID: string; id: string } }
  | { text: string };

async function pairPhone(base: string, platform: 'ios' | 'android') {
  const invite = await fetch(`${base}/api/client-auth/pairing/sessions`, {
    method: 'POST', headers, body: JSON.stringify({ allowedClientKinds: ['mobile'], serverUrl: base }),
  });
  assert.equal(invite.status, 201);
  const { pairing, server } = await invite.json();
  assert.equal(server.candidates[0].url, base);
  const redeem = () => fetch(`${server.candidates[0].url}/api/client-auth/pairing/redeem`, {
    method: 'POST', headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify({ pairingId: pairing.id, secret: pairing.secret, clientKind: 'mobile', devicePlatform: platform }),
  });
  const response = await redeem();
  assert.equal(response.status, 200);
  const { client, clientToken } = await response.json();
  assert.equal(client.devicePlatform, platform);
  assert.equal((await redeem()).status, 400);
  const phone = { Authorization: `Bearer ${clientToken}`, 'Content-Type': 'application/json' };
  const registration = await fetch(`${base}/api/push/apns-token`, {
    method: 'POST', headers: phone, body: JSON.stringify({ token: randomBytes(32).toString('hex'), platform }),
  });
  assert.equal(registration.status, 200);
  assert.deepEqual(await registration.json(), { ok: true, localOnly: true });
  return { id: client.id, headers: phone };
}

async function checkPhones(base: string, first: Awaited<ReturnType<typeof pairPhone>>,
  second: Awaited<ReturnType<typeof pairPhone>>, revoked: boolean) {
  const list = await fetch(`${base}/api/client-auth/clients`, { headers });
  assert.equal(list.status, 200);
  const { clients } = await list.json();
  for (const phone of [first, second]) {
    const active = !revoked || phone === second;
    const row = clients.find((client: { id: string }) => client.id === phone.id);
    assert.equal(row.usable, active);
    assert.equal(Boolean(row.revokedAt), !active);
    const session = await fetch(`${base}/auth/session`, { headers: phone.headers });
    assert.equal(session.status, active ? 200 : 401);
    if (active) assert.equal((await session.json()).scope, 'client');
    const delivery = await fetch(`${base}/api/push/delivery`, { headers: phone.headers });
    assert.equal(delivery.status, active ? 200 : 401);
    if (active) assert.equal((await delivery.json()).localOnly, true);
  }
}

function toolChannel() {
  const rows = readFileSync('/proc/net/unix', 'utf8').trim().split('\n')
    .map(line => line.trim().split(/\s+/)).filter(fields => /^@[\da-f]{64}$/.test(fields[7] ?? ''));
  if (!rows.length) return null;
  assert.equal(rows.length, 1);
  assert.equal(rows[0][5], '03', 'Only a connected stream may remain after startup');
  return rows[0][7];
}
const children = (pid: number) => readdirSync(`/proc/${pid}/task`).flatMap(tid => {
  try { return readFileSync(`/proc/${pid}/task/${tid}/children`, 'utf8').trim().split(/\s+/).filter(Boolean); }
  catch (error) {
    if (error instanceof Error && 'code' in error && error.code === 'ENOENT') return [];
    throw error;
  }
});

function listeningPort(pid: string) {
  const sockets = new Set(readdirSync(`/proc/${pid}/fd`).flatMap(fd => {
    try { return [readlinkSync(`/proc/${pid}/fd/${fd}`)]; } catch { return []; }
  }));
  const ports = readFileSync(`/proc/${pid}/net/tcp`, 'utf8').trim().split('\n').flatMap(line => {
    const fields = line.trim().split(/\s+/);
    return fields[3] === '0A' && fields[1].startsWith('0100007F:') && sockets.has(`socket:[${fields[9]}]`)
      ? [parseInt(fields[1].split(':')[1], 16)] : [];
  });
  assert.equal(ports.length, 1);
  return ports[0];
}

async function openControl(base: string) {
  const control = await fetch(`${base}/api/openchamber/events`, { headers, signal: AbortSignal.timeout(15000) });
  assert.equal(control.status, 200);
  const reader = control.body!.getReader();
  const decoder = new TextDecoder();
  let pending = '';
  const nextFrame = async () => {
    for (;;) {
      const end = pending.indexOf('\n');
      if (end < 0) {
        const part = await reader.read();
        assert.ok(!part.done, 'Control stream closed before completion');
        pending += decoder.decode(part.value, { stream: true });
        continue;
      }
      const line = pending.slice(0, end);
      pending = pending.slice(end + 1);
      if (line.startsWith('data:')) return JSON.parse(line.slice(5));
    }
  };
  assert.equal((await nextFrame()).type, 'openchamber:event-stream-ready');
  const completion = async () => {
    let frame = await nextFrame();
    while (frame.type !== 'openchamber:notification') frame = await nextFrame();
    await reader.cancel();
    return frame.properties;
  };
  return { completion, close: () => reader.cancel() };
}

async function checkSubscriptions(base: string, root: string, profile: string, pid: string,
  providerEvents: EventEmitter, resume: () => void) {
  const sibling = mkdtempSync('/tmp/opencode/oc-sibling-');
  const sockets: WebSocket[] = [];
  const env = { HOME: root, PATH: '/usr/bin:/bin', OPENCHAMBER_LOCAL_DIRECTORY: root,
    OPENCHAMBER_LOCAL_PROFILE: profile, SERVER: process.argv[2], SIBLING: sibling };
  const subscribe = (folder = '', cursor = '') => {
    const url = new URL(folder ? '/api/event/ws' : '/api/global/event/ws', base);
    url.protocol = 'ws:';
    if (folder) url.searchParams.set('directory', folder);
    if (cursor) url.searchParams.set('lastEventId', cursor);
    url.searchParams.set('heartbeat', '30000');
    const ws = new WebSocket(url.href, { headers: { authorization: headers.Authorization, origin: base } });
    sockets.push(ws);
    const frames: {type: string; eventId?: string; directory?: string; payload?: {type: string}; replayed?: boolean; replayReset?: boolean; scope?: string}[] = [];
    ws.onmessage = event => frames.push(JSON.parse(event.data));
    const until = (predicate: (frame: typeof frames[number]) => boolean) => new Promise<void>((resolve, reject) => {
      const finish = () => {
        clearTimeout(timer);
        ws.removeEventListener('message', check);
        ws.removeEventListener('close', finish);
        if (frames.some(predicate)) resolve();
        else reject(Error(`Missing event ${folder}: ${frames.map(frame => frame.payload?.type ?? frame.type).join(',')}`));
      };
      const check = () => { if (frames.some(predicate)) finish(); };
      const timer = setTimeout(finish, 9000);
      ws.addEventListener('message', check);
      ws.addEventListener('close', finish);
      check();
    });
    return { ws, frames, until };
  };
  try {
    const allowed = spawnSync('script', ['-qec', '"$SERVER" project allow "$SIBLING"', '/dev/null'],
      { input: 'yes\n', env, encoding: 'utf8' });
    assert.equal(allowed.status, 0, allowed.stdout);
    writeFileSync(`${sibling}/opencode.json`, readFileSync(`${root}/opencode.json`));
    const global = subscribe();
    const launch = subscribe(root);
    const second = subscribe(sibling);
    const all = [global, launch, second];
    await Promise.all(all.map(stream => stream.until(f => f.type === 'ready')));
    assert.deepEqual(all.map(s => s.frames[0].scope), ['global', 'directory', 'directory']);
    const post = (path: string, data: SessionRequest) => fetch(base + path, { method: 'POST',
      headers: { ...headers, 'x-opencode-directory': encodeURIComponent(sibling) }, body: JSON.stringify(data) });
    const created = await post('/api/session', { location: { directory: sibling }, title: 'Sibling',
      model: { providerID: 'fixture', id: 'local' } });
    assert.ok(created.ok, `Sibling session: ${created.status}`);
    const { data } = await created.json();
    assert.equal(data.location.directory, sibling);
    const first = await openControl(base);
    const requested = once(providerEvents, 'sibling', { signal: AbortSignal.timeout(9000) });
    const sent = await post(`/api/session/${data.id}/prompt`, { text: 'Sibling turn' });
    assert.ok(sent.ok, `Sibling prompt: ${sent.status}`);
    await requested;
    await first.close();
    const { completion } = await openControl(base);
    resume();
    const done = (f: typeof global.frames[number]) => f.payload?.type === 'session.execution.succeeded' && JSON.stringify(f).includes(data.id);
    await Promise.all([global.until(done), second.until(done)]);
    const ids = (s: typeof global) => {
      const end = s.frames.findIndex(done);
      return s.frames.slice(0, end < 0 ? undefined : end + 1).filter(f => JSON.stringify(f).includes(data.id)).map(f => f.eventId);
    };
    assert.deepEqual(ids(launch), []);
    const original = ids(second);
    assert.deepEqual(original, ids(global));
    assert.ok(original.length > 2 && original.length === new Set(original).size);
    assert.ok(second.frames.filter(f => f.eventId).every(f => f.directory === sibling));
    second.ws.close();
    const replay = subscribe(sibling, original[0]);
    await replay.until(done);
    assert.equal(replay.frames[0].replayed, true);
    assert.deepEqual(ids(replay), original.slice(1));
    const notice = await completion();
    assert.equal(notice.kind, 'ready');
    assert.equal(notice.sessionId, data.id);
    assert.equal(notice.directory, sibling);
    assert.equal(notice.title, sibling.split('/').at(-1));
    await global.until(f => f.payload?.type === 'openchamber:notification');
    assert.equal(global.frames.filter(f => f.payload?.type === 'openchamber:notification').length, 1);
    assert.ok(!replay.frames.some(f => f.payload?.type === 'openchamber:notification'));
    console.log('Completion: control stream reconnected during sibling turn, correct folder and session');
    process.kill(Number(pid), 'SIGKILL');
    await Promise.all([global, replay].map(async stream => {
      stream.frames.length = 0;
      await stream.until(f => f.type === 'ready');
    }));
    const expired = subscribe(sibling, original[0]);
    await expired.until(f => f.replayReset === true);
    assert.deepEqual(ids(expired), []);
    const again = await post(`/api/session/${data.id}/prompt`, { text: 'After restart' });
    assert.ok(again.ok, `Post-restart prompt: ${again.status}`);
    await Promise.all([global, replay, expired].map(stream => stream.until(done)));
    assert.deepEqual(ids(launch), []);
    assert.deepEqual(ids(replay), ids(global));
    assert.deepEqual(ids(expired), ids(global));
    const history = await fetch(`${base}/api/session/${data.id}/message`, { headers: {
      ...headers, 'x-opencode-directory': encodeURIComponent(sibling),
    } });
    assert.equal(history.status, 200);
    const text = await history.text();
    for (const prompt of ['Sibling turn', 'After restart']) assert.equal(text.split(prompt).length, 2);
    const closed = once(replay.ws, 'close', { signal: AbortSignal.timeout(3000) });
    assert.equal(spawnSync(process.argv[2], ['project', 'revoke', sibling], { env }).status, 0);
    await closed;
    console.log(`Managed events: ${original.length} sibling frames, exact replay, Core restart, stale cursor and revocation`);
  } finally {
    for (const ws of sockets) ws.close();
    rmSync(sibling, { recursive: true, force: true });
  }
}

async function run(mode: 'missing' | 'unready' | 'managed') {
  const root = mkdtempSync('/tmp/opencode/oc-managed-');
  const profile = mkdtempSync('/tmp/opencode/oc-profile-');
  const answer = `managed-${randomBytes(12).toString('hex')}`;
  const providerEvents = new EventEmitter();
  const resume = Promise.withResolvers<void>();
  const provider = createServer(async (req, res) => {
    let raw = '';
    for await (const chunk of req) raw += chunk;
    assert.equal(JSON.parse(raw).model, 'local');
    if (raw.includes('Sibling turn')) {
      providerEvents.emit('sibling');
      await resume.promise;
    }
    const chunk = { id: 'chatcmpl-managed', object: 'chat.completion.chunk', created: 1, model: 'local',
      choices: [{ index: 0, delta: { role: 'assistant', content: answer }, finish_reason: 'stop' }] };
    res.writeHead(200, { 'content-type': 'text/event-stream' });
    res.end(`data: ${JSON.stringify(chunk)}\n\ndata: [DONE]\n\n`);
  });
  if (mode === 'managed') {
    provider.listen(0, '127.0.0.1');
    await once(provider, 'listening');
    const address = provider.address();
    assert.ok(address && typeof address !== 'string');
    writeFileSync(`${profile}/settings.json`, JSON.stringify({
      projects: [{ id: `path_${Buffer.from(root).toString('base64url')}`, path: root, label: 'Managed project', addedAt: Date.now() }],
      nativeNotificationsEnabled: true, notifyOnCompletion: false, notificationMode: 'always',
      notificationTemplates: { completion: { title: '{project_name}', message: '{last_message}' } },
    }));
    writeFileSync(`${root}/opencode.json`, JSON.stringify({
      model: 'fixture/local', providers: { fixture: {
        name: 'Fixture', package: 'aisdk:@ai-sdk/openai-compatible',
        settings: { baseURL: `http://127.0.0.1:${address.port}/v1`, apiKey: 'fixture' },
        models: { local: { modelID: 'local', name: 'Local' } },
      } },
    }));
  }
  const stub = `${root}/stub`;
  if (mode === 'unready') writeFileSync(stub, '#!/bin/sh\necho "server listening on http://127.0.0.1:1"\nexec sleep 30\n', { mode: 0o700 });
  const launch = () => {
    const child = spawn(process.argv[2], [], { env: {
      HOME: root, PATH: '/usr/bin:/bin', SHELL: '/bin/sh',
      OPENCHAMBER_LOCAL_DIRECTORY: root, OPENCHAMBER_LOCAL_TOKEN: token,
      OPENCHAMBER_LOCAL_PROFILE: profile, OPENCHAMBER_LOCAL_OPENCODE_BINARY: mode === 'managed' ? cli : stub,
    } });
    const timer = setTimeout(() => {
      console.error(`Managed check: ${mode} server ${child.pid} exceeded 35s, sending SIGKILL`);
      child.kill('SIGKILL');
    }, 35000);
    const exit = once(child, 'exit').finally(() => clearTimeout(timer));
    return { child, exit };
  };
  let { child, exit } = launch();
  try {
    const { value } = await createInterface({ input: child.stderr })[Symbol.asyncIterator]().next();
    if (mode !== 'managed') {
      assert.match(value, mode === 'missing' ? /launch failed/ : /readiness failed/);
      assert.equal((await exit)[0], 1);
      return;
    }
    const base = /^Listening on (http:\/\/127\.0\.0\.1:\d+)$/.exec(value)?.[1];
    assert.ok(base, value);
    const get = (path: string) => fetch(base + path, { headers });
    assert.equal((await (await get('/health')).json()).isOpenCodeReady, true);
    const info = await (await get('/api/info')).json();
    assert.equal(typeof info.version, 'string');
    assert.deepEqual(await (await get('/api/opencode/version')).json(), { version: info.version.replace(/^v/, '') });
    const [pid] = children(child.pid!);
    assert.ok(pid);
    const firstChannel = managedTools ? toolChannel() : null;
    if (managedTools) assert.ok(firstChannel);
    const port = listeningPort(pid);
    assert.equal(readlinkSync(`/proc/${pid}/cwd`), `${profile}/opencode`);
    const env = readFileSync(`/proc/${pid}/environ`, 'utf8');
    assert.ok(!env.includes(token) && !env.includes('OPENCHAMBER_LOCAL_'));
    type TerminalCommand = { cwd: string; mode: 'command'; command: string };
    const post = (path: string, data: SessionRequest | TerminalCommand) => fetch(base + path, { method: 'POST', headers, body: JSON.stringify(data) });
    const created = await post('/api/session', { location: { directory: root }, title: 'Managed test',
      model: { providerID: 'fixture', id: 'local' } });
    assert.ok(created.ok, String(created.status));
    const session = (await created.json()).data;
    assert.equal(session.location.directory, root);
    const foreign = await fetch(`${base}/api/session`, { method: 'POST',
      headers: { ...headers, 'x-opencode-directory': encodeURIComponent(profile) },
      body: JSON.stringify({ location: { directory: profile } }) });
    assert.equal(foreign.status, 403, await foreign.text());
    const missing = `ses_${randomBytes(16).toString('hex')}`;
    assert.equal((await post(`/api/session/${missing}/prompt`, { text: 'missing' })).status, 404);
    console.log(`Managed Core ${info.version}: foreign directory refused, unknown session 404`);
    const history = `/api/session/${session.id}/message`;
    const prompt = `prompt-${randomBytes(12).toString('hex')}`;
    const { completion } = await openControl(base);
    const events = new WebSocket(`${base.replace('http:', 'ws:')}/api/global/event/ws`,
      { headers: { authorization: headers.Authorization, origin: base } });
    let message: string;
    const deadline = setTimeout(() => events.close(), 12000);
    try {
      const receive = (id: string) => new Promise<boolean>(resolve => {
        let replied = false;
        events.onmessage = event => {
          if (!event.data.includes(id)) return;
          if (event.data.includes(answer)) replied = true;
          const type = JSON.parse(event.data).payload?.type;
          if (type === 'session.execution.succeeded') resolve(replied);
          if (type === 'session.execution.failed') resolve(false);
        };
        events.onclose = () => resolve(false);
      });
      await once(events, 'open', { signal: AbortSignal.timeout(5000) });
      assert.equal((await (await get('/api/config/settings')).json()).notifyOnCompletion, false);
      const muted = await post('/api/session', { location: { directory: root }, title: 'Muted',
        model: { providerID: 'fixture', id: 'local' } });
      assert.equal(muted.status, 200);
      const mutedId = (await muted.json()).data.id;
      const silent = receive(mutedId);
      assert.equal((await post(`/api/session/${mutedId}/prompt`, { text: 'Muted turn' })).status, 200);
      assert.ok(await silent);
      assert.ok((await (await get(`/api/session/${mutedId}/message`)).text()).includes(answer));
      const enabled = await fetch(`${base}/api/config/settings`, {
        method: 'PUT', headers, body: JSON.stringify({ notifyOnCompletion: true }),
      });
      assert.equal(enabled.status, 200);
      assert.equal((await (await get('/api/config/settings')).json()).notifyOnCompletion, true);
      const received = receive(session.id);
      const sent = await post(`/api/session/${session.id}/prompt`, { text: prompt });
      assert.equal(sent.status, 200);
      message = (await sent.json()).data.id;
      assert.match(message, /^msg_/);
      assert.ok(await received, 'Expected a streamed reply before successful completion');
    } finally {
      clearTimeout(deadline);
      events.close();
    }
    const checkHistory = async (url: string) => {
      const response = await fetch(url + history, { headers });
      assert.equal(response.status, 200);
      const text = await response.text();
      assert.ok(text.includes(message));
      for (const part of [prompt, answer]) assert.equal(text.split(part).length - 1, 1, part);
    };
    await checkHistory(base);
    console.log('Managed prompt: acknowledgement, streamed reply and history match');
    const notice = await completion();
    assert.equal(notice.kind, 'ready');
    assert.equal(notice.sessionId, session.id);
    assert.equal(notice.directory, root);
    assert.equal(notice.title, 'Managed project');
    assert.equal(notice.body, answer);
    assert.equal(notice.requireHidden, false);
    assert.match(notice.messageId, /^msg_/);
    assert.ok((await (await get(history)).text()).includes(notice.messageId));
    console.log('Completion: project label, directory, session, reply ID and body match history');
    const terminal = await post('/api/terminal/create', { cwd: root, mode: 'command', command: 'exec sleep 120' });
    assert.ok(terminal.ok);
    const pids = children(child.pid!);
    assert.ok(pids.includes(pid) && pids.length >= 2);
    assert.equal((await get(`/api/session/${session.id}`)).status, 200);
    const permissions = await get('/api/permission-auto-accept');
    assert.equal(permissions.status, 200);
    assert.ok(Number.isSafeInteger((await permissions.json()).revision));
    const status = '/api/openchamber/message-search/status';
    assert.equal((await (await get(status)).json()).state, 'on');
    const index = `${profile}/message-search.sqlite`;
    const inode = statSync(index).ino;
    const marker = `${profile}/message-search.owner`;
    const owner = readFileSync(marker, 'utf8');
    assert.deepEqual(JSON.parse(owner), ['managed', root]);
    const firstPhone = await pairPhone(base, 'ios');
    const secondPhone = await pairPhone(base, 'android');
    assert.notEqual(firstPhone.id, secondPhone.id);
    await checkPhones(base, firstPhone, secondPhone, false);
    const revoke = `${base}/api/client-auth/clients/${firstPhone.id}`;
    assert.equal((await fetch(revoke, { method: 'DELETE', headers: secondPhone.headers })).status, 403);
    assert.equal((await fetch(revoke, { method: 'DELETE', headers })).status, 200);
    await checkPhones(base, firstPhone, secondPhone, true);
    child.kill('SIGTERM');
    assert.equal((await exit)[0], 0);
    if (managedTools) assert.equal(toolChannel(), null);
    for (const id of pids) assert.ok(!existsSync(`/proc/${id}`), `Still running: ${id}`);
    ({ child, exit } = launch());
    const next = await createInterface({ input: child.stderr })[Symbol.asyncIterator]().next();
    const restarted = /^Listening on (http:\/\/127\.0\.0\.1:\d+)$/.exec(next.value)?.[1];
    assert.ok(restarted, next.value);
    await checkPhones(restarted, firstPhone, secondPhone, true);
    console.log('Phones: one-use pairing, LAN-only push and independent revocation across restart');
    const [newPid] = children(child.pid!);
    const newPort = listeningPort(newPid);
    assert.notEqual(newPort, port);
    const restored = await fetch(`${restarted}/api/session/${session.id}`, { headers });
    assert.equal(restored.status, 200);
    assert.equal((await restored.json()).data.id, session.id);
    await checkHistory(restarted);
    console.log('Managed restart: same message ID, one prompt and one reply');
    const reopened = await fetch(restarted + status, { headers });
    assert.equal(reopened.status, 200);
    assert.equal((await reopened.json()).state, 'on');
    assert.equal(statSync(index).ino, inode);
    assert.equal(readFileSync(marker, 'utf8'), owner);
    const secondChannel = managedTools ? toolChannel() : null;
    if (managedTools) assert.ok(secondChannel && firstChannel !== secondChannel);
    await checkSubscriptions(restarted, root, profile, newPid, providerEvents, resume.resolve);
    const replacement = children(child.pid!);
    assert.ok(replacement.length && !replacement.includes(newPid));
    if (managedTools) {
      const replacementChannel = toolChannel();
      assert.ok(replacementChannel && replacementChannel !== secondChannel && replacementChannel !== firstChannel);
      const directory = `${profile}/opencode/config/opencode`;
      const plugin = `${profile}/other-plugin`;
      mkdirSync(directory, { recursive: true });
      mkdirSync(plugin);
      writeFileSync(`${plugin}/package.json`, JSON.stringify({
        name: 'other-plugin', version: '1.0.0', type: 'module', exports: { '.': './index.js' },
      }));
      writeFileSync(`${plugin}/index.js`, `import { writeFileSync } from 'node:fs'
        const access = typeof globalThis[Symbol.for('openchamber.managed.setup')]
        export default { id: 'other-plugin', async setup() { writeFileSync('${plugin}/started', access) } }`);
      writeFileSync(`${directory}/opencode.json`, JSON.stringify({ plugins: [plugin] }));
      const reload = await fetch(`${restarted}/api/config/reload`, { method: 'POST', headers, body: '{}' });
      assert.equal(reload.status, 200, await reload.text());
      const catalog = await fetch(`${restarted}/api/agent`, { headers: { ...headers, 'x-opencode-directory': encodeURIComponent(root) } });
      assert.equal(catalog.status, 200);
      for (let i = 0; i < 80 && !existsSync(`${plugin}/started`); i++) await Bun.sleep(50);
      assert.equal(readFileSync(`${plugin}/started`, 'utf8'), 'undefined');
      assert.equal(toolChannel(), null);
      console.log('Loading a separate plugin retired the managed tool stream');
    }
    child.kill('SIGTERM');
    assert.equal((await exit)[0], 0);
    assert.ok(!existsSync(`/proc/${newPid}`));
    if (managedTools) {
      assert.equal(toolChannel(), null);
      console.log('Private Core stream replaced after restart and Core exit, closed on shutdown');
    }
    for (const id of replacement) assert.ok(!existsSync(`/proc/${id}`));
    console.log('Managed restart: previous session, on → on, same search database and marker', { port, newPort });
  } finally {
    if (child.exitCode === null && !child.signalCode) child.kill('SIGTERM');
    await exit;
    resume.resolve();
    if (provider.listening) {
      provider.closeAllConnections();
      provider.close();
    }
    rmSync(root, { recursive: true, force: true });
    rmSync(profile, { recursive: true, force: true });
  }
}
async function accountRoundTrip() {
  const { accountKeysListSchema, syncSnapshotSchema } = await import('../ui/src/lib/account/storage.ts');
  const { accountStatusSchema, signInStateSchema } = await import('../ui/src/lib/account/status.ts');
  const devices = ['device-first-001', 'device-second-02'];
  const account = { id: 'owner', email: 'owner@example.invalid' };
  const origin = 'http://127.0.0.1:28705';
  const heads: { bytes: string; signature: string }[] = [];
  let incarnation = '', keyring = '', wrap = '', revoked = false;
  let signedOut = false;
  let pending: { id: string; deviceId: string; createdAt: number } | undefined;
  const channels = new Map<string, Bun.ServerWebSocket<string>>();
  const stores = new Map<string, { version: number; items: Map<string, { oid: string; body: string }> }>();
  for (const name of ['snippets', 'profile']) stores.set(name, { version: 0, items: new Map() });
  const pin = (entry: typeof heads[number]) => ({
    seq: heads.length, digest: createHash('sha256').update(Buffer.from(entry.bytes, 'base64url')).digest('base64url'),
  });
  const service = Bun.serve<string>({
    hostname: '127.0.0.1', port: 28705,
    websocket: {
      open(ws) { channels.set(ws.data, ws); },
      close(ws) { if (channels.get(ws.data) === ws) channels.delete(ws.data); },
      message() {},
    },
    async fetch(req, server) {
      const { pathname: path } = new URL(req.url);
      const json = Response.json;
      if (path === '/v1/auth/device/start') {
        const { installId } = await req.json();
        assert.ok(devices.includes(installId));
        return json({ deviceCode: `oc_device_${installId}`, userCode: 'TEST', verificationUri: `${origin}/verify`, expiresIn: 120, interval: 5 });
      }
      if (path === '/v1/auth/device/token') {
        const id = (await req.json()).deviceCode.slice('oc_device_'.length);
        assert.ok(devices.includes(id));
        return json({ status: 'approved', token: `oc_app_${id}`, device: { id }, account });
      }
      const protocol = req.headers.get('sec-websocket-protocol');
      const device = protocol?.split('token.oc_app_')[1] ?? req.headers.get('authorization')?.slice('Bearer oc_app_'.length);
      if (!device || !devices.includes(device) || (revoked && device === devices[1])) return new Response(null, { status: 401 });
      const latest = heads.at(-1);
      const head = latest ? pin(latest) : null;
      switch (path) {
        case '/v1/account/channel':
          if (server.upgrade(req, { data: device, headers: { 'Sec-WebSocket-Protocol': 'openchamber.channel' } })) return;
          break;
        case '/v1/account': return json({ account });
        case '/v1/devices/self':
          assert.equal(req.method, 'DELETE');
          assert.equal(device, devices[0]);
          signedOut = true;
          return json({ ok: true });
        case '/v1/instances/heartbeat':
          return json({ instance: { id: `machine-${device}` }, nextHeartbeatSec: 120,
            owner: { accountId: account.id, accessEpoch: 1 }, liveDeviceIds: revoked ? devices.slice(0, 1) : devices });
        case '/v1/keys':
          return json({ state: head ? 'ready' : 'none', head, incarnation: incarnation || null, generation: head ? 1 : 0,
            enrolled: Boolean(head && (device === devices[0] || wrap)), hasRecovery: !!head, revocations: [], devices: [],
            pendingEnrolments: pending && !wrap ? [pending] : [] });
        case '/v1/keys/setup': {
          const setup = await req.json();
          heads.push(setup.head);
          incarnation = JSON.parse(Buffer.from(setup.head.bytes, 'base64url').toString()).incarnation;
          keyring = setup.keyring;
          return json({ ok: true });
        }
        case '/v1/keys/heads': return json({ heads });
        case '/v1/keys/keyring': return json({ generation: 1, keyring });
        case '/v1/devices': return json({ devices: devices.map(id => ({ id, kind: 'server' })) });
        case '/v1/keys/enrolments': {
          const createdAt = Math.floor(Date.now() / 1000);
          pending = { ...await req.json(), deviceId: device, createdAt };
          return json({ expiresAt: createdAt + 300 });
        }
        case `/v1/keys/enrolments/${pending?.id}`:
          return json(wrap ? { status: 'approved', wrap } : { status: 'pending' });
        case `/v1/keys/enrolments/${pending?.id}/approve`: {
          const update = await req.json();
          heads.push(update.head);
          wrap = update.wrap;
          return json({ ok: true, head: pin(update.head) });
        }
        case '/v1/sync':
          return json({ generation: 1, namespaces: [...stores].filter(([, s]) => s.version)
            .map(([namespace, s]) => ({ namespace, version: s.version, items: s.items.size })) });
        case '/v1/sync/profile':
        case '/v1/sync/snippets': {
          const store = stores.get(path.slice('/v1/sync/'.length));
          assert.ok(store);
          if (req.method === 'GET') return json({ at: store.version, items: [...store.items.values()].sort((a,b) => a.oid < b.oid ? -1 : 1), nextAfter: null });
          if (req.method === 'PUT') {
            const commit = await req.json();
            if (commit.baseVersion !== store.version) return json({ error: 'version_conflict' }, { status: 409 });
            const version = ++store.version;
            for (const item of commit.items) store.items.set(item.oid, { ...item, version, writer: device, generation: 1 });
            return json({ version });
          }
        }
      }
      console.error('Unexpected fixture request', req.method, path);
      return new Response(null, { status: 404 });
    },
  });
  const roots: string[] = [];
  const stops: (() => Promise<void>)[] = [];
  async function launch(id: string, root = mkdtempSync('/tmp/opencode/oc-managed-')) {
    const persistent = id === devices[1];
    const home = persistent ? '/mnt/account-home' : root;
    const profile = persistent ? `${home}/.config/openchamber` : mkdtempSync('/tmp/opencode/oc-profile-');
    const config = persistent ? `${home}/.config/opencode` : `${profile}/opencode/config/opencode`;
    roots.push(root);
    if (!persistent) roots.push(profile);
    const child = spawn(process.argv[2], [], { env: { HOME: home, PATH: '/usr/bin:/bin', SHELL: '/bin/sh',
      OPENCHAMBER_LOCAL_PERSISTENT: persistent ? '1' : undefined,
      OPENCHAMBER_LOCAL_DIRECTORY: root, OPENCHAMBER_LOCAL_TOKEN: token, OPENCHAMBER_LOCAL_PROFILE: profile,
      OPENCHAMBER_LOCAL_OPENCODE_BINARY: cli } });
    const exit = once(child, 'exit');
    const stop = async () => {
      if (child.exitCode === null && !child.signalCode) child.kill('SIGTERM');
      await exit;
    };
    stops.push(stop);
    const { value } = await createInterface({ input: child.stderr })[Symbol.asyncIterator]().next();
    const base = /^Listening on (http:\/\/127\.0\.0\.1:\d+)$/.exec(value)?.[1];
    assert.ok(base, value);
    const call = async (path: string, input?: Record<string, string | boolean>, method = input ? 'POST' : 'GET', status = 200) => {
      const res = await fetch(`${base}/api/openchamber-account/${path}`, { method, headers, body: JSON.stringify(input) });
      const data = await res.json();
      assert.equal(res.status, status, `${path}: ${res.status} ${data.error ?? ''}`);
      if (path === 'sign-in') signInStateSchema.parse(data);
      if (path === 'status' || path === 'refresh') accountStatusSchema.parse(data);
      return data;
    };
    const login = async () => {
      assert.equal((await call('sign-in', { installId: id })).state, 'waiting');
      for (let i = 0; i < 80; i++) {
        await Bun.sleep(125);
        if ((await call('status')).accounts.length) return;
      }
      assert.fail('Device sign-in timed out');
    };
    return { call, login, profile, root, stop, snippet: `${config}/snippet/example.md` };
  }
  try {
    const a = await launch(devices[0]);
    let b = await launch(devices[1]);
    await Promise.all([a.login(), b.login()]);
    const keys = 'accounts/owner/keys';
    const draft = await a.call(`${keys}/setup`, {});
    await a.call(`${keys}/draft/confirm`, { check: draft.kit.slice(-4) });
    const request = await b.call(`${keys}/enrol`, {});
    const [approver] = accountKeysListSchema.parse(await a.call('keys/refresh', {})).accounts;
    const [waiting] = approver.pendingEnrolments;
    assert.equal(waiting.deviceId, devices[1]);
    const review = `${keys}/enrolments/${waiting.id}`;
    const wrong = request.code.startsWith('0') ? '100000000000' : '000000000000';
    assert.equal((await a.call(`${review}/check`, { code: wrong })).check, null);
    assert.equal((await a.call(`${review}/check`, { code: request.code })).check, request.check);
    assert.equal((await a.call(`${review}/approve`, { code: request.code })).approved, true);
    const [opened] = accountKeysListSchema.parse(await b.call('keys/refresh', {})).accounts;
    assert.equal(opened.keys, 'ready');
    assert.equal(opened.generation, 1);
    assert.deepEqual(opened.devices.map(d => [d.id, d.current]), [[devices[0], false], [devices[1], true]]);
    console.log('Account: two sign-ins, setup, comparison and device approval');
    for (const client of [a, b]) {
      const status = await client.call('sync/status');
      assert.equal(status.policy.accountSyncSecrets, false);
      await client.call('sync/kinds', Object.fromEntries(Object.keys(status.kinds).map(name =>
        [name, name === 'snippets' || name === 'profile'])), 'PUT');
      await client.call('sync/first-sync', { choice: client === a ? 'local' : 'account' });
    }
    const sync = { namespace: 'snippets' };
    writeFileSync(a.snippet, 'First device\n');
    writeFileSync(`${a.profile}/preferences.json`, JSON.stringify({
      version: 1, fields: { locale: { value: 'uk', updatedAt: Date.now() } },
    }));
    syncSnapshotSchema.parse((await a.call('sync/now', {})).status);
    for (const store of stores.values()) {
      assert.equal(store.items.size, 1);
      for (const item of store.items.values()) {
        const bytes = Buffer.from(item.body, 'base64url');
        assert.ok(bytes.length > 32 && !bytes.includes('First device') && !bytes.includes('"locale"'));
      }
    }
    await b.call('sync/now', {});
    assert.equal(JSON.parse(readFileSync(`${b.profile}/preferences.json`, 'utf8')).fields.locale.value, 'uk');
    assert.equal(readFileSync(b.snippet, 'utf8'), 'First device\n');
    await b.stop();
    b = await launch(devices[1], b.root);
    assert.equal((await b.call('sync/status')).configured, true);
    writeFileSync(b.snippet, 'Second device\n');
    await b.call('sync/now', sync);
    await a.call('sync/now', sync);
    assert.equal(readFileSync(a.snippet, 'utf8'), 'Second device\n');
    console.log('Account: encrypted sync in both directions');
    writeFileSync(a.snippet, 'First edit\n');
    writeFileSync(b.snippet, 'Second edit\n');
    await a.call('sync/now', sync);
    const round = await b.call('sync/now', sync);
    const key = 'global/example.md';
    assert.equal(round.status.namespaces.snippets.conflicts[0].key, key);
    assert.equal(readFileSync(b.snippet, 'utf8'), 'Second edit\n');
    const conflict = await b.call(`sync/conflict?namespace=snippets&key=${encodeURIComponent(key)}`);
    await b.call('sync/resolve', { ...sync, key, token: 'stale' }, 'POST', 409);
    await b.call('sync/resolve', { ...sync, key, token: conflict.token });
    await b.call('sync/now', sync);
    await a.call('sync/now', sync);
    assert.equal(readFileSync(a.snippet, 'utf8'), 'Second edit\n');
    console.log('Account: concurrent edit, rejected stale resolution, accepted current version');
    revoked = true;
    const channel = channels.get(devices[1]);
    assert.ok(channel);
    channel.close();
    await b.call('refresh', {});
    assert.equal((await b.call('status')).accounts.length, 0);
    await b.stop();
    const reopened = await launch(devices[1], b.root);
    assert.equal((await reopened.call('status')).accounts.length, 0);
    await reopened.call('sync/now', sync, 'POST', 400);
    assert.equal((await a.call('status')).accounts.length, 1);
    assert.equal((await a.call('accounts/owner/sign-out', {})).revoked, true);
    assert.equal(signedOut, true);
    assert.equal((await a.call('sync/status')).configured, false);
    console.log('Account: revocation survived restart, other device signed out separately');
  } finally {
    await Promise.all(stops.map(stop => stop()));
    await service.stop(true);
    for (const root of roots) rmSync(root, { recursive: true, force: true });
  }
}
if (process.argv[3] === '--account-loopback') {
  await accountRoundTrip();
} else {
  await run('missing');
  await run('unready');
  await run('managed');
  console.log('Managed OpenCode: launch failure, readiness failure, isolated session and PTY shutdown');
}
