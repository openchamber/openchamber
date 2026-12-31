import './profile-guard.mjs';
import assert from 'node:assert/strict';
import { execFileSync, spawn } from 'node:child_process';
import { randomUUID } from 'node:crypto';
import { once } from 'node:events';
import { existsSync, mkdirSync, mkdtempSync, readFileSync, rmSync, writeFileSync } from 'node:fs';
import { networkInterfaces } from 'node:os';
import { createInterface } from 'node:readline';
import { setTimeout as delay } from 'node:timers/promises';

assert.ok(Object.values(networkInterfaces()).flat().every(link => link.internal));
const tmp = process.platform === 'darwin' ? '/private/tmp/opencode' : '/tmp/opencode';
const indexRoot = process.platform === 'darwin'
  ? execFileSync('/usr/bin/getconf', ['DARWIN_USER_TEMP_DIR'], { encoding: 'utf8' }).trim()
  : `${tmp}/`;
const base = mkdtempSync(`${tmp}/oc-index-test-`);
const profiles = [];
const primary = `${base}/main`, copy = `${base}/linked copy`, home = `${base}/home`;
const hooks = `${home}/hooks`, ready = `${home}/ready`, release = `${home}/release`;
const git = (cwd, ...args) => execFileSync('/usr/bin/git', args, {
  cwd, encoding: 'utf8', env: { HOME: home, GIT_CONFIG_NOSYSTEM: '1', PATH: '/usr/bin:/bin' },
});
const children = [];
async function stop([child, exit]) {
  const deadline = setTimeout(() => child.kill('SIGKILL'), 5000);
  try {
    child.kill('SIGTERM');
    assert.deepEqual(await exit, [0, null]);
  } finally {
    clearTimeout(deadline);
  }
}
async function serve(root, enabled = true) {
  // Only the Git common directory is shared across live servers.
  const profile = mkdtempSync(`${tmp}/oc-profile-`);
  profiles.push(profile);
  const token = randomUUID();
  const child = spawn(process.argv[2], [], { env: {
    HOME: home, PATH: '', OPENCHAMBER_LOCAL_DIRECTORY: root, OPENCHAMBER_LOCAL_PROFILE: profile,
    OPENCHAMBER_LOCAL_TOKEN: token, OPENCHAMBER_LOCAL_GIT_WRITES: enabled ? '1' : '',
    GIT_INDEX_FILE: `${home}/foreign`, GIT_DIR: `${home}/foreign.git`,
  } });
  children.push([child, once(child, 'exit')]);
  const line = await createInterface({ input: child.stderr })[Symbol.asyncIterator]().next();
  const origin = /^Listening on (http:\/\/127\.0\.0\.1:\d+)$/.exec(line.value)?.[1];
  assert.ok(origin);
  return async (op, body, status = 200, query = '') => {
    const headers = { 'content-type': 'application/json' };
    if (status !== 401) headers.authorization = `Bearer ${token}`;
    const url = `${origin}/api/git/${op}?directory=${encodeURIComponent(root)}${query}`;
    const res = await fetch(url, { method: body ? 'POST' : 'GET', headers, body: JSON.stringify(body) });
    const value = await res.json();
    assert.equal(res.status, status, `${op}: ${res.status} ${value.error ?? ''}`);
    assert.equal(res.headers.get('cache-control'), 'no-store');
    return value;
  };
}
try {
  mkdirSync(hooks, { recursive: true });
  writeFileSync(`${home}/.gitconfig`, `[user]\nname = Fixture\nemail = fixture@example.invalid\n[core]\nhooksPath = ${hooks}\n`);
  git(base, 'init', '-q', '-b', 'main', primary);
  const old = Array.from({ length: 40 }, (_, i) => `line ${i}\n`).join('');
  const partial = old.replace('line 5\n', 'first\n');
  const both = partial.replace('line 30\n', 'second\n');
  writeFileSync(`${primary}/sample`, old);
  writeFileSync(`${primary}/other`, 'original\n');
  git(primary, 'add', '.');
  git(primary, 'commit', '-qm', 'initial');
  git(primary, 'worktree', 'add', '-q', '-b', 'copy', copy);
  const disabled = await serve(primary, false);
  await disabled('stage', { path: 'other' }, 403);
  await stop(children.pop());
  const target = process.argv[3] === 'main' ? primary : copy;
  const peer = target === primary ? copy : primary;
  const a = await serve(peer), b = await serve(target);
  const head = root => git(root, 'rev-parse', 'HEAD');
  const first = head(peer);
  const cached = () => git(target, 'diff', '--cached', '--full-index', '--', 'sample');
  const working = () => git(target, 'diff', '--full-index', '--', 'sample');
  const diff = async staged => (await b('diff', undefined, 200, `&path=sample&context=3&staged=${staged}`)).diff;
  const status = () => b('status', undefined, 200, '&mode=light&afterIndexWrites=1');
  writeFileSync(`${target}/sample`, both);
  writeFileSync(`${target}/other`, 'unrelated\n');
  await b('stage', { path: 'other' }, 401);
  assert.equal(git(target, 'diff', '--cached'), '');
  await b('stage', { path: 'other' });
  await b('unstage', { path: 'other' });
  assert.equal(git(target, 'diff', '--cached'), '');
  await b('stage', { path: 'other' });
  const unrelated = git(target, 'ls-files', '-s', '--', 'other');
  const full = await diff(false);
  assert.equal(full, working());
  const offsets = [...full.matchAll(/^@@ /gm)];
  assert.equal(offsets.length, 2);
  const hunk = { path: 'sample', action: 'stage', patch: full.slice(0, offsets[1].index) };
  await b('apply-hunk', { ...hunk, patch: full }, 500);
  assert.equal(cached(), '');
  await b('apply-hunk', hunk);
  assert.equal(git(target, 'show', ':sample'), partial);
  assert.equal(await diff(true), cached());
  assert.equal(await diff(false), working());
  const item = (await status()).files.find(file => file.path === 'sample');
  assert.equal(item.index + item.working_dir, 'MM');
  const before = [working(), cached()];
  await b('apply-hunk', hunk, 500);
  assert.deepEqual([working(), cached()], before);
  const commit = { message: 'one hunk', files: ['sample'], stageFiles: [] };
  const hook = `${hooks}/pre-commit`;
  writeFileSync(hook, `#!/bin/sh
set -eu
test -z "\${OPENCHAMBER_LOCAL_TOKEN-}"
case "$GIT_INDEX_FILE" in "${indexRoot}"oc-index-*/index) ;; *) exit 3;; esac
printf '%s' "$GIT_INDEX_FILE" > "$HOME/ready"
while ! test -f "$HOME/release"; do sleep 0.02; done
if test "$(cat "$HOME/release")" = diagnostic; then echo private-hook-error >&2; exit 1; fi
test "$(cat "$HOME/release")" = ok
`, { mode: 0o700 });
  const temp = () => readFileSync(ready, 'utf8').slice(0, -6);
  for (const mode of ['silent', 'diagnostic']) {
    writeFileSync(release, mode);
    const failure = await b('commit', commit, 500);
    assert.ok(!failure.success && !JSON.stringify(failure).includes('private-hook-error'));
    assert.equal(head(target), first);
    assert.deepEqual([working(), cached()], before);
    assert.equal(git(target, 'ls-files', '-s', '--', 'other'), unrelated);
    assert.ok(!existsSync(temp()));
    rmSync(ready);
  }
  rmSync(release);
  const writing = b('commit', commit);
  for (let i = 0; i < 250 && !existsSync(ready); i++) await delay(20);
  assert.ok(existsSync(ready) && existsSync(temp()));
  let observed = false;
  const reading = status().then(value => { observed = true; return value; });
  writeFileSync(`${peer}/other`, 'peer only\n');
  let staged = false;
  const parallel = a('stage', { path: 'other' }).then(() => { staged = true; });
  await delay(150);
  assert.ok(!observed && !staged);
  writeFileSync(release, 'ok');
  const [, snapshot] = await Promise.all([writing, reading, parallel]);
  assert.ok(!existsSync(temp()) && !existsSync(`${home}/foreign`));
  assert.equal(snapshot.files.find(file => file.path === 'sample').index, ' ');
  assert.equal(head(peer), first);
  assert.notEqual(head(target), first);
  assert.equal(git(target, 'show', 'HEAD:sample'), partial);
  assert.equal(git(target, 'show', 'HEAD:other'), 'original\n');
  assert.equal(git(target, 'ls-files', '-s', '--', 'other'), unrelated);
  assert.equal(git(peer, 'show', ':other'), 'peer only\n');
  assert.equal(cached(), '');
  assert.equal(working(), before[0]);
  await b('revert', { path: 'sample', scope: 'working' });
  assert.equal(readFileSync(`${target}/sample`, 'utf8'), partial);
  assert.equal(git(target, 'ls-files', '-s', '--', 'other'), unrelated);
  const previous = head(target);
  writeFileSync(`${target}/sample`, both);
  git(target, 'add', 'sample');
  rmSync(ready);
  writeFileSync(hook, `#!/bin/sh
set -eu
printf '%s' "$GIT_INDEX_FILE" > "$HOME/ready"
/bin/sleep 30 &
echo "$!" > "$HOME/child.tmp"
/bin/mv "$HOME/child.tmp" "$HOME/child.pid"
wait
`);
  const pending = b('commit', commit).catch(() => null);
  const marker = `${home}/child.pid`;
  for (let i = 0; i < 250 && !existsSync(marker); i++) await delay(20);
  const pid = Number(readFileSync(marker, 'utf8'));
  assert.ok(Number.isSafeInteger(pid) && pid > 1 && existsSync(temp()));
  process.kill(pid, 0);
  const start = performance.now();
  await stop(children.pop());
  assert.throws(() => process.kill(pid, 0), { code: 'ESRCH' });
  assert.ok(!existsSync(temp()));
  assert.equal(head(target), previous);
  assert.ok(performance.now() - start < 5000);
  await pending;
  console.log(`SIGTERM: hook child and private index gone in ${Math.round(performance.now() - start)} ms`);
  console.log(`INDEX ${target === primary ? 'main' : 'linked'}: five writes, single hunk, stale refusal, both hook failures, retry, status fence, shared lock, HEAD and private index`);
} finally {
  if (existsSync(home)) writeFileSync(release, 'fail');
  for (const child of children) await stop(child);
  for (const path of [base, ...profiles]) rmSync(path, { recursive: true, force: true });
}
