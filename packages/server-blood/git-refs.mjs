import './profile-guard.mjs';
import assert from 'node:assert/strict';
import { execFileSync, spawn } from 'node:child_process';
import { randomUUID } from 'node:crypto';
import { once } from 'node:events';
import { existsSync, mkdirSync, mkdtempSync, readFileSync, renameSync, rmSync, writeFileSync } from 'node:fs';
import { networkInterfaces } from 'node:os';
import { createInterface } from 'node:readline';

assert.ok(Object.values(networkInterfaces()).flat().every(link => link.internal));
const base = mkdtempSync('/tmp/opencode/oc-refs-');
const profile = mkdtempSync('/tmp/opencode/oc-profile-');
const main = `${base}/main`, copy = `${base}/linked copy`, home = `${base}/home`, other = `${base}/other`;
const git = (root, ...args) => execFileSync('/usr/bin/git', args, { cwd: root, encoding: 'utf8',
  env: { HOME: home, GIT_CONFIG_NOSYSTEM: '1', PATH: '/usr/bin:/bin' } }).trim();
const head = root => git(root, 'rev-parse', 'HEAD');
const stages = root => git(root, 'ls-files', '-u');
const edit = (root, text) => writeFileSync(`${root}/f`, `${text}\n`);
const commit = (root, text) => {
  edit(root, text);
  git(root, 'add', 'f');
  git(root, 'commit', '-qm', text);
  return head(root);
};
const token = randomUUID();
const seen = new Set();
let origin, child, exit;
async function stop() {
  if (!child) return;
  child.kill('SIGTERM');
  assert.equal((await exit)[0], 0);
  child = undefined;
}
async function launch(empty = false, destination = main, upstream = false) {
  await stop();
  child = spawn(process.argv[2], [], { env: {
    HOME: home, PATH: '', OPENCHAMBER_LOCAL_DIRECTORY: copy, OPENCHAMBER_LOCAL_PROFILE: profile,
    OPENCHAMBER_LOCAL_TOKEN: token, OPENCHAMBER_LOCAL_GIT_WRITES: '1',
    OPENCHAMBER_LOCAL_GIT_DESTINATION: destination,
    OPENCHAMBER_LOCAL_GIT_EMPTY_SESSIONS: empty ? '1' : '',
    OPENCHAMBER_LOCAL_OPENCODE_PORT: upstream ? '1' : undefined,
    OPENCHAMBER_LOCAL_DISPOSABLE_OPENCODE: upstream ? '1' : undefined,
    OPENCHAMBER_LOCAL_OPENCODE_AUTHORIZATION: upstream ? `Basic ${randomUUID()}` : undefined,
  } });
  exit = once(child, 'exit');
  const line = await createInterface({ input: child.stderr })[Symbol.asyncIterator]().next();
  origin = /^Listening on (http:\/\/127\.0\.0\.1:\d+)$/.exec(line.value)?.[1];
  assert.ok(origin);
}
async function ask(op, body = {}, status = 200) {
  const [method, route] = op.includes(' ') ? op.split(' ') : ['POST', op];
  const suffix = route.startsWith('integrate/') ? '' : `?directory=${encodeURIComponent(copy)}`;
  const headers = { 'content-type': 'application/json' };
  if (status !== 401) headers.authorization = `Bearer ${token}`;
  const res = await fetch(`${origin}/api/git/${route}${suffix}`, {
    method, headers, body: method === 'GET' ? undefined : JSON.stringify(body),
  });
  assert.equal(res.headers.get('cache-control'), 'no-store');
  const data = await res.json();
  assert.equal(res.status, status, `${op}: ${res.status} ${data.error ?? ''}`);
  if (status === 200) seen.add(op);
  return data;
}
try {
  mkdirSync(home);
  writeFileSync(`${home}/.gitconfig`, '[user]\nname = Fixture\nemail = fixture@example.invalid\n');
  git(base, 'init', '-q', '-b', 'main', main);
  git(base, 'init', '-q', '-b', 'foreign', other);
  const original = commit(main, 'original');
  git(main, 'worktree', 'add', '-q', '-b', 'side', copy);
  await launch();
  await ask('branches', { name: 'denied' }, 401);
  await ask('branches', { name: 'old' });
  await ask('PUT branches/rename', { oldName: 'old', newName: 'topic' });
  assert.equal(git(copy, 'branch', '--show-current'), 'topic');
  const feature = commit(copy, 'feature');
  await ask('checkout-commit', { hash: original });
  assert.equal(git(copy, 'branch', '--show-current'), '');
  await ask('checkout', { branch: 'side' });
  await ask('cherry-pick', { hash: feature });
  await ask('revert-commit', { hash: feature });
  await ask('reset-to-commit', { hash: original, mode: 'hard', force: true });
  await ask('branches', { name: 'obsolete' });
  await ask('checkout', { branch: 'side' });
  await ask('DELETE branches', { branch: 'obsolete' });
  await ask('change-id', { expectedHead: original });
  assert.match(git(copy, 'log', '-1', '--format=%B'), /Change-Id: I[0-9a-f]{40}/);
  await ask('reset-to-commit', { hash: original, mode: 'hard' });
  edit(copy, 'saved');
  await ask('stash', { message: 'saved' });
  const ref = (await ask('GET stashes')).stashes[0].hash;
  assert.equal((await ask('stashes/file-counts', { refs: [ref] })).counts[ref], 1);
  await ask('stash/apply', { ref });
  assert.equal(readFileSync(`${copy}/f`, 'utf8'), 'saved\n');
  const before = commit(copy, 'side');
  await ask('stash/pop', { ref }, 500);
  assert.equal(git(copy, 'rev-parse', 'refs/stash'), ref);
  git(copy, 'reset', '--hard', 'HEAD');
  await ask('stash/drop', { ref });
  edit(copy, 'next');
  await ask('stash');
  await ask('stash/pop', { ref: git(copy, 'rev-parse', 'refs/stash') });
  git(copy, 'reset', '--hard', 'HEAD');
  for (const kind of ['merge', 'rebase']) for (const end of ['abort', 'continue']) {
    const result = await ask(kind, kind === 'merge' ? { branch: 'topic' } : { onto: 'topic' });
    assert.ok(result.conflict);
    const unmerged = stages(copy);
    assert.equal(unmerged.split('\n').length, 3);
    await launch();
    assert.deepEqual((await ask('GET conflict-details')).unmergedFiles, ['f']);
    assert.equal(stages(copy), unmerged);
    if (end === 'continue') {
      edit(copy, 'resolved');
      git(copy, 'add', 'f');
    }
    await ask(`${kind}/${end}`);
    assert.equal(stages(copy), '');
    if (end === 'abort') assert.equal(head(copy), before);
    else {
      const tip = head(copy);
      assert.notEqual(tip, before);
      await ask(`${kind}/continue`, {}, 409);
      assert.equal(head(copy), tip);
      await ask('reset-to-commit', { hash: before, mode: 'hard' });
    }
  }
  const target = commit(main, 'main');
  const plan = await ask('integrate/plan', { repoRoot: copy, sourceBranch: 'topic', targetBranch: 'main' });
  assert.deepEqual(plan.commits, [feature]);
  const list = () => ask('integrate/conflicts', { directory: copy });
  await launch(false, other);
  await ask('integrate/run', { plan }, 403);
  assert.equal(head(main), target);
  await launch();
  renameSync(main, `${main}-old`);
  try {
    mkdirSync(main);
    await ask('integrate/run', { plan }, 403);
    rmSync(main, { recursive: true });
  } finally { renameSync(`${main}-old`, main); }
  for (const end of ['abort', 'continue']) {
    await launch();
    const { state } = await ask('integrate/run', { plan });
    const tmp = state.tempWorktreePath;
    assert.ok(tmp.startsWith(`${profile}/`));
    const conflict = stages(tmp);
    assert.equal(conflict.split('\n').length, 3);
    assert.equal((await ask('integrate/run', { plan })).reason, 'alreadyOpen');
    await ask('integrate/conflict-details', { tempWorktreePath: other }, 403);
    renameSync(tmp, `${tmp}-old`);
    try {
      mkdirSync(tmp);
      await ask(`integrate/${end}`, { state }, 409);
      rmSync(tmp, { recursive: true });
    } finally { renameSync(`${tmp}-old`, tmp); }
    await launch();
    assert.deepEqual((await list())[0].state, state);
    assert.equal(stages(tmp), conflict);
    const details = await ask('integrate/conflict-details', { tempWorktreePath: tmp });
    assert.deepEqual(details.unmergedFiles, ['f']);
    assert.ok((await ask('integrate/cherry-pick-status', { tempWorktreePath: tmp })).inProgress);
    if (end === 'continue') {
      edit(tmp, 'integrated');
      git(tmp, 'add', 'f');
    }
    const action = `integrate/${end}`;
    const held = await ask(action, { state: { ...state, commits: [], targetBranch: 'foreign' }, release_allowed: true });
    assert.equal(held.reason, 'sessionsHeld');
    const pending = held.state;
    assert.equal(pending.revision, state.revision + (end === 'abort' ? 1 : 2));
    assert.deepEqual(pending.finish, end === 'abort' ? { outcome: 'aborted', moved: 0 } : { outcome: 'published', moved: 1 });
    const tip = head(main);
    const check = async () => {
      const stale = await ask(action, { state });
      assert.equal(stale.reason, 'changed');
      assert.deepEqual(stale.state, pending);
      assert.ok(existsSync(tmp));
      assert.equal(head(main), tip);
    };
    await check();
    await launch(true, main, true);
    await check();
    assert.equal((await ask(action, { state: pending })).reason, 'sessionsHeld');
    await launch(true);
    await check();
    const fresh = (await list())[0].state;
    assert.deepEqual(fresh, pending);
    if (end === 'continue') {
      git(main, 'reset', '--hard', target);
      await ask(action, { state: fresh }, 400);
      assert.ok(existsSync(tmp));
      git(main, 'reset', '--hard', tip);
    }
    const result = await ask(action, { state: fresh });
    assert.ok(result.success && !existsSync(tmp));
    assert.equal(head(main), tip);
    assert.equal((await ask(action, { state: fresh })).kind, 'gone');
    assert.deepEqual(await list(), []);
  }
  assert.equal(seen.size, 29);
  git(main, 'reset', '--hard', target);
  await launch();
  const interrupted = (await ask('integrate/run', { plan })).state;
  const scratch = interrupted.tempWorktreePath;
  edit(scratch, 'interrupted');
  git(scratch, 'add', 'f');
  git(scratch, '-c', 'core.editor=:', 'cherry-pick', '--continue');
  const picked = head(scratch);
  assert.notEqual(picked, interrupted.pickBase);
  await launch(true);
  for (const action of ['continue', 'abort']) {
    await ask(`integrate/${action}`, { state: interrupted }, 400);
    assert.equal(head(scratch), picked);
    assert.equal(head(main), target);
    assert.deepEqual((await list())[0].state, interrupted);
  }
  console.log('REFS: 29 routes, rename, detached HEAD, retained stash, merge/rebase restart, stale state, held and released scratch, target verification');
} finally {
  await stop();
  for (const path of [base, profile]) rmSync(path, { recursive: true, force: true });
}
