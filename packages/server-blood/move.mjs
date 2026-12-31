import './profile-guard.mjs';
import assert from 'node:assert/strict';
import { execFileSync, spawn } from 'node:child_process';
import { createHash, randomUUID } from 'node:crypto';
import { once } from 'node:events';
import { existsSync, mkdirSync, mkdtempSync, readFileSync, rmSync, watch, writeFileSync } from 'node:fs';
import { createServer } from 'node:http';
import { networkInterfaces } from 'node:os';
import { createInterface } from 'node:readline';

assert.ok(Object.values(networkInterfaces()).flat().every(link => link.internal));
const cli = process.env.OCPROCESS_TEST_BINARY;
assert.ok(cli);
const base = mkdtempSync('/tmp/opencode/oc-move-');
const profile = mkdtempSync('/tmp/opencode/oc-profile-');
const root = `${base}/main`, home = `${base}/home`;
const key = createHash('sha256').update(`${root}/.git`).digest('hex');
const book = `${profile}/worktrees-${key}.json`, record = `${book}.move`;
const target = `${profile}/worktrees/${key}/task`;
const read = file => readFileSync(file, 'utf8');
const git = (...args) => execFileSync('/usr/bin/git', args, { cwd: root, encoding: 'utf8',
  env: { HOME: home, GIT_CONFIG_NOSYSTEM: '1', PATH: '/usr/bin:/bin' } }).trim();
const password = randomUUID(), token = randomUUID();
const auth = `Basic ${Buffer.from(`opencode:${password}`).toString('base64')}`;
const normal = process.argv[3] === '--normal';
let runtime, runtimeExit, child, exit, origin, upstream, id, moves = 0, drop = !normal;
const headers = { 'content-type': 'application/json', authorization: auth };
const api = async (path, body) => {
  const res = await fetch(upstream + path, { method: body ? 'POST' : 'GET', headers, body: JSON.stringify(body) });
  assert.equal(res.status, 200);
  return (await res.json()).data;
};
const relay = createServer(async (req, res) => {
  assert.ok(req.headers.authorization === auth);
  assert.ok(!req.headers['x-opencode-directory']);
  let raw = '';
  for await (const chunk of req) raw += chunk;
  if (req.method !== 'GET') {
    assert.equal(req.method, 'POST');
    assert.equal(req.url, `/api/session/${id}/move`);
    assert.deepEqual(JSON.parse(raw), { directory: target });
    moves++;
  }
  const result = await fetch(upstream + req.url, { headers, method: req.method, body: raw || undefined });
  const data = await result.arrayBuffer();
  if (req.method === 'POST' && drop) {
    assert.equal(result.status, 204);
    drop = false;
    return res.destroy();
  }
  res.writeHead(result.status, { 'content-type': 'application/json' }).end(Buffer.from(data));
});
async function stop() {
  if (!child) return;
  child.kill('SIGTERM');
  assert.equal((await exit)[0], 0);
  child = undefined;
}
async function launch() {
  await stop();
  child = spawn(process.argv[2], [], { env: {
    HOME: home, PATH: '', OPENCHAMBER_LOCAL_DIRECTORY: root, OPENCHAMBER_LOCAL_PROFILE: profile,
    OPENCHAMBER_LOCAL_OWNER_MOVE: id, OPENCHAMBER_LOCAL_TOKEN: token, OPENCHAMBER_LOCAL_GIT_WRITES: '1',
    OPENCHAMBER_LOCAL_DISPOSABLE_OPENCODE: '1', OPENCHAMBER_LOCAL_OPENCODE_AUTHORIZATION: auth,
    OPENCHAMBER_LOCAL_OPENCODE_PORT: String(relay.address().port),
  } });
  exit = once(child, 'exit');
  const line = await createInterface({ input: child.stderr })[Symbol.asyncIterator]().next();
  origin = /^Listening on (http:\/\/127\.0\.0\.1:\d+)$/.exec(line.value)?.[1];
  assert.ok(origin);
}
const request = { worktree: 'task', carry: ['note', 'fresh'] };
async function ask(status, body = request, session = id, bearer = token) {
  const res = await fetch(`${origin}/api/session/${session}/move-to-worktree`, { method: 'POST',
    headers: { authorization: `Bearer ${bearer}`, 'x-opencode-directory': root, 'content-type': 'application/json' },
    body: JSON.stringify(body) });
  const data = await res.json();
  assert.equal(res.headers.get('cache-control'), 'no-store');
  assert.equal(res.status, status, `${res.status}: ${data.error ?? ''}`);
  return data;
}
const unchanged = () => {
  assert.equal(read(`${root}/note`), 'edited\n');
  assert.equal(read(`${root}/fresh`), 'new\n');
};
const location = async () => (await api(`/api/session/${id}`)).location.directory;
try {
  mkdirSync(root);
  mkdirSync(home);
  git('init', '-q', '-b', 'main');
  writeFileSync(`${root}/note`, 'base\n');
  git('add', 'note');
  git('-c', 'user.name=Fixture', '-c', 'user.email=test@example.invalid', 'commit', '-qm', 'base');
  writeFileSync(`${root}/note`, 'edited\n');
  writeFileSync(`${root}/fresh`, 'new\n');
  runtime = spawn(cli, ['serve', '--hostname', '127.0.0.1', '--port', '0'], { cwd: home, env: {
    HOME: home, TMPDIR: home, PATH: '/usr/bin:/bin', XDG_CONFIG_HOME: `${home}/config`, XDG_DATA_HOME: `${home}/data`,
    XDG_CACHE_HOME: `${home}/cache`, XDG_STATE_HOME: `${home}/state`, XDG_RUNTIME_DIR: home,
    OPENCODE_DISABLE_MODELS_FETCH: '1', OPENCODE_DISABLE_AUTOUPDATE: '1', OPENCODE_PASSWORD: password,
    OPENCODE_SERVER_PASSWORD: password,
  } });
  runtimeExit = once(runtime, 'exit');
  runtime.stderr.resume();
  for await (const line of createInterface({ input: runtime.stdout })) {
    upstream = /listening on (http:\/\/127\.0\.0\.1:\d+)/.exec(line)?.[1];
    if (upstream) break;
  }
  assert.ok(upstream);
  id = (await api('/api/session', { location: { directory: root } })).id;
  assert.equal(await location(), root);
  relay.listen(0, '127.0.0.1');
  await once(relay, 'listening');
  await launch();
  await ask(401, request, id, 'wrong');
  await ask(403, request, 'ses_other');
  await ask(403, { ...request, directory: home });
  await ask(403, { ...request, carry: ['../outside'] });
  assert.ok(!existsSync(record));
  const watcher = watch(profile, (_, name) => {
    if (name !== `worktrees-${key}.json` || !existsSync(book)) return;
    if (JSON.parse(read(book)).entries.some(row => row.status === 'ready')) child.kill('SIGKILL');
  });
  try {
    await assert.rejects(ask(200), error => !('actual' in error));
    assert.equal((await exit)[1], 'SIGKILL');
    child = undefined;
  } finally { watcher.close(); }
  assert.equal(JSON.parse(read(record)).phase, 'intent');
  unchanged();
  writeFileSync(`${target}/fresh`, 'occupied\n');
  await launch();
  await ask(409);
  assert.equal(await location(), root);
  unchanged();
  assert.equal(read(`${target}/note`), 'base\n');
  assert.equal(read(`${target}/fresh`), 'occupied\n');
  assert.equal(moves, 0);
  rmSync(`${target}/fresh`);
  if (!normal) {
    await ask(500);
    unchanged();
    assert.equal(await location(), target);
    assert.equal(moves, 1);
    await launch();
    writeFileSync(`${target}/fresh`, 'changed\n');
    await ask(409);
    unchanged();
    writeFileSync(`${target}/fresh`, 'new\n');
  }
  const receipt = await ask(200);
  assert.equal(receipt.sessionId, id);
  assert.equal(receipt.directory, target);
  assert.equal(receipt.previousDirectory, root);
  assert.equal(receipt.changesMoved, true);
  assert.deepEqual(receipt.carried, request.carry);
  assert.equal(read(`${root}/note`), 'base\n');
  assert.ok(!existsSync(`${root}/fresh`));
  assert.equal(read(`${target}/note`), 'edited\n');
  assert.equal(read(`${target}/fresh`), 'new\n');
  await launch();
  assert.deepEqual(await ask(200), receipt);
  await ask(409, { ...request, worktree: 'different' });
  assert.equal(await location(), target);
  assert.equal(git('worktree', 'list', '--porcelain').match(/^worktree /gm).length, 2);
  assert.equal(moves, 1);
  console.log('MOVE: OpenCode readback, ready interruption, collision, restart, one worktree and one relocation',
    normal ? 'with acknowledgement' : 'after lost response and changed target');
} finally {
  await stop();
  relay.close();
  if (runtime) {
    runtime.kill('SIGTERM');
    await runtimeExit;
  }
  for (const dir of [base, profile]) rmSync(dir, { recursive: true, force: true });
}
