import { mkdtemp, rm } from 'node:fs/promises';
import os from 'node:os';
import path from 'node:path';
import { afterEach, beforeEach, expect, it, vi } from 'vitest';
import { claim, create } from '../pools/queue.js';
import { poolStatus } from '../pools/status.js';
import { createSessionLeadServer } from './server.js';
import { createSessionIndex } from '../session-index/index.js';
import { createSession } from '../openchamber-sessions/create-session.js';
import { createOpenChamberControlService } from '../openchamber-control/service.js';
import { createPoolRuntime } from '../pools/runtime.js';

const owner = 'ses_owner';
const MINUTE = 60_000;
const NOW = 100 * MINUTE;
let dataDir;
let server;

beforeEach(async () => {
  vi.useFakeTimers({ toFake: ['Date'] });
  vi.setSystemTime(NOW);
  dataDir = await mkdtemp(path.join(os.tmpdir(), 'lead-team-'));
});
afterEach(async () => {
  server?.stop();
  server = undefined;
  vi.unstubAllGlobals();
  vi.useRealTimers();
  await rm(dataDir, { recursive: true, force: true });
});

const child = (id, extra = {}) => ({ id, parentID: owner, kind: 'operator-child', title: id, leadDirectory: null, created: 1, idle: 0, tokens: 10, cost: 1, ...extra });
const start = async ({ rows = [], waits = [], pools = [], delegations = [], ready = true, connect = true, sources = {} } = {}) => {
  const state = { ready };
  const all = [{ id: owner, parentID: null, kind: null, title: 'Lead', leadDirectory: dataDir, tokens: 1000, cost: 50 }, ...rows];
  vi.stubGlobal('fetch', async () => Response.json({ data: {} }));
  server = createSessionLeadServer({
    dataDir, createError: (message, status) => Object.assign(new Error(message), { status }),
    listPools: () => [], readWatch: () => [], isQuiet: () => false,
    entries: () => all, complete: () => state.ready, ready: async () => state.ready, indexed: (id) => all.find((row) => row.id === id) ?? null,
    resolveSessionDirectory: async () => dataDir,
    readSessionMetadata: async (id) => (id === owner ? { openchamber: { lead: { at: 1 } } } : {}),
    buildOpenCodeUrl: (route) => `http://localhost${route}`, getOpenCodeAuthHeaders: () => ({}),
    listLeads: async () => [{ id: owner, directory: dataDir }], pendingRequests: () => ({}),
    readInstanceSettings: async () => ({ leadsAutoCompact: false }),
    readWaits: async () => waits, readPoolStatus: () => pools,
    ...sources,
  });
  server.observeDelegations(() => delegations, async () => {});
  const read = () => server.actions.execute('lead.team', {}, owner);
  if (connect) {
    server.onStreamStatus({ type: 'connect' });
    await vi.waitFor(async () => expect((await read()).complete).toBe(state.ready));
    // Waiting moves the faked clock.
    vi.setSystemTime(NOW);
  }
  return { read, state, member: async (id, machine = null) => (await read()).members.find((row) => row.sessionId === id && row.machine === machine) };
};
const status = (sessionID, type) => ({ type: 'session.status', properties: { sessionID, status: { type } } });
const busy = (id) => server.processPayload(status(id, 'busy'), dataDir);
const report = (sessionID, state, { text = 'Result', origin, wait, id = `${sessionID}-${state}-${Date.now()}` } = {}) => server.recordReport(owner, id, {
  text: `<openchamber-session sessionID="${sessionID}">\nStatus: ${state}\n${text}\n</openchamber-session>`,
  metadata: { source: 'openchamber-session', sessionID, state: 'completed', status: state, origin, wait },
});
const waitingEntry = (sessionId, ageMinutes, extra = {}) => ({
  id: `dispatch-${sessionId}`, parentSessionId: owner, sessionId, dispatchedAt: 1, follow: true,
  waiting: { since: NOW - ageMinutes * MINUTE, at: NOW, minutes: 60, first: 20, reports: 3, waitingFor: 'the build', summary: 'Building', checkIns: 0, ...extra },
});
const node = { id: 'node1', name: 'Linux' };

it('shows a newly created ownWork session on the very next board read without a stream event', async () => {
  const root = { id: owner, directory: dataDir, metadata: { openchamber: { lead: { at: 1 } } } };
  const index = createSessionIndex({
    listPage: async () => ({ data: [root], next: null }), readArchiveOverlay: async () => null,
    getSession: async () => { throw new Error('No refresh before the next call'); },
  });
  await index.rebuild();
  await start({ connect: false, sources: { indexed: index.get, entries: index.tree } });
  const client = { session: { create: async input => ({ ...input, id: 'ses_new', time: { created: NOW } }), synthetic: async () => {} } };
  const service = createOpenChamberControlService({
    leadActions: server.actions, poolRuntime: { readCaller: async () => root },
    dispatchResults: { register: async () => ({ id: 'dispatch' }) },
    sessionService: {
      create: async (payload, options) => ({
        sessionId: await createSession({ client, directory: dataDir, ...options, title: payload.title, indexCreated: index.created }),
        directory: dataDir, assignmentId: 'msg_start', promptDispatched: true,
      }),
    },
  });
  const context = { contextSessionId: owner };
  const { sessionId: id } = await service.execute('session.create', {
    title: 'Tracked', outcome: 'Verify delivery', authority: 'Read only',
  }, dataDir, context);
  const result = await service.execute('lead.board', {}, dataDir, context);
  expect(result.board).toContain(id);
  expect(result.board).toContain('Tracked');
  expect(index.get(id).parentID).toBe(owner);
});

it('shows a created squad on the very next board read before a worker starts', async () => {
  vi.useFakeTimers();
  const runtime = createPoolRuntime({ dataDir, local: {}, machines: () => null, changed() {},
    enabled: async () => true, ownerDirectory: async () => dataDir });
  try {
    await start({ connect: false, sources: { readSquads: runtime.squads } });
    const { squadId } = await runtime.executeAction('squad.create', { squad: {
      goal: 'Verify delivery', authority: 'Read only', approvedModels: ['fixture/model'],
    } }, owner);
    const result = await server.actions.execute('lead.board', {}, owner);
    expect(result.board).toContain(squadId);
  } finally {
    runtime.shutdown();
  }
});

it('uses the ordinary board and rejects lead commands for a child with a copied mark', async () => {
  const executeControl = vi.fn(async () => ({ sessions: [] }));
  await start({ connect: false, rows: [child('ses_child')], sources: {
    executeControl, readSessionMetadata: async () => ({ openchamber: { lead: { at: 1 } } }),
  } });
  await server.actions.execute('lead.board', {}, 'ses_child');
  expect(executeControl).toHaveBeenCalledWith('session.list', { mine: true }, undefined, { contextSessionId: 'ses_child' });
  await expect(server.actions.execute('lead.team', {}, 'ses_child')).rejects.toMatchObject({ status: 409 });
});
const delegation = (sessionId, extra = {}) => ({ sessionId, nodeId: node.id, parentSessionId: owner, recipient: { kind: 'session', sessionId: owner }, createdAt: new Date(1).toISOString(), closedAt: null, title: 'Remote work', ...extra });

it('shows a registration problem on the affected board item until recovery', async () => {
  const waits = [{ id: 'dispatch-1', parentSessionId: owner, sessionId: 'ses_one', dispatchedAt: NOW, deliveryProblem: true }];
  const { member } = await start({ rows: [child('ses_one')], waits });
  const item = () => server.actions.execute('lead.board', { item: 'ses_one' }, owner);
  expect(JSON.stringify(await item())).toContain('Retrying automatically');
  waits.pop();
  expect((await member('ses_one')).lastReport).toBeNull();
});

it('places every member in one state and counts them', async () => {
  const shell = { kind: 'shell', id: 'sh_1', label: 'bun run build' };
  const { read, member } = await start({
    rows: ['works', 'asks', 'waits', 'stuck', 'gaveup', 'over', 'held', 'done', 'failed', 'decides', 'free'].map((id) => child(id, { model: 'p/m', idle: 5 })),
    waits: [
      waitingEntry('waits', 39, { on: [shell, { ...shell, id: 'sh_0', ended: true }] }),
      waitingEntry('stuck', 5, { blocked: true }),
      waitingEntry('gaveup', 90, { escalated: true }),
      waitingEntry('over', 40),
      { id: 'h', parentSessionId: owner, sessionId: 'held', dispatchedAt: 1, held: { since: NOW - MINUTE, bodies: ['x'] } },
      { ...waitingEntry('free', 90), remoteOwner: { hub: 'other', hubLabel: 'Other' } },
    ],
  });
  for (const [id, state] of [['done', 'done'], ['failed', 'failed'], ['decides', 'needs-decision']]) report(id, state, { text: 'x '.repeat(400) });
  busy('works');
  busy('asks');
  server.waitingPage({ type: 'waiting', sessionId: 'asks', callId: 'page' });

  const { members, totals } = await read();
  expect(Object.fromEntries(members.map(({ sessionId, state }) => [sessionId, state]))).toEqual({
    works: 'working', asks: 'blocked', waits: 'waiting', stuck: 'blocked', gaveup: 'idle', over: 'waiting', held: 'waiting',
    done: 'done', failed: 'failed', decides: 'needs-decision', free: 'idle',
  });
  expect(totals).toMatchObject({ members: 11, working: 1, blocked: 2, waiting: 3, done: 1, failed: 1, needsDecision: 1, idle: 2, unknown: 0 });
  expect(await member('waits')).toMatchObject({
    model: 'p/m', stateSince: NOW - 39 * MINUTE, idle: false,
    wait: { for: 'the build', ageMinutes: 39, firstEstimate: 20, estimate: 60, reports: 3, running: ['shell sh_1 (bun run build)'] },
  });
  expect(await member('over')).toMatchObject({ state: 'waiting', wait: { ageMinutes: 40 } });
  expect(await member('held')).toMatchObject({ wait: { firstEstimate: null, ageMinutes: 1 } });
  expect(await member('free')).toMatchObject({ idle: true, stateSince: 5, wait: undefined });
  expect((await member('done')).lastReport.summary.length).toBeLessThanOrEqual(240);
});

it('shows the wait of a child whose turn is still open by its first estimate and its first report', async () => {
  const entry = waitingEntry('ses_a', 69);
  const { waiting, ...row } = entry;
  const { member } = await start({ rows: [child('ses_a'), child('ses_b')], waits: [
    { ...row, episode: { ...waiting, first: 3, minutes: 12, reports: 2, openTurn: NOW } },
    { ...waitingEntry('ses_b', 69), waiting: undefined, episode: { ...waiting, first: 3 } },
  ] });
  busy('ses_a');
  busy('ses_b');
  expect(await member('ses_a')).toMatchObject({ state: 'working', wait: { for: 'the build', ageMinutes: 69, firstEstimate: 3, estimate: 12, reports: 2 } });
  // A wait set aside for a question is no wait while the child has not said so again.
  expect(await member('ses_b')).toMatchObject({ state: 'working', wait: undefined });
});

it('does not call a reused child done until it reports on its newest assignment', async () => {
  const { member } = await start({ rows: [child('ses_a')] });
  server.actions.assign(owner, 'msg_1', 'ses_a', 'track', NOW - 10);
  report('ses_a', 'done');
  expect(await member('ses_a')).toMatchObject({ state: 'done', assignmentId: 'msg_1', trackId: 'track' });
  server.actions.assign(owner, 'msg_2', 'ses_a', null, NOW + 10);
  expect(await member('ses_a')).toMatchObject({ state: 'idle', assignmentId: 'msg_2', trackId: null, lastReport: { state: 'done' } });
  vi.setSystemTime(NOW + 20);
  report('ses_a', 'done');
  expect((await member('ses_a')).state).toBe('done');
});

it('lists direct children only, sums what is below them and counts every session once', async () => {
  const { read, member } = await start({ rows: [
    child('ses_a'), child('ses_sub', { parentID: 'ses_a', kind: null }), child('ses_deep', { parentID: 'ses_sub', kind: null, cost: undefined }),
    child('ses_worker', { kind: 'workflow-agent', poolId: 'pool_1', tokens: 7 }),
    child('ses_old', { archived: 5, tokens: 3 }),
  ] });
  busy('ses_deep');
  const { members, totals } = await read();
  expect(members.map(({ sessionId }) => sessionId)).toEqual(['ses_a']);
  expect(await member('ses_a')).toMatchObject({ state: 'waiting', tokens: 10, subtree: { agents: 2, active: 1, tokens: 20, cost: 1 } });
  expect(totals).toMatchObject({ members: 1, tokens: 40, cost: 4, missingTokens: 0, missingCost: 1, lead: { tokens: 1000, cost: 50 } });
});

it('keeps a machine\'s child apart from a local one with the same id, and never calls an unseen one idle', async () => {
  const { read, member } = await start({ rows: [child('ses_a')], delegations: [delegation('ses_a'), delegation('ses_closed', { closedAt: new Date(2).toISOString() })] });
  expect(await member('ses_a')).toMatchObject({ state: 'idle' });
  expect(await member('ses_a', node.id)).toMatchObject({ state: 'unknown', idle: false, title: 'Remote work', model: null, tokens: null });
  expect((await read()).members).toHaveLength(2);

  server.observeRemote(status('ses_a', 'busy'), node.id, owner);
  vi.setSystemTime(NOW + 5);
  server.observeRemote({ type: 'session.updated', properties: { sessionID: 'ses_a', info: {
    cost: 2, tokens: { input: 5, output: 0, reasoning: 0, cache: { read: 0, write: 0 } },
  } } }, node.id, owner);
  expect(await member('ses_a', node.id)).toMatchObject({ state: 'working', lastProgressAt: NOW + 5, tokens: 5, cost: 2 });
  expect(await member('ses_a')).toMatchObject({ state: 'idle', tokens: 10 });
});

it('shows the remote last reply only when this machine received it', async () => {
  await start({ delegations: [delegation('ses_remote')] });
  const read = () => server.actions.execute('lead.board', { item: 'ses_remote' }, owner);
  const metadata = { source: 'openchamber-session', sessionID: 'ses_remote', state: 'error', origin: node };
  server.recordReport(owner, 'old', { text: 'The session failed.', metadata });
  expect((await read()).item).toContain('Last assistant message unavailable on this server');
  server.actions.assign(owner, 'msg_remote', `${node.id}:ses_remote`, null, NOW - 1);
  const assignment = { id: 'msg_remote', started: NOW - 1, ended: NOW };
  server.recordReport(owner, 'new', { text: 'Previous text and new reply', metadata: { ...metadata, assignment, lastReply: 'Only the new reply' } });
  const { item } = await read();
  expect(item).toContain('Only the new reply');
  expect(item).not.toMatch(/Previous text|Last report/);
});

it('reads a remote wait from the report that carries it and leaves the estimate unknown without it', async () => {
  const { member } = await start({ delegations: [delegation('ses_new'), delegation('ses_older')] });
  const wait = { since: NOW - 40 * MINUTE, at: NOW, minutes: 60, first: 20, reports: 2, waitingFor: 'the build' };
  report('ses_new', 'waiting', { origin: node, wait });
  report('ses_older', 'waiting', { origin: node });
  expect(await member('ses_new', 'Linux')).toMatchObject({ state: 'waiting', wait: { for: 'the build', ageMinutes: 40, firstEstimate: 20, reports: 2 } });
  expect(await member('ses_older', 'Linux')).toMatchObject({ state: 'waiting', stateSince: NOW, wait: { firstEstimate: null, since: null } });
  vi.setSystemTime(NOW + 1);
  report('ses_new', 'waiting', { origin: node, wait: { ...wait, escalated: true } });
  expect((await member('ses_new', 'Linux')).state).not.toBe('waiting');
});

it('falls back to the idle time until this server sees a step', async () => {
  const row = child('ses_a', { idle: NOW - MINUTE });
  const { member } = await start({ rows: [row] });
  expect((await member('ses_a')).lastProgressAt).toBe(NOW - MINUTE);
  server.usageChanged(row);
  expect((await member('ses_a')).lastProgressAt).toBe(NOW);
});

it('carries a squad\'s limit and why its tasks wait without adding its spend', async () => {
  const pool = create(owner, '/project', { goal: 'Ship', approvedModels: ['p/m'], limit: 2, tasks: [
    { key: 'build', brief: 'Build' }, { key: 'check', brief: 'Check', dependsOn: ['build'] },
  ] });
  claim(pool, new Map());
  pool.tasks[0].attempt.sessionId = 'ses_worker';
  const { read } = await start({
    rows: [child('ses_worker', { kind: 'workflow-agent', poolId: pool.poolId, tokens: 7 })],
    pools: [poolStatus(pool, [], () => ({ tokens: 7, cost: 1 }), NOW)],
  });
  const team = await read();
  expect(team.totals).toMatchObject({ members: 0, tokens: 7 });
  expect(team.squads).toMatchObject([{ squadId: pool.poolId.replace('pool_', 'squad_'), limit: 2, queued: 1, claimable: 0, tokens: 7,
    waiting: [{ key: 'check', reasons: [{ reason: 'dependency', key: 'build', state: 'running' }] }] }]);
});

it('says its answer is incomplete before the index is ready and refuses a session that is not a lead', async () => {
  const { read } = await start({ rows: [child('ses_a')], ready: false, connect: false });
  expect(await read()).toMatchObject({ complete: false, totals: { unknown: 1, idle: 0 } });
  await expect(server.actions.execute('lead.team', {}, 'ses_a')).rejects.toMatchObject({ status: 409 });
  await expect(server.actions.execute('lead.team', { sessionId: owner }, null)).rejects.toMatchObject({ status: 400 });
});

it('shows output times without paths or an estimate-based diagnosis', async () => {
  const on = [
    { kind: 'shell', id: 'sh_1', label: 'build', lastOutputAt: NOW - 10, file: '/private/out', directory: '/private' },
    { kind: 'shell', id: 'sh_2', label: 'verify', lastOutputAt: NOW - 5 },
  ];
  const { member } = await start({ rows: [child('ses_a')], waits: [waitingEntry('ses_a', 720, { first: undefined, minutes: undefined, on })] });
  const row = await member('ses_a');
  expect(row.state).toBe('waiting');
  expect(row).not.toHaveProperty('hung');
  expect(row).not.toHaveProperty('stalled');
  expect(row.wait).toMatchObject({ lastOutputAt: NOW - 5, firstEstimate: null, estimate: null, ageMinutes: 720 });
  expect(row.wait.on[0]).toEqual({ kind: 'shell', id: 'sh_1', label: 'build', lastOutputAt: NOW - 10 });
});
