import './profile-guard.mjs';
import assert from 'node:assert/strict';
import { spawn } from 'node:child_process';
import { randomBytes } from 'node:crypto';
import { once } from 'node:events';
import { mkdtempSync, readFileSync, rmSync, writeFileSync } from 'node:fs';
import { createServer } from 'node:http';
import { createInterface } from 'node:readline';

const root = mkdtempSync('/tmp/opencode/oc-routing-');
const profile = mkdtempSync('/tmp/opencode/oc-profile-');
const token = randomBytes(32).toString('hex');
const auth = `Basic ${randomBytes(32).toString('base64')}`;
const calls: string[] = [];
const recipients: string[] = [];
const selected = new Map<string, string>();
const closed = new Set<string>();
const upstream = createServer(async (req, res) => {
  const path = req.url!;
  assert.ok(req.headers.authorization === auth, 'Unexpected upstream authorization');
  assert.ok(req.headers.cookie === undefined, 'Cookie forwarded upstream');
  assert.equal(req.headers['x-opencode-directory'], encodeURIComponent(root));
  calls.push(path);
  res.setHeader('content-type', 'application/json');
  if (path === '/api/session/ses_old' || path === '/api/session?limit=3') {
    const old = { id: 'ses_old', time: { idle: 42 } };
    const data = path.endsWith('old') ? old : [old, { id: 'ses_new', time: { idle: 8000000000000 } }];
    return res.end(JSON.stringify({ data, cursor: 'next' }));
  }
  if (path === '/api/session/ses_plain') {
    res.setHeader('etag', '"unmodified"');
    res.end('{"data":' + ' '.repeat(16777216) + '{}}');
    return;
  }
  if (path.startsWith('/api/session?')) {
    res.on('close', () => closed.add(path));
    if (path.endsWith('idle')) res.write('{"data":[');
    if (path.endsWith('total')) {
      const interval = setInterval(() => res.write(' '), 1000);
      res.on('close', () => clearInterval(interval));
    }
    return;
  }
  let raw = '';
  for await (const chunk of req) raw += chunk;
  const id = path.split('/')[3];
  if (path.endsWith('/model')) {
    const model = JSON.parse(raw).model;
    if (model.id === 'broken') {
      res.writeHead(409);
      res.end('{}');
      return;
    }
    selected.set(id, `${model.providerID}/${model.id}`);
    res.writeHead(204);
  } else {
    recipients.push(`${id}:${selected.get(id)}`);
  }
  res.end('{}');
});
upstream.listen(0, '127.0.0.1');
await once(upstream, 'listening');
const addr = upstream.address();
assert.ok(addr && typeof addr !== 'string');
const child = spawn(process.argv[2], [], { env: {
  HOME: root, OPENCHAMBER_LOCAL_DIRECTORY: root, OPENCHAMBER_LOCAL_TOKEN: token,
  OPENCHAMBER_LOCAL_PROFILE: profile, OPENCHAMBER_LOCAL_OPENCODE_PORT: String(addr.port),
  OPENCHAMBER_LOCAL_OPENCODE_AUTHORIZATION: auth, OPENCHAMBER_LOCAL_DISPOSABLE_OPENCODE: '1',
} });
const exit = once(child, 'exit');
try {
  const { value } = await createInterface({ input: child.stderr })[Symbol.asyncIterator]().next();
  const base = /^Listening on (http:\/\/127\.0\.0\.1:\d+)$/.exec(value)?.[1];
  assert.ok(base, value);
  type SessionRequest = { model: { providerID: string; id: string } }
    | { id: string; text: string } | { command: string } | { answer: Record<string, string> };
  const request = (path: string, body?: SessionRequest) => fetch(base + '/api/session' + path, {
    headers: { Authorization: `Bearer ${token}`, 'Content-Type': 'application/json' },
    method: body ? 'POST' : 'GET', body: JSON.stringify(body), signal: AbortSignal.timeout(14000),
  });
  const choose = (session: string, id: string) => request(`/${session}/model`, { model: { providerID: id === 'auto' ? 'openchamber' : 'fixture', id } });
  const configure = (modelID?: string) => writeFileSync(`${profile}/routing.json`, JSON.stringify({
    version: 1, enabled: false, fallback: modelID ? { model: { providerID: 'fixture', modelID } } : undefined,
  }));
  assert.equal((await choose('ses_a', 'manual')).status, 204);
  assert.equal((await choose('ses_b', 'other')).status, 204);
  assert.equal((await choose('ses_a', 'auto')).status, 204);
  const prompt = { id: 'msg_1', text: 'fixture' };
  for (const [route, body] of [['prompt', prompt], ['command', { command: 'fixture' }], ['form/f1/reply', { answer: {} }]] as const) {
    configure('fallback');
    calls.length = 0;
    assert.equal((await request(`/ses_a/${route}`, body)).status, 200);
    assert.deepEqual(calls, ['/api/session/ses_a/model', `/api/session/ses_a/${route}`]);
    assert.equal(recipients.pop(), 'ses_a:fixture/fallback');
    configure();
    calls.length = 0;
    assert.equal((await request(`/ses_a/${route}`, body)).status, 400);
    assert.equal(calls.length, 0);
  }
  configure('broken');
  assert.equal((await request('/ses_a/prompt', prompt)).status, 409);
  assert.equal(recipients.length, 0);
  assert.equal((await request('/ses_b/prompt', prompt)).status, 200);
  assert.equal(recipients.pop(), 'ses_b:fixture/other');
  assert.equal((await choose('ses_a', 'manual')).status, 204);
  assert.equal((await request('/ses_a/prompt', prompt)).status, 200);
  assert.equal(recipients.pop(), 'ses_a:fixture/manual');
  assert.ok(JSON.parse(readFileSync(`${profile}/sessions-unread.json`, 'utf8')).since > 42);
  const detail = await (await request('/ses_old')).json();
  assert.equal(detail.data.time.viewed, 42);
  const list = await (await request('?limit=3')).json();
  assert.equal(list.cursor, 'next');
  assert.equal(list.data[0].time.viewed, 42);
  assert.equal(list.data[1].time.viewed, undefined);
  const plain = await request('/ses_plain');
  assert.equal(plain.headers.get('etag'), '"unmodified"');
  assert.equal((await plain.arrayBuffer()).byteLength, 16777216 + 11);
  await Promise.all(['headers', 'idle', 'total'].map(async kind => {
    const start = performance.now();
    const response = await request(`?search=${kind}`).catch(() => null);
    assert.ok(!response || !response.ok);
    const ms = performance.now() - start;
    const limit = kind === 'total' ? 10000 : 5000;
    assert.ok(ms >= limit - 300 && ms < limit + 2000, `${kind}: ${ms}`);
    console.log(`${kind}: ${Math.round(ms)} ms`);
  }));
  const closing = performance.now();
  while (closed.size < 3 && performance.now() - closing < 1000) await new Promise(resolve => setTimeout(resolve, 1));
  assert.equal(closed.size, 3);
  console.log('Auto fallback, refusal, failed switch, manual, session isolation and GET deadlines');
} finally {
  child.kill('SIGTERM');
  await exit;
  upstream.closeAllConnections();
  upstream.close();
  rmSync(root, { recursive: true, force: true });
  rmSync(profile, { recursive: true, force: true });
}
