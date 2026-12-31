import './profile-guard.mjs';
import assert from 'node:assert/strict';
import { spawn } from 'node:child_process';
import { randomUUID } from 'node:crypto';
import { once } from 'node:events';
import { existsSync, mkdirSync, mkdtempSync, readFileSync, renameSync, rmSync, writeFileSync } from 'node:fs';
import { createServer } from 'node:http';
import { networkInterfaces } from 'node:os';
import { createInterface } from 'node:readline';

assert.ok(Object.values(networkInterfaces()).flat().every(link => link.internal));
const root = mkdtempSync('/tmp/opencode/oc-fork-');
const profile = mkdtempSync('/tmp/opencode/oc-profile-');
const journal = `${profile}/dispatch-results.blood.json`;
const auth = `Basic ${randomUUID()}`, token = randomUUID();
const keep = { action: 'question', resource: 'specific', effect: 'deny' };
const source = { id: 'ses_source', location: { directory: root }, time: { created: 1 },
  metadata: { openchamber: { lead: {}, chosenByAuto: true, report: {}, preserve: 1 }, other: 2 },
  permissions: [keep, ...['question', 'openchamber_secret', 'openchamber_report'].map(action =>
    ({ action, resource: '*', effect: action === 'openchamber_report' ? 'allow' : 'deny' }))] };
const clean = { metadata: { openchamber: { preserve: 1 }, other: 2 }, permissions: [keep] };
const sessions = new Map([['ses_source', source], ...Object.entries({
  hidden: { metadata: { hidden: true } }, archived: { time: { archived: 2 } },
  foreign: { location: { directory: profile } },
  child: { metadata: { openchamber: { kind: 'operator-child', parentID: 'ses_other' } } },
}).map(([key, row]) => [`ses_${key}`, { ...source, ...row, id: `ses_${key}` }])]);
let serial = 0, mode = '', origin, child, exit, expected = { before: 'msg_cut' };
const writes = [], reads = [];
const sent = [];
const model = { providerID: 'fixture', id: 'local', variant: 'blue' };
let injectedAck;
const upstream = createServer(async (req, res) => {
  assert.ok(req.headers.authorization === auth && decodeURIComponent(req.headers['x-opencode-directory']) === root);
  const [, api, session, id, action] = req.url.split('?')[0].split('/');
  if (req.method === 'GET' && api === 'api' && session === 'event') {
    res.writeHead(200, { 'content-type': 'text/event-stream' });
    res.flushHeaders();
    return;
  }
  const ok = data => res.writeHead(200, { 'content-type': 'application/json' }).end(JSON.stringify({ data }));
  if (req.method === 'GET') {
    if (req.url === '/api/plugin') return ok([{ id: 'fixture' }]);
    if (req.url === '/api/model') return ok([{ providerID: model.providerID, id: model.id, variants: [{ id: model.variant }] }]);
    if (req.url === '/api/agent') return ok([{ id: 'custom', mode: 'primary' }]);
  }
  assert.equal(`${api}/${session}`, 'api/session');
  if (req.method === 'GET') {
    if (req.url === '/api/session') return ok([]);
    reads.push(req.url);
    if (!id) {
      if (mode === 'swap') {
        renameSync(root, `${root}.old`);
        mkdirSync(root);
      }
      return ok([...sessions.keys()].map(id => ({ id })));
    }
    if (id === 'active') {
      if (mode === 'restore') delete sessions.get('ses_copy1').time.archived;
      return ok({});
    }
    if (action === 'message') return ok([]);
    if (!sessions.has(id)) return res.writeHead(404).end();
    return ok(sessions.get(id));
  }
  writes.push(`${req.method} ${req.url}`);
  if (req.method === 'DELETE') {
    assert.equal(id, `ses_copy${serial}`);
    if (mode === 'blocked') return res.writeHead(500).end();
    assert.ok(sessions.delete(id));
    return res.writeHead(204).end();
  }
  let raw = '';
  for await (const chunk of req) raw += chunk;
  const body = JSON.parse(raw);
  if (id === 'ses_send') {
    assert.equal(req.method, 'POST');
    if (action === 'model' || action === 'agent') {
      assert.deepEqual(body, action === 'model' ? { model } : { agent: 'custom' });
      Object.assign(sessions.get(id), body);
      return res.writeHead(204).end();
    }
    assert.equal(action, 'prompt');
    assert.deepEqual(body, { text: 'hello' });
    sent.push({ id: `msg_${sent.length + 1}`, sessionID: id, ...body });
    if (mode === 'losePromptAck') return res.destroy();
    return ok(sent.at(-1));
  }
  if (action === 'fork') {
    assert.equal(id, source.id);
    assert.deepEqual(body, expected);
    if (mode === 'lost') return res.destroy();
    const copy = { ...structuredClone(source), id: `ses_copy${++serial}` };
    sessions.set(copy.id, copy);
    return ok(copy);
  }
  assert.equal(id, `ses_copy${serial}`);
  if (req.method === 'PATCH') {
    if (mode === 'compare') {
      assert.deepEqual(body.metadata.openchamber, clean.metadata.openchamber);
      sessions.get(id).metadata = body.metadata;
      return res.writeHead(204).end();
    }
    assert.deepEqual(body, clean);
    if (mode) return res.writeHead(500).end();
    Object.assign(sessions.get(id), body);
    return res.writeHead(204).end();
  }
  assert.equal(action, 'prompt');
  assert.deepEqual(body, { text: 'fixture' });
  assert.deepEqual(sessions.get(id), { ...source, ...clean, id });
  assert.equal(reads.at(-1), '/api/session/ses_source');
  if (injectedAck) return res.writeHead(200).end(JSON.stringify(injectedAck));
  return ok({ id: 'msg_ack' });
});
upstream.listen(0, '127.0.0.1');
await once(upstream, 'listening');
async function stop() {
  if (!child) return;
  child.kill('SIGTERM');
  assert.equal((await exit)[0], 0);
  child = undefined;
}
async function launch(flag = '1') {
  await stop();
  child = spawn(process.argv[2], [], { env: {
    HOME: profile, PATH: '', OPENCHAMBER_LOCAL_DIRECTORY: root, OPENCHAMBER_LOCAL_PROFILE: profile,
    OPENCHAMBER_LOCAL_OWNER_FORK: flag, OPENCHAMBER_LOCAL_SESSION_WORK: flag,
    OPENCHAMBER_LOCAL_TOKEN: token, OPENCHAMBER_LOCAL_DISPOSABLE_OPENCODE: '1',
    OPENCHAMBER_LOCAL_OPENCODE_PORT: String(upstream.address().port), OPENCHAMBER_LOCAL_OPENCODE_AUTHORIZATION: auth,
  } });
  exit = once(child, 'exit');
  const line = await createInterface({ input: child.stderr })[Symbol.asyncIterator]().next();
  origin = /^Listening on (http:\/\/127\.0\.0\.1:\d+)$/.exec(line.value)?.[1];
  assert.ok(origin);
}
async function ask(status, id = source.id, body = { prompt: 'fixture', messageId: 'msg_cut' }, overrides = {}) {
  const headers = { authorization: `Bearer ${token}`, 'x-opencode-directory': root, 'content-type': 'application/json', ...overrides };
  const res = await fetch(`${origin}/api/session/${id}/fork`, { method: 'POST', headers, body: JSON.stringify(body) });
  const data = await res.json();
  assert.equal(res.headers.get('cache-control'), 'no-store');
  assert.equal(res.status, status, `${id} ${mode} #${serial}: ${res.status} ${data.error ?? ''}; recent reads: ${reads.slice(-5)}`);
  if (status === 200) assert.deepEqual(data, { action: 'fork', sessionId: `ses_copy${serial}`, sourceSessionId: id,
    directory: root, promptDispatched: true, dispatchedAsCommand: false });
}
try {
  writeFileSync(`${profile}/settings.json`, JSON.stringify({ projects: [{ id: `path_${Buffer.from(root).toString('base64url')}`, path: root }] }));
  await launch('0');
  await ask(404);
  await launch();
  await ask(401, undefined, undefined, { authorization: 'Bearer invalid' });
  await ask(403, undefined, undefined, { 'x-opencode-directory': profile });
  await ask(415, undefined, undefined, { 'content-type': 'text/plain' });
  for (const body of [{ prompt: '' }, { prompt: '/command' }, { prompt: 'x', returnResult: true },
    { prompt: 'x', messageId: 'other' }, { prompt: 'x', ownWork: true }]) await ask(400, undefined, body);
  assert.deepEqual(reads, []);
  for (const key of ['hidden', 'archived', 'foreign', 'child']) await ask(403, `ses_${key}`);
  mode = 'swap';
  await ask(503);
  rmSync(root, { recursive: true });
  renameSync(`${root}.old`, root);
  assert.equal(writes.length, 0);
  assert.ok(!existsSync(journal));
  mode = '';
  await ask(200);
  const copy = sessions.get('ses_copy1');
  const edit = (path, body) => fetch(`${origin}/api/openchamber/sessions/${copy.id}/${path}`, {
    method: 'POST', headers: { authorization: `Bearer ${token}`, 'x-opencode-directory': root, 'content-type': 'application/json' },
    body: JSON.stringify(body),
  });
  mode = 'compare';
  const start = writes.length;
  const results = await Promise.all([1, 2].map(async version => {
    const response = await edit('metadata/compare-and-set', { expected: clean.metadata, patch: { version } });
    assert.equal(response.status, 200);
    return response.json();
  }));
  assert.deepEqual(results.map(row => row.conflict).sort(), [false, true]);
  for (const row of results) assert.deepEqual(row.metadata, copy.metadata);
  assert.equal(copy.metadata.version, results.findIndex(row => !row.conflict) + 1);
  mode = 'restore';
  copy.time.archived = 100;
  assert.equal((await edit('delete-if-archived', { archivedBefore: 101 })).status, 409);
  assert.deepEqual(writes.slice(start), ['PATCH /api/session/ses_copy1']);
  mode = '';
  expected = {};
  await ask(200, undefined, { prompt: 'fixture' });
  expected = { before: 'msg_cut' };
  mode = 'reject';
  await ask(503);
  assert.ok(!sessions.has('ses_copy3'));
  mode = 'blocked';
  await ask(503);
  assert.deepEqual(JSON.parse(readFileSync(journal)).quarantined, ['ses_copy4']);
  await launch();
  const count = reads.length;
  await ask(503, 'ses_copy4');
  const prompt = await fetch(`${origin}/api/session/ses_copy4/prompt`, { method: 'POST',
    headers: { authorization: `Bearer ${token}`, 'x-opencode-directory': root, 'content-type': 'application/json' },
    body: JSON.stringify({ text: 'fixture' }) });
  assert.equal(prompt.status, 503);
  assert.equal(reads.length, count);
  mode = '';
  const invalid = [{ data: { id: 'msg_' } }, ...[{ partial: true }, { complete: false }, { sessionID: 'ses_wrong' }]
    .flatMap(flags => [{ ...flags, data: { id: 'msg_ack' } }, { data: { id: 'msg_ack', ...flags } }])];
  for (injectedAck of invalid) {
    const at = writes.length;
    await ask(503);
    assert.deepEqual(writes.slice(at), ['POST /api/session/ses_source/fork', `PATCH /api/session/ses_copy${serial}`,
      `POST /api/session/ses_copy${serial}/prompt`]);
  }
  injectedAck = undefined;
  sessions.set('ses_send', { id: 'ses_send', location: { directory: root }, time: { created: 1 }, metadata: {} });
  const submit = async (status, variant = 'blue') => {
    const input = { sessionId: 'ses_send', directory: root, prompt: 'hello', model: 'fixture/local', agent: 'custom', variant };
    const response = await fetch(`${origin}/api/openchamber/control`, { method: 'POST',
      headers: { authorization: `Bearer ${token}`, 'x-opencode-directory': root, 'content-type': 'application/json' },
      body: JSON.stringify({ action: 'session.send', input }), signal: AbortSignal.timeout(6000) });
    const result = await response.json();
    assert.equal(response.status, status, JSON.stringify(result));
    if (status === 503) assert.equal(result.error, 'Dispatch could not be confirmed. Do not retry.');
    return result;
  };
  const beforeSend = writes.length;
  assert.deepEqual(await submit(400, 'missing'), { error: 'Session selection unavailable' });
  assert.equal(writes.length, beforeSend);
  assert.equal((await submit(200)).assignmentId, 'msg_1');
  mode = 'losePromptAck';
  await submit(503);
  mode = '';
  const sequence = ['model', 'agent', 'prompt'].map(op => `POST /api/session/ses_send/${op}`);
  assert.deepEqual(writes.slice(beforeSend), [...sequence, ...sequence]);
  const after = writes.length;
  await submit(503);
  assert.equal(writes.length, after);
  await launch();
  await submit(503);
  assert.equal(writes.length, after);
  assert.equal(sent.length, 2);
  console.log('Control send: unavailable variant refused, ordered options, lost ACK and no replay across restart');
  mode = 'lost';
  await ask(503);
  child.kill('SIGKILL');
  assert.equal((await exit)[1], 'SIGKILL');
  child = undefined;
  await launch();
  const before = reads.length;
  await ask(503);
  assert.equal(reads.length, before);
  assert.equal(writes.filter(row => row.endsWith('/prompt')).length, 2 + invalid.length + sent.length);
  assert.equal(writes.filter(row => row.endsWith('/fork')).length, 5 + invalid.length);
  console.log('Owner fork: no writes on refusal, clean copy, concurrent edits, archive restore, compensation, quarantine and ambiguous restart');
} finally {
  await stop();
  upstream.close();
  for (const dir of [root, `${root}.old`, profile]) rmSync(dir, { recursive: true, force: true });
}
