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
import { landingItems } from './landing-items.js';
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
  const reads = [];
  const readSquads = (_owner, id) => {
    if (id) reads.push(id);
    return {
      squads: pools.filter((pool) => (id ? pool.poolId === id : pool.closedAt === undefined)).map((pool) => ({ pool, status: poolStatus(pool, [], () => null, Date.now()) })),
      closed: pools.filter((pool) => pool.closedAt !== undefined).map(({ poolId, revision }) => ({ poolId, revision })),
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
  return { board, reads, read: (lists) => read(owner, { sessionId: owner, lists }) };
};
const ids = ({ items }) => items.map(({ id }) => id);

it('puts what waits for the lead and what stopped first, and leaves the cards of the user to the panel', async () => {
  const pool = squad(['asks', 'crash', 'works', 'done', { key: 'later', dependsOn: ['works'] }]);
  for (let i = 0; i < 4; i += 1) claim(pool, new Map());
  finish(pool, 'asks', { summary: 'Which color?', state: 'needs-decision', question: 'Red or blue?' });
  finish(pool, 'crash', { summary: 'Disk is full', state: 'failed' }, NOW - 5 * MINUTE);
  finish(pool, 'done', { summary: 'All green', outcome: 'pass' });
  const { read } = stand({ pools: [pool], runs: [run({ id: 'wf_ask', state: 'waiting', questions: [{ question: 'Ship it?', askedAt: NOW }] }), run({ id: 'wf_card', name: 'set-daily-cap', state: 'awaiting-approval' })] });
  const { sections, asking } = await read();
  expect(asking).toBe(2);
  expect(ids(sections.stuck)).toEqual([idOf(pool, 'crash'), idOf(pool, 'asks')]);
  expect(sections.stuck.items[1]).toMatchObject({ state: 'needs decision', cause: { code: 'needsLead' }, said: 'Red or blue?', task: { poolId: pool.poolId, key: 'asks' } });
  expect(ids(sections.working)).toEqual([idOf(pool, 'works')]);
  expect(sections.planned.items).toMatchObject([{ id: idOf(pool, 'later'), cause: { code: 'dependsOn' } }]);
  expect(ids(sections.done)).toEqual([idOf(pool, 'done')]);
});

it('shows a few rows, the rest on request, and counts what the lead counts', async () => {
  const keys = Array.from({ length: 30 }, (_, index) => `t${index}`);
  const open = squad(keys);
  const closed = squad(keys.slice(0, 8));
  for (const pool of [open, closed]) pool.tasks.forEach(({ key }, index) => { claim(pool, new Map()); finish(pool, key, { summary: 'Made it', outcome: 'pass' }, NOW - index * MINUTE - (pool === closed ? 1000 : 0)); });
  closed.closedAt = NOW;
  const { read, board, reads } = stand({ pools: [open, closed] });
  const { sections: { done } } = await read();
  expect(done).toMatchObject({ total: 38, more: true });
  expect(ids(done)).toEqual([idOf(open, 't0'), idOf(closed, 't0'), idOf(open, 't1'), idOf(closed, 't1'), idOf(open, 't2')]);
  expect((await board.execute(owner, {})).board).toContain('38 landed');
  const before = reads.length;
  const all = (await read({ done: 100 })).sections.done;
  expect(all).toMatchObject({ total: 38, more: false });
  expect(new Set(ids(all)).size).toBe(38);
  expect(reads.length).toBe(before);
  await expect(read({ done: 0 })).rejects.toMatchObject({ status: 400 });
});

it('gives the machine a task runs on, also after its attempt ended', async () => {
  const pool = squad(['far', 'ended', 'near']);
  for (let i = 0; i < 3; i += 1) claim(pool, new Map());
  Object.assign(taskOf(pool, 'far').attempt, { sessionId: 'ses_far', placed: { nodeId: '0123456789ab', name: 'vm' } });
  const { read } = stand({ pools: [pool] });
  const { items } = (await read()).sections.working;
  const row = (key) => items.find(({ id }) => id === idOf(pool, key));
  expect(row('far')).toMatchObject({ machine: 'vm', nodeId: '0123456789ab', sessionId: 'ses_far' });
  expect(row('near')).toMatchObject({ machine: null, nodeId: null });
});

it('names what it could not read next to what it could', async () => {
  const pool = squad(['works']);
  claim(pool, new Map());
  const { read } = stand({ pools: [pool], readTeam: async () => { throw new Error('offline'); } });
  const answer = await read();
  expect(answer.unread).toEqual(['sessions']);
  expect(answer.sections.working.total).toBe(1);
});

it('answers the user only: no agent call reaches the board or the cap', async () => {
  const row = { id: owner, parentID: null, kind: null, leadDirectory: dataDir, tokens: 1, cost: 1 };
  const setCap = vi.fn(async (id, cap) => ({ id, cap }));
  const changed = [];
  vi.stubGlobal('fetch', async () => Response.json({ data: { id: owner, metadata: { openchamber: { lead: { at: 1 } } }, location: { directory: dataDir } } }));
  server = createSessionLeadServer({
    dataDir, createError, listPools: () => [], readWatch: () => [], isQuiet: () => false, broadcast: (event) => changed.push(event),
    entries: () => [row], complete: () => true, ready: async () => true, indexed: (id) => (id === owner ? row : null),
    resolveSessionDirectory: async () => dataDir, readSessionMetadata: async () => ({ openchamber: { lead: { at: 1 } } }),
    buildOpenCodeUrl: (route) => `http://localhost${route}`, getOpenCodeAuthHeaders: () => ({}),
    listLeads: async () => [{ id: owner, directory: dataDir }], pendingRequests: () => ({}),
    readInstanceSettings: async () => ({ leadsAutoCompact: false }), readWaits: async () => [], readPoolStatus: () => [],
    budgets: () => ({ setCap, view: async () => ({ sessions: new Map(), limits: new Map(), cap: [], costs: [], held: false, figures: null }) }),
    executeControl: async () => ({ sessions: [] }),
  });
  server.observeDelegations(() => [], async () => {});
  expect(await server.actions.execute('lead.setCap', { sessionId: owner, cap: { tokens: 5 } }, null)).toEqual({ id: owner, cap: { tokens: 5 } });
  expect(await server.actions.execute('lead.boardView', { sessionId: owner }, null)).toMatchObject({ sessionId: owner, budget: null });
  for (const action of ['lead.setCap', 'lead.boardView']) {
    await expect(server.actions.execute(action, { sessionId: owner, cap: { off: true } }, owner)).rejects.toMatchObject({ status: 403 });
    expect(ACTION_PARAMETER_NAMES.has(action)).toBe(false);
  }
  expect(setCap).toHaveBeenCalledTimes(1);
});

it('says that returned work went silent, not only that it was returned', () => {
  const item = { id: 'squad_1/fix', kind: 'task', title: 'Fix', state: 'working', stuck: true, since: 1, why: 'no sign of work for 90 min', cause: { code: 'silent', at: 5 } };
  const view = { records: [{ item: item.id, state: 'returned', at: 9, returns: 2, why: 'tests failed' }], branches: new Map(), copies: [] };
  expect(landingItems([item], view)[0]).toMatchObject({ state: 'returned', stuck: true, cause: { code: 'silent', at: 5 }, said: 'tests failed', why: 'return 2, tests failed; no sign of work for 90 min' });
  expect(landingItems([{ ...item, stuck: false }], view)[0].cause).toEqual({ code: 'returned', count: 2 });
});

it('leaves work that waits for the user in its session out of every section, and still tells the lead about it', async () => {
  const pool = squad(['local', 'remote', 'other', 'works']);
  for (let i = 0; i < 4; i += 1) claim(pool, new Map());
  for (const key of ['local', 'remote', 'other', 'works']) taskOf(pool, key).attempt.sessionId = `ses_${key}`;
  for (const key of ['remote', 'other']) taskOf(pool, key).attempt.placed = { nodeId: 'node1', name: 'VM' };
  const member = { sessionId: 'ses_member', title: 'Docs', state: 'blocked', stateSince: NOW, assignedAt: NOW, assignments: 1, model: null, tokens: 1, cost: 0, subtree: { tokens: null, cost: null }, wait: null, lastReport: null, machine: 'VM', hung: false };
  const { board, read } = stand({
    pools: [pool], held: ['ses_local', 'node1:ses_remote', 'ses_other'], nodes: [['ses_member', 'node2']],
    readLandings: async () => ({ records: [{ item: idOf(pool, 'local'), state: 'returned', at: NOW, returns: 1, why: 'tests failed' }], branches: new Map(), copies: [] }),
    readTeam: async () => ({ at: NOW, complete: true, members: [member], squads: [], totals: { tokens: 0, cost: 0, missingTokens: 0, lead: { tokens: 0 } } }),
  });
  const { asks, sections } = await read();
  expect(asks.map(({ sessionId, nodeId }) => [sessionId, nodeId]).sort()).toEqual([['ses_local', null], ['ses_member', 'node2'], ['ses_remote', 'node1']]);
  expect(ids(sections.working).sort()).toEqual([idOf(pool, 'other'), idOf(pool, 'works')].sort());
  expect(sections.stuck.total).toBe(0);
  const { items } = await board.items(owner);
  expect(items.find(({ sessionId }) => sessionId === 'ses_member')).toMatchObject({ cause: { code: 'asksInSession' } });
  expect(items.find(({ id }) => id === idOf(pool, 'local'))).toMatchObject({ state: 'returned' });
});
