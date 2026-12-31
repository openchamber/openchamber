import assert from 'node:assert/strict';
import { mkdtemp, writeFile, rm } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { join, resolve } from 'node:path';
import { pathToFileURL } from 'node:url';

async function exercise(root) {
  const load = name => import(pathToFileURL(resolve(root, `lib/dispatch-results/${name}.js`)));
  const wait = await load('bound-wait');
  const report = await load('report');
  const { createBoundWaitReads, shellOutputTime } = await load('bound-wait-reads');
  const shell = { kind: 'shell', id: 's', alias: 'job', label: ' a   b ', file: 'private', lastOutputAt: 0 };
  const child = { kind: 'subagent', id: 'child', label: 'work' };
  const items = wait.bindWait(['job', 'child'], [shell, child, shell]).items;
  assert.equal(items.length, 2);
  assert.ok(wait.isLive({ id: 'job' }, [shell]));
  assert.ok(!Object.hasOwn(wait.publicWaitItems(items)[0], 'file'));
  const notices = wait.inboxNotices([{ type: 'synthetic', payload: { metadata: { shellID: 's', state: 'done' } } }]);
  const evidence = { notices, jobs: [{ sessionID: 'child', id: 'lost', kind: 'shell', status: 'running' }], shells: new Map() };
  const lines = items.map(item => wait.endedLine(item, evidence));
  const prior = { state: 'waiting', summary: 'test', at: 1, waitingOn: items, episode: { since: 1, reports: 1 }, afterIdleId: '' };
  const parsed = report.sessionReportMetadataSchema.parse({ openchamber: { report: prior } });
  assert.equal(parsed.afterIdleId, null);
  assert.equal(report.nextEpisode(prior, { state: 'needs-decision' }), prior.episode);
  const episodes = [items, [{ id: 'other' }], []].map(waitingOn => report.nextEpisode(prior, { state: 'waiting', at: 2, waitingOn }));
  const dir = await mkdtemp(join(tmpdir(), 'bound-'));
  try {
    const file = join(dir, 'out');
    await writeFile(file, 'data');
    const readers = createBoundWaitReads({
      fetchImpl: async () => Response.json({ status: 'running', file }), timeoutMs: 2000,
      buildOpenCodeUrl: route => route, getOpenCodeAuthHeaders: () => ({}), sharesFilesystem: () => true,
      activityProbe: { fetchActiveSessionStatuses: async () => ({ a: {} }) },
      readOwnWork: async () => ({ items }), entries: () => [{ follow: true, sessionId: 'sid', waiting: { on: items } }],
    });
    const work = await readers.readWork('sid', dir);
    assert.equal(work[0].lastOutputAt, await shellOutputTime(file));
    assert.equal(work[1], items[1]);
    assert.equal(readers.boundWait('sid'), items);
    return { items, lines, episodes, error: wait.bindWait(['bad'], [shell]), listed: report.reportForSessionList(parsed),
      summary: wait.endedText('test', lines, [shell]) };
  } finally { await rm(dir, { recursive: true, force: true }); }
}
assert.deepEqual(await exercise(process.argv[3]), await exercise(process.argv[2]));
console.log('Bound aliases, wait episodes, job notices, shell output and identity match');
