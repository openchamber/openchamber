import assert from 'node:assert/strict';
import { execFileSync, spawn } from 'node:child_process';
import { randomUUID } from 'node:crypto';
import { once } from 'node:events';
import { mkdirSync, readFileSync, writeFileSync } from 'node:fs';
import { createServer } from 'node:http';
import { createServer as httpsServer } from 'node:https';
import { networkInterfaces } from 'node:os';
import { createInterface } from 'node:readline';
import { setTimeout as delay } from 'node:timers/promises';

assert.deepEqual(Object.keys(networkInterfaces()), ['lo']);
const [server, core] = process.argv.slice(2);
const root = '/tmp/opencode/launch', tree = '/tmp/opencode/second';
const profile = '/tmp/opencode/oc-profile-linear', home = `${profile}/home`;
const password = randomUUID();
const env = {
  HOME: home, PATH: process.env.PATH, XDG_CONFIG_HOME: home, XDG_STATE_HOME: home, XDG_DATA_HOME: home, XDG_CACHE_HOME: home,
  OPENCHAMBER_LOCAL_DIRECTORY: root, OPENCHAMBER_LOCAL_PROFILE: profile, OPENCHAMBER_LOCAL_TOKEN: randomUUID(),
  OPENCHAMBER_LOCAL_UI_PASSWORD: password, OPENCHAMBER_LOCAL_DIST: '/tmp/opencode/dist', OPENCHAMBER_LOCAL_OPENCODE_BINARY: core,
};
for (const path of [profile, home, root, 'dist']) mkdirSync(path);
writeFileSync('dist/index.html', '<title>Linear</title>');
const git = (...args) => execFileSync('git', args);
git('init', '-q', root);
git('init', '-q', 'source');
git('-C', 'source', '-c', 'user.name=Fixture', '-c', 'user.email=test@example.test', 'commit', '-qm', 'Initial', '--allow-empty');
git('-C', 'source', 'worktree', 'add', '-q', '--detach', tree);
const allow = () => execFileSync('script', ['-qec', 'exec "$SERVER" project allow "$TREE"', '/dev/null'],
  { env: { ...env, SERVER: server, TREE: tree }, input: 'yes\n' });
allow();
assert.match(execFileSync(server, ['project', 'list'], { env, encoding: 'utf8' }), /second"\topen/);
const save = (path, data) => writeFileSync(path, JSON.stringify(data));
save(`${profile}/settings.json`, { linearSessionComments: true });
const accounts = ['a', 'b'].map(workspaceId => ({
  workspaceId, current: workspaceId === 'a', accessToken: randomUUID(), expiresAt: Date.now() + 3600000,
}));
save(`${profile}/linear-auth.json`, { workspaces: accounts });
const comments = [], lookups = [];
async function body(req) {
  const chunks = [];
  for await (const chunk of req) chunks.push(chunk);
  return JSON.parse(Buffer.concat(chunks));
}
const linear = httpsServer({ key: readFileSync('server.key'), cert: readFileSync('server.pem') }, async (req, res) => {
  assert.equal(req.headers.host, 'api.linear.app');
  assert.equal(req.url, '/graphql');
  assert.equal(req.method, 'POST');
  const account = accounts.find(row => req.headers.authorization === `Bearer ${row.accessToken}`)?.workspaceId;
  assert.ok(account);
  const { query, variables } = await body(req);
  const send = data => res.writeHead(200, { 'content-type': 'application/json' }).end(JSON.stringify({ data }));
  if (query.includes('GetLinearIssue')) {
    const identifier = variables.id;
    lookups.push({ account, identifier });
    return send({ issue: { id: `uuid-${identifier}`, identifier, title: 'Test', url: 'https://example.test/issue' } });
  }
  assert.match(query, /mutation CommentCreate/);
  comments.push({ account, ...variables.input });
  send({ commentCreate: { success: true, comment: { id: `comment-${comments.length}` } } });
});
let release;
const model = createServer(async (req, res) => {
  assert.ok(req.url.endsWith('/chat/completions'));
  const input = JSON.stringify((await body(req)).messages.at(-1));
  if (input.includes('hold-turn')) await new Promise(resolve => { release = resolve; });
  if (input.includes('fail-turn')) {
    return res.writeHead(400, { 'content-type': 'application/json' }).end(JSON.stringify({ error: { message: 'Fixture failure' } }));
  }
  const choices = [{ index: 0, delta: { role: 'assistant', content: 'Done' }, finish_reason: 'stop' }];
  res.writeHead(200, { 'content-type': 'text/event-stream' });
  res.end(`data: ${JSON.stringify({ id: 'chatcmpl-test', model: 'local', choices })}\n\ndata: [DONE]\n\n`);
});
linear.listen(443, '11.0.0.1');
model.listen(0, '127.0.0.1');
await Promise.all([once(linear, 'listening'), once(model, 'listening')]);
for (const path of [root, tree]) save(`${path}/opencode.json`, { model: 'fixture/local', providers: { fixture: {
  name: 'Fixture', package: 'aisdk:@ai-sdk/openai-compatible',
  settings: { baseURL: `http://127.0.0.1:${model.address().port}/v1`, apiKey: 'fixture' },
  models: { local: { modelID: 'local', name: 'Local' } },
} } });
const child = spawn(server, [], { env, cwd: root });
const exit = once(child, 'exit');
try {
  let base;
  for await (const line of createInterface({ input: child.stderr })) {
    base = /^Listening on (http:\/\/127\.0\.0\.1:\d+)$/.exec(line)?.[1];
    if (base) break;
    console.error(line);
  }
  assert.ok(base);
  const headers = { origin: base, 'sec-fetch-site': 'same-origin', 'content-type': 'application/json' };
  async function api(path, data, directory) {
    const response = await fetch(base + path, { method: data ? 'POST' : 'GET',
      headers: directory ? { ...headers, 'x-opencode-directory': directory } : headers,
      body: JSON.stringify(data), signal: AbortSignal.timeout(30000) });
    const text = await response.text();
    assert.ok(accounts.every(row => !text.includes(row.accessToken)));
    assert.ok(response.ok, `${path}: ${response.status} ${text.slice(0, 250)}`);
    if (path === '/auth/session') headers.cookie = response.headers.get('set-cookie').split(';')[0];
    return text && JSON.parse(text);
  }
  async function until(test) {
    const deadline = Date.now() + 20000;
    while (Date.now() < deadline) {
      if (await test()) return;
      await delay(150);
    }
    assert.fail(`Timeout: ${test}, comments: ${JSON.stringify(comments)}`);
  }
  await api('/auth/session', { password });
  const origin = 'https://example.test';
  const expected = [];
  const expect = (id, number, word, account = 'a') => expected.push({
    account, issueId: `uuid-AB-${number}`, body: `[OpenChamber session ${word}](${origin}/?session=${id})`,
  });
  async function link(number, directory = tree, account = 'a') {
    const { data } = await api('/api/session', { location: { directory }, title: `Issue ${number}`, model: { id: 'local', providerID: 'fixture' } }, directory);
    const id = data.id;
    assert.equal((await api(`/api/session/${id}`, undefined, directory)).data.location.directory, directory);
    const started = { kind: 'started', sessionId: id, issueIdentifier: `AB-${number}`, sessionOrigin: origin };
    assert.equal((await api('/api/linear/session-status', started)).posted, true);
    assert.equal((await api('/api/linear/session-status', started)).skipped, 'already-posted');
    expect(id, number, 'started', account);
    return id;
  }
  const success = await link(1), failure = await link(2), closed = await link(3);
  const switched = await api('/api/linear/auth/activate', { organizationId: 'b' });
  assert.equal(switched.workspaces.find(row => row.current).id, 'b');
  const barrier = await link(4, root, 'b');
  const prompt = (id, text) => api(`/api/session/${id}/prompt`, { text });
  async function turn(id, text, count, outcome) {
    await prompt(id, text);
    await until(async () => {
      const history = (await api(`/api/session/${id}/message`)).data.filter(row => row.type === 'idle');
      return history.length === count && history[0].outcome === outcome;
    });
  }
  await turn(success, 'ok-turn', 1, 'succeeded');
  expect(success, 1, 'completed');
  await until(() => comments.length === expected.length);
  await turn(success, 'ok-turn again', 2, 'succeeded');
  await turn(failure, 'fail-turn', 1, 'failed');
  expect(failure, 2, 'completed');
  expect(failure, 2, 'failed');
  await until(() => comments.length === expected.length);
  await turn(failure, 'fail-turn again', 2, 'failed');
  await prompt(closed, 'hold-turn');
  await until(() => release);
  execFileSync(server, ['project', 'revoke', tree], { env });
  const denied = await fetch(`${base}/api/session/${closed}`, { headers: { ...headers, 'x-opencode-directory': tree } });
  assert.equal(denied.status, 403);
  release();
  // The active list hides revoked sessions. Verify Core's actual outcome
  // after a later event has made it through the same delivery queue.
  await turn(barrier, 'last-turn', 1, 'succeeded');
  expect(barrier, 4, 'completed', 'b');
  const readReceipts = () => JSON.parse(readFileSync(`${profile}/linear-session-status.json`));
  await until(() => readReceipts()[barrier].completed);
  allow();
  const history = (await api(`/api/session/${closed}/message`, undefined, tree)).data;
  assert.equal(history.find(row => row.type === 'idle')?.outcome, 'succeeded');
  assert.deepEqual(comments, expected);
  assert.deepEqual(lookups, expected.map(({ account, issueId }) => ({ account, identifier: issueId.slice(5) })));
  const receipts = readReceipts();
  for (const id of [success, failure, closed, barrier]) {
    assert.equal(receipts[id].organizationId, id === barrier ? 'b' : 'a');
    assert.equal(receipts[id].completed, id !== closed);
    assert.equal(receipts[id].failure, id === failure);
  }
  console.log('PASS: 8 Linear comments, original workspace after switch, repeated turns, revoked worktree, active workspace');
} finally {
  child.kill('SIGTERM');
  await exit;
  linear.close();
  model.close();
}
