import assert from 'node:assert/strict';
import { mkdtemp, mkdir, readFile, rm, stat, writeFile } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { join, resolve } from 'node:path';
import { pathToFileURL } from 'node:url';

const path = resolve(process.argv[2], 'build/server/lib/github/merge-follow.js');
const { createMergeFollowRuntime, mergeFollowEvents } = await import(pathToFileURL(path));
assert.deepEqual(mergeFollowEvents({ isInMergeQueue: true }, { state: 'open', checks: { state: 'failure' } }), ['removed', 'checks-failed']);
const dataDir = await mkdtemp(join(tmpdir(), 'github-follow-'));
const file = join(dataDir, 'github-merge-follow.json');
try {
  const notifications = [];
  const updates = [];
  let interest, receive;
  const options = { dataDir, now: () => 100, resolveProjectDirectory: async () => '/main', notify: async n => { notifications.push(n); } };
  const service = {
    subscribe(callback) { receive = callback; return () => { receive = null; }; },
    setServerInterest(owner, value) { assert.equal(owner, 'github-user-merges'); interest = value; },
    refresh(items) { updates.push(items); },
  };
  const context = { provider: 'github', instance: 'github.com', accountId: 'a', directory: '/branch' };
  const target = { project: { owner: 'o', name: 'r' }, number: 42, headSha: 'abc' };
  const input = { context, kind: 'change-request-merge', input: { method: 'merge' }, record: { target, result: { outcome: 'queued' } } };
  const follow = createMergeFollowRuntime(options);
  await follow.attach(service);
  await follow.onMutationSucceeded(input);
  assert.equal(interest.size, 1);
  const [key] = interest.keys();
  assert.equal((await stat(file)).mode & 0o777, 0o600);
  await follow.accept([{ key, requestedAt: 50, fetchedAt: 120, state: { state: 'closed' } }]);
  assert.equal(interest.size, 1);
  const release = follow.onMutationStarting({ ...input, target, input: { cancel: true } });
  receive([{ key, fetchedAt: 120, state: { state: 'open', checks: { state: 'failure' } } }]);
  release();
  release();
  await follow.stop();
  assert.equal(receive, null);
  assert.equal(interest.size, 0);
  assert.deepEqual(notifications.map(n => n.event), ['checks-failed']);
  const saved = JSON.parse(await readFile(file, 'utf8'));
  const resumed = createMergeFollowRuntime(options);
  await resumed.attach(service);
  assert.equal(interest.size, 1);
  const temporary = `${file}.${process.pid}.tmp`;
  await mkdir(temporary);
  const merged = [{ key, fetchedAt: 10, state: { state: 'merged' } }];
  await assert.rejects(resumed.accept(merged));
  await rm(temporary, { recursive: true });
  assert.equal(notifications.length, 1);
  await resumed.accept(merged);
  assert.equal(notifications[1].directory, '/main');
  assert.equal(notifications[1].event, 'merged');
  await resumed.stop();
  await writeFile(file, '{');
  const recovered = createMergeFollowRuntime(options);
  await recovered.attach(service);
  assert.equal(await readFile(`${file}.corrupt-100`, 'utf8'), '{');
  await recovered.stop();
  console.log(JSON.stringify({ notifications, updates, saved }));
} finally { await rm(dataDir, { recursive: true, force: true }); }
