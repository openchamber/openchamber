import { mkdtemp, rm } from 'node:fs/promises';
import os from 'node:os';
import path from 'node:path';
import { afterEach, beforeEach, expect, it, vi } from 'vitest';
import { ACTION_PARAMETER_NAMES } from '../agent-tool/action-parameters.js';
import { openOrchestrator } from '../orchestrator/database.js';
import { claim, create, settle } from '../pools/queue.js';
import { poolStatus } from '../pools/status.js';
import { createSessionLeadServer } from '../session-lead/server.js';
import { createWorkBoard } from './board.js';
import { followUpsOf } from './squad-items.js';
import { createUserBoard } from './user-board.js';

const owner = 'ses_owner';
const MINUTE = 60_000;
const NOW = 1000 * MINUTE;
let dataDir;
let db;
let server;

beforeEach(async () => {
  vi.useFakeTimers({ toFake: ['Date'] });
  vi.setSystemTime(NOW);
  dataDir = await mkdtemp(path.join(os.tmpdir(), 'user-board-'));
  db = openOrchestrator(dataDir);
});
afterEach(async () => {
  server?.stop();
  server = undefined;
  db.close();
  vi.unstubAllGlobals();
  vi.useRealTimers();
  await rm(dataDir, { recursive: true, force: true });
});

const createError = (message, status) => Object.assign(new Error(message), { status });
const squad = (keys, extra = {}) => create(owner, '/project', { goal: 'Ship', approvedModels: ['p/m'], limit: 8, tasks: keys.map((task) => ({ brief: 'Do it', ...(task.key ? task : { key: task }) })), ...extra });
const idOf = (pool, key) => `${pool.poolId.replace('pool_', 'squad_')}/${key}`;
const taskOf = (pool, key) => pool.tasks.find((item) => item.key === key);
const finish = (pool, key, report, at = NOW) => {
  const item = taskOf(pool, key);
  item.attempt.sessionId = `ses_${key}`;
  item.attempt.report = { knowledge: [], tasks: [], evidence: ['Checked'], ...report };
  settle(pool, item, 'reply');
  item.finishedAt = at;
};
const run = (extra) => ({ id: 'wf_1', name: 'audit', description: 'Audit every route', state: 'completed', agents: [], questions: [], attempt: 1, createdAt: NOW, endedAt: NOW, ...extra });

const stand = ({ pools = [], runs = [], held = [], nodes = [], ...extra } = {}) => {
  const readSquads = (_owner, id) => {
    return {
      squads: pools.filter((pool) => (id ? pool.poolId === id : pool.closedAt === undefined)).map((pool) => ({ pool, status: poolStatus(pool, [], () => null, Date.now()) })),
      closedTasks: pools.filter((pool) => pool.closedAt !== undefined).flatMap(({ tasks }) => tasks.filter(({ state }) => state === 'done')).length,
      followUps: new Set(pools.flatMap(followUpsOf)),
    };
  };
  const board = createWorkBoard({
    database: () => db, createError, readSquads, readRuns: async () => runs,
    readTeam: async () => ({ at: Date.now(), complete: true, members: [], squads: [], totals: { tokens: 5_400_000, cost: 12.5, missingTokens: 0, lead: { tokens: 1000 } } }),
    ...extra,
  });
  const read = createUserBoard({ board, createError, readSquad: (id, poolId) => readSquads(id, poolId).squads, readNodes: () => new Map(nodes), isHeld: (key) => held.includes(key) });
  return { board, read: (lists) => read(owner, { sessionId: owner, lists }) };
};
const ids = ({ items }) => items.map(({ id }) => id);

const member = (sessionId, extra) => ({ sessionId, title: sessionId, state: 'working', stateSince: NOW, assignedAt: NOW, assignments: 1, model: null, tokens: 1, cost: 0, subtree: { tokens: null, cost: null }, wait: null, lastReport: null, machine: null, ...extra });
const teamOf = (...members) => async () => ({ at: NOW, complete: true, members, squads: [], totals: { tokens: 0, cost: 0, missingTokens: 0, lead: { tokens: 0 } } });

it('lists stuck work of every kind first, counts it per squad, and keeps squad tasks out of the agents and the finished', async () => {
  const pool = squad(['asks', 'crash', 'works', 'done', { key: 'later', dependsOn: ['works'] }]);
  for (let i = 0; i < 4; i += 1) claim(pool, new Map());
  finish(pool, 'asks', { summary: 'Which color?', state: 'needs-decision', question: 'Red or blue?' });
  finish(pool, 'crash', { summary: 'Disk is full', state: 'failed' }, NOW - 5 * MINUTE);
  finish(pool, 'done', { summary: 'All green', outcome: 'pass' });
  const { read } = stand({
    pools: [pool], runs: [run({ id: 'wf_ask', state: 'waiting', questions: [{ question: 'Ship it?', askedAt: NOW }] }), run({ id: 'wf_card', state: 'awaiting-approval' }), run({ id: 'wf_runs', state: 'running', startedAt: NOW - MINUTE })],
    readTeam: teamOf(member('ses_works'), member('ses_failed', { state: 'failed', stateSince: NOW - MINUTE }), member('ses_done', { state: 'done', lastReport: { at: NOW, state: 'done', summary: 'Context: long text' } })),
  });
  const { sections, asking, stuckTasks } = await read();
  expect(asking).toBe(2);
  expect(ids(sections.stuck)).toEqual(['ses_failed', idOf(pool, 'crash')]);
  expect(stuckTasks).toEqual({ [pool.poolId]: 1 });
  expect((await read({ waiting: ['ses_asks'] })).waitingTasks).toEqual([{ poolId: pool.poolId, sessionId: 'ses_asks', running: false }]);
  expect(ids(sections.agents)).toEqual(['ses_works', 'wf_runs']);
  expect(ids(sections.finished)).toEqual(['ses_done']);
  expect(JSON.stringify(sections)).not.toContain('Context: long text');
});

it('shows a few rows and the rest on request', async () => {
  const { read } = stand({ runs: Array.from({ length: 30 }, (_, index) => run({ id: `wf_${index}`, endedAt: NOW - index * MINUTE })) });
  const { finished } = (await read()).sections;
  expect(finished).toMatchObject({ total: 30, more: true });
  expect(ids(finished).slice(0, 2)).toEqual(['wf_0', 'wf_1']);
  expect((await read({ finished: 100 })).sections.finished).toMatchObject({ total: 30, more: false });
  expect((await read({ runs: 3 })).sections).toMatchObject({ finished: { total: 0 }, runs: { total: 30, more: true } });
  await expect(read({ finished: 0 })).rejects.toMatchObject({ status: 400 });
});

it('keeps lead decisions in progress, puts silent machines in stuck, and filters before paging', async () => {
  const { read } = stand({ readTeam: teamOf(member('older', { stateSince: 1 }), member('lead', { state: 'needs-decision' }),
    member('vm', { state: 'unknown' }), member('ask', { state: 'needs-decision' })) });
  const { sections } = await read({ agents: 1, waiting: ['ask'] });
  expect(ids(sections.stuck)).toEqual(['vm']);
  expect(ids(sections.agents)).toEqual(['lead']);
  expect(sections.agents.total).toBe(2);
});

it('sums known task tokens by squad before filtering the displayed rows', async () => {
  const pool = squad(['one', 'two']);
  pool.tasks[0].spent = { tokens: 125, cost: 0, missing: false };
  pool.tasks[1].spent = { tokens: 25, cost: 0, missing: false };
  const { read } = stand({ pools: [pool] });
  expect((await read()).squadTokens).toEqual({ [pool.poolId]: 150 });
});

it('names what it could not read next to what it could', async () => {
  const { read } = stand({ runs: [run({ state: 'running' })], readTeam: async () => { throw new Error('offline'); } });
  const answer = await read();
  expect(answer.unread).toEqual(['sessions']);
  expect(answer.sections.agents.total).toBe(1);
});

it('answers the user only: no agent call reaches the board', async () => {
  const row = { id: owner, parentID: null, kind: null, leadDirectory: dataDir, tokens: 1, cost: 1 };
  const changed = [];
  vi.stubGlobal('fetch', async () => Response.json({ data: { id: owner, metadata: { openchamber: { lead: { at: 1 } } }, location: { directory: dataDir } } }));
  server = createSessionLeadServer({
    dataDir, createError, listPools: () => [], readWatch: () => [], isQuiet: () => false, broadcast: (event) => changed.push(event),
    entries: () => [row], complete: () => true, ready: async () => true, indexed: (id) => (id === owner ? row : null),
    resolveSessionDirectory: async () => dataDir, readSessionMetadata: async () => ({ openchamber: { lead: { at: 1 } } }),
    buildOpenCodeUrl: (route) => `http://localhost${route}`, getOpenCodeAuthHeaders: () => ({}),
    listLeads: async () => [{ id: owner, directory: dataDir }], pendingRequests: () => ({}),
    readInstanceSettings: async () => ({ leadsAutoCompact: false }), readWaits: async () => [], readPoolStatus: () => [],
    executeControl: async () => ({ sessions: [] }),
  });
  server.observeDelegations(() => [], async () => {});
  expect(await server.actions.execute('lead.boardView', { sessionId: owner }, null)).toMatchObject({ sessionId: owner, stuckTasks: {} });
  await expect(server.actions.execute('lead.boardView', { sessionId: owner }, owner)).rejects.toMatchObject({ status: 403 });
  expect(ACTION_PARAMETER_NAMES.has('lead.boardView')).toBe(false);
});

it('leaves work that waits for the user in its session out of every section, and still tells the lead about it', async () => {
  const pool = squad(['local', 'remote', 'other', 'works']);
  for (let i = 0; i < 4; i += 1) claim(pool, new Map());
  for (const key of ['local', 'remote', 'other', 'works']) taskOf(pool, key).attempt.sessionId = `ses_${key}`;
  for (const key of ['remote', 'other']) taskOf(pool, key).attempt.placed = { nodeId: 'node1', name: 'VM' };
  const { board, read } = stand({
    pools: [pool], held: ['ses_local', 'node1:ses_remote', 'ses_other'], nodes: [['ses_member', 'node2']],
    readTeam: teamOf(member('ses_member', { state: 'blocked', machine: 'VM' })),
  });
  const { asks, sections } = await read();
  expect(asks.map(({ sessionId, nodeId }) => [sessionId, nodeId]).sort()).toEqual([['ses_local', null], ['ses_member', 'node2'], ['ses_remote', 'node1']]);
  expect(sections.agents.total).toBe(0);
  expect(sections.stuck.total).toBe(0);
  const { items } = await board.items(owner);
  expect(items.find(({ sessionId }) => sessionId === 'ses_member')).toMatchObject({ cause: { code: 'asksInSession' } });
});
