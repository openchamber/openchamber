import { mkdtemp, rm } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { expect, it, vi } from 'vitest';
import { createLeadJournal } from './journal.js';
import { createRoster } from './roster.js';
import { createLeadTeam } from './team.js';
import { createReviewSessions } from './review-session.js';
import { createSessionIndexRuntime } from '../session-index/runtime.js';
import { summarizeRun } from '../workflows/engine/report.js';
import { createWatchRuntime } from '../watch/runtime.js';

it('releases the last-work check after a remote job ends or the disconnected machine never returns', async () => {
  vi.useFakeTimers();
  const team = createLeadTeam({
    indexed: id => ({ id, leadDirectory: '/repo' }),
    roster: { ancestor: () => 'lead', transition() {}, drop() {} },
    probe: { fetchAllRunningBackgroundJobs: async () => [] },
    strategy: { start() {}, checkpoint() {}, pause() {}, stop() {} },
    overview: { cancel() {}, stop() {} },
  });
  const job = (node, status, sessionID = 'worker') => team.background.observe({ data: { info: {
    id: 'build', sessionID, status, kind: 'shell', time: { started: Date.now() },
  } } }, node);
  const dataDir = await mkdtemp(join(tmpdir(), 'lead-jobs-'));
  const sent = [];
  const watch = createWatchRuntime({
    dataDir, lead: { known: () => true, check: async () => true }, archiveState: async () => 'active',
    send: async message => sent.push(message.text),
    readWork: async owner => {
      const snapshot = team.working(owner);
      return snapshot && { busy: snapshot.busy, completed: [] };
    },
  });
  team.watchWork(watch.workChanged);
  try {
    await team.background.recover();
    job(undefined, 'running', 'lead');
    job(undefined, 'completed', 'lead');
    await watch.reconcile();
    await watch.reconcile();
    expect(sent).toEqual([]);
    job('first', 'running');
    job('second', 'running');
    team.dropNode('first');
    team.dropNode('second');
    expect(team.working('lead')).toBeNull();
    job('first', 'completed');
    expect(team.working('lead')).toBeNull();
    job('second', 'running');
    expect(team.working('lead')).toMatchObject({ busy: true });
    job('second', 'completed');
    expect(team.working('lead')).toEqual({ busy: false, jobs: false });
    await vi.advanceTimersByTimeAsync(1);
    await watch.reconcile();
    expect(sent).toEqual(['The last work you had running stopped.']);
    job('first', 'running');
    team.dropNode('first');
    team.background.connected('first');
    await vi.advanceTimersByTimeAsync(1);
    await watch.reconcile();
    expect(sent).toHaveLength(2);
    job('first', 'running');
    team.dropNode('first');
    await vi.advanceTimersByTimeAsync(61_000);
    expect(team.working('lead')).toEqual({ busy: false, jobs: false });
    expect(sent).toHaveLength(3);
  } finally {
    watch.stop();
    team.background.stop();
    vi.useRealTimers();
    await rm(dataDir, { recursive: true, force: true });
  }
});

it('commits only changed workflow members, and retries an entire failed batch', async () => {
  const dir = await mkdtemp(join(tmpdir(), 'lead-workers-'));
  const journal = createLeadJournal(dir, Error);
  try {
    const db = journal.database();
    const changed = vi.fn();
    const roster = createRoster(journal, changed);
    const run = { id: 'run', parentSessionId: 'owner', steps: [], questions: [], logs: [],
      agents: Array.from({ length: 200 }, (_, i) => ({
        node: { nodeId: 'peer', name: 'Peer' }, sessionId: `worker${i}`, label: `Task ${i}`, startedAt: 1,
      })) };
    const publish = () => roster.workflow('owner', summarizeRun(run), run);
    publish();
    const writes = () => db.get('SELECT total_changes() AS n').n;
    const baseline = writes();
    run.agents[3].endedAt = 2;
    publish();
    publish();
    expect(writes() - baseline).toBe(1);
    expect(roster.parent('peer:worker3')).toBeUndefined();
    expect(roster.parent('peer:worker4')).toBe('owner');
    db.exec(`CREATE TRIGGER fail_one BEFORE UPDATE ON lead_workers WHEN NEW.session='worker6'
      BEGIN SELECT RAISE(ABORT,'write failed'); END`);
    run.agents[5].endedAt = 3;
    run.agents[6].endedAt = 4;
    expect(publish).toThrow(/write failed/);
    expect(roster.parent('peer:worker5')).toBe('owner');
    expect(changed).toHaveBeenCalledTimes(2);
    db.exec('DROP TRIGGER fail_one');
    publish();
    expect(db.get('SELECT COUNT(*) AS n FROM lead_workers WHERE settled=1').n).toBe(3);
    expect(changed).toHaveBeenCalledTimes(3);
  } finally {
    journal.close();
    await rm(dir, { recursive: true, force: true });
  }
});

it('recovers the first lead and moves only the busy and background descendants of the changed branch', async () => {
  let enabled = false;
  let parent = 'first';
  const live = vi.fn(async () => Array.from({ length: 1000 }, (_, i) => `busy${i}`));
  const probe = { fetchAllRunningBackgroundJobs: vi.fn(async () => [
    { id: 'work', sessionID: 'busy3', startedAt: Date.now(), kind: 'shell' },
  ]) };
  const indexed = vi.fn(id => {
    if (id === 'first' || id === 'second') return { id, leadDirectory: '/project' };
    if (id === 'branch') return { id, parentID: parent, leadDirectory: null };
    return { id, parentID: id === 'busy3' ? 'branch' : 'first', leadDirectory: null };
  });
  const team = createLeadTeam({ hasLeads: () => enabled, indexed, live, probe, ready: async () => true,
    leads: async () => [], pendingRequests: () => ({}), isQuiet: () => false,
    strategy: { pause() {}, start() {}, stop() {}, checkpoint() {} }, overview: { cancel() {}, stop() {} } });
  try {
    await team.recover();
    expect(live).not.toHaveBeenCalled();
    expect(probe.fetchAllRunningBackgroundJobs).not.toHaveBeenCalled();
    enabled = true;
    await team.recover();
    expect(team.background.snapshot('first').observedBackgroundOwners).toBe(1);
    indexed.mockClear();
    parent = 'second';
    team.indexChanged('branch');
    expect(indexed.mock.calls.length).toBeLessThan(12);
    expect(team.background.snapshot('second').observedBackgroundOwners).toBe(1);
    expect(team.background.snapshot('first').observedBackgroundOwners).toBe(0);
  } finally {
    team.disconnect();
  }
});

it('finds expired private reviews on later index pages and retries failed deletion without another scan', async () => {
  vi.useFakeTimers();
  const expired = { id: 'old', agent: 'openchamber-private-review', metadata: {
    hidden: true, openchamber: { kind: 'lead-review', expires: 1 },
  } };
  const controller = new AbortController();
  const pages = [];
  let attempts = 0;
  vi.stubGlobal('fetch', async (url, init) => {
    if (init.method === 'DELETE') return new Response(null, { status: ++attempts === 1 ? 503 : 204 });
    if (url.endsWith('/old')) return Response.json({ data: expired });
    pages.push(url);
    return Response.json(pages.length === 1 ? { data: [{ id: 'ordinary' }], cursor: { next: 'two' } } : { data: [expired] });
  });
  const options = { buildOpenCodeUrl: route => `http://localhost${route}`, getOpenCodeAuthHeaders: () => ({}) };
  const reviews = createReviewSessions({ ...options, hide() {} });
  const { index } = createSessionIndexRuntime({ ...options, observeHidden: reviews.observe, hiddenSessions: new Set(),
    globalEventHub: { subscribeStatus() {} }, readArchiveOverlay: async () => ({}) });
  try {
    reviews.connect(controller.signal);
    expect(await index.rebuild()).toBe(true);
    await vi.advanceTimersByTimeAsync(31000);
    expect(pages).toHaveLength(2);
    expect(pages[1]).toContain('cursor=two');
    expect(attempts).toBe(2);
  } finally {
    controller.abort();
    vi.unstubAllGlobals();
    vi.useRealTimers();
  }
});
