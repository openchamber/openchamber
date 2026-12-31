import assert from 'node:assert/strict';
import { mkdtemp, readFile, rm } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { join, resolve } from 'node:path';
import { pathToFileURL } from 'node:url';
import { setTimeout as pause } from 'node:timers/promises';

async function exercise(root) {
  const load = name => import(pathToFileURL(resolve(root, `lib/${name}.js`)));
  const pr = await load('pr-watch/runtime');
  const { trackedItemKey } = await load('tracked-items/items');
  const urls = ['https://www.github.com/a/b/pull/42/files', 'https://gitlab.example/a/b/c/-/merge_requests/3',
    'https://github.com/a/b/pull/0', 'http://ghe.example/u/repo/pull/4', 'ftp://invalid/a/b/pull/3', null];
  const items = urls.map(pr.parsePullRequestUrl);
  assert.equal(items[0].number, 42);
  assert.equal(items[1].owner, 'a/b');
  const dataDir = await mkdtemp(join(tmpdir(), 'pr-runtime-'));
  let handler;
  const ui = [], routed = [], reads = [];
  const input = { sessionID: 'ses1', directory: '/test', url: urls[0] };
  const key = trackedItemKey(items[0]);
  const options = {
    dataDir, now: () => 10000, quietMs: 1, retryDelayMs: () => 1,
    buildOpenCodeUrl: () => { throw new Error('unexpected HTTP'); }, getOpenCodeAuthHeaders: () => ({}),
    broadcastUiEvent: event => ui.push(event),
    async routeWake(...args) {
      routed.push(args);
      if (routed.length === 1) throw new Error('transient');
      return true;
    },
  };
  const service = {
    trackedItems: { setServerInterest() {}, subscribe(listener) { handler = listener; return () => { handler = null; }; } },
    readers: { async sourceControl(query) {
      reads.push(query);
      return { status: 'ok', pulls: [{ number: 42, state: 'open', title: 'test', headSha: 'before', activity: 3,
        checks: { state: 'failure' }, latestQueueRemoval: null, failedChecks: ['build'], recentActivity: [{ author: 'A' }, { author: 'B' }] }] };
    } },
  };
  const first = pr.createPrWatchRuntime(options);
  const second = pr.createPrWatchRuntime(options);
  try {
    await assert.rejects(first.watch(input), { status: 503 });
    first.attach(service);
    const started = await first.watch(input);
    const waits = await first.listWaits(input.sessionID);
    const snapshot = first.snapshot();
    first.stop();
    second.attach(service);
    assert.equal(second.load(), second.load());
    await second.load();
    assert.deepEqual(second.snapshot(), snapshot);
    const state = { state: 'open', headSha: 'after', checks: { state: 'failure' }, activity: 4, mergeableState: 'behind',
      latestQueueRemoval: { id: 'm', createdAt: new Date(11000).toISOString(), reason: ' <changed> ' } };
    handler([{ key, state: { state: 'closed' }, requestedAt: 9999 }, { key, state, requestedAt: 11000 }]);
    for (let i = 0; i < 200 && second.snapshot().watches.length; i++) await pause(10);
    await second.flush();
    assert.equal(routed.length, 2);
    assert.deepEqual(routed[0], routed[1]);
    assert.deepEqual(routed[0][1].metadata.events, ['checks-failed', 'behind', 'activity', 'queue-removed']);
    assert.deepEqual(routed[0][1].metadata.authors, ['A']);
    assert.deepEqual(JSON.parse(await readFile(join(dataDir, 'pr-watch.json'), 'utf8')).watches, []);
    await second.watch(input);
    second.processPayload({ type: 'session.deleted', properties: { sessionID: input.sessionID } });
    await second.flush();
    assert.deepEqual(second.snapshot().watches, []);
    return { items, reads, ui, waits, started, routed, source: second.waitSource() };
  } finally { second.stop(); first.stop(); await rm(dataDir, { recursive: true, force: true }); }
}
assert.deepEqual(await exercise(process.argv[3]), await exercise(process.argv[2]));
console.log('PR live updates, persisted baselines, stale reads, enriched wake, retry, deletion and GitLab URLs match');
