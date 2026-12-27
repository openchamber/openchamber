import { execFileSync } from 'node:child_process';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { acceptInput } from '../agent-tool/accepted-input.js';
import { OpenChamberControlError } from '../openchamber-control/error.js';
import { createSquadBudgets } from '../pools/budget.js';
import { claim, create, mutate, settle } from '../pools/queue.js';
import { budgetItems } from '../work-board/budget-items.js';
import { canJudge } from '../work-board/marks.js';
import { admitRuns } from '../workflows/admission.js';
import { costLines, costsOf, costTable } from './costs.js';
import { learnLimits } from './limits.js';
import { createBudgetRuntime } from './runtime.js';
import { createBudgetStore } from './store.js';

const LEAD = 'ses_lead';
const CHILD = 'ses_child';
const MINUTE = 60_000;
const NOON = new Date(2026, 5, 10, 12).getTime();

let root;
let repo;
let dataDir;
let clock;
let sessions;
let board;
let records;
let busy;
let halted;
let halts;
let userTurns;
let resting;
let awaited;
let gone;
let submitting;
let posts;
let notes;
let collects;
let boardOf;
let failing;
let runs;
let pools;
let woken;
let changes;
let enforces;
let runtime;
let store;

const landedRow = (tokens, i, extra = {}) => ({
  id: `old_${extra.source ?? 'squad'}_${extra.kind ?? 'fix'}_${i}`, project: repo, item: `old_${i}`, owner: 'ses_other', state: 'landed', at: clock - MINUTE, startedAt: clock - 2 * MINUTE,
  source: 'squad', kind: 'fix', model: 'p/m', spent: { tokens, cost: 0 }, returned: { tokens: 0, cost: 0 }, ...extra,
});
const spend = (id, tokens, extra = {}) => sessions.set(id, { id, directory: repo, model: 'm', created: NOON - MINUTE, cost: 0, ...sessions.get(id), ...extra, tokens });
const onBoard = (extra = {}) => {
  board = [{ id: CHILD, sessionId: CHILD, kind: 'session', state: 'working', why: 'writes the parser', since: clock, tokens: sessions.get(CHILD)?.tokens ?? 0, cost: 0, ...extra }];
};
const tree = (id) => [...sessions.values()].filter((one) => one.id === id || one.parentID === id);
const send = (action, input, id = CHILD) => runtime.dispatch(action, input, LEAD, async () => null, async () => ({ sessionId: id, directory: repo }));
const start = async (input = {}) => {
  await send('session.create', { ownWork: true, ...input });
  spend(CHILD, 0, { kind: 'operator-child', parentID: LEAD });
  onBoard();
};
const shown = async () => budgetItems(board, await runtime.view(LEAD))[0];

const poolStore = {
  plans: () => [...pools.values()].map(({ poolId, tasks }) => ({ id: poolId, workers: tasks.filter(({ attempt }) => attempt) })),
  get: (id) => pools.get(id) ?? null, ids: () => [...pools.keys()],
};
const usage = new Map();

const open = () => createBudgetRuntime({
  dataDir,
  approval: {
    propose: async ({ script }, { sessionId }) => {
      const runId = `wf_${runs.size + 1}`;
      runs.set(runId, { attempt: 0, state: 'awaiting-approval', script, sessionId });
      return { runId };
    },
    status: async ({ runId }) => {
      if (!runs.has(runId)) throw new OpenChamberControlError('gone', 404);
      return runs.get(runId);
    },
    withdraw: async ({ runId }) => Object.assign(runs.get(runId), { state: 'declined' }),
  },
  squads: () => createSquadBudgets({
    store: poolStore, agents: { readUsage: async () => null }, usageOf: (id) => usage.get(id) ?? null, isSubmitting: (fence) => submitting.has(fence),
    update: (id, change) => change(pools.get(id)), wake: () => { woken += 1; },
  }),
  sessions: () => sessions.values(), leads: () => [{ id: LEAD, directory: repo }], ready: () => true, enforces: () => enforces,
  directoryOf: async () => repo, tree, session: (id) => sessions.get(id), boardItems: async (owner) => boardOf(owner), landings: async () => ({ records }),
  halt: async (ids) => { halts.push([...ids]); halted.push([...ids][0]); busy = false; }, active: async (ids) => (busy ? [...ids].filter((id) => !resting.has(id)) : []),
  isUserTurn: async (id) => userTurns.has(id), awaitsResult: async (id, owner) => owner === LEAD && awaited.has(id),
  post: async (to, message) => {
    if (gone.has(to)) throw Object.assign(new Error('gone'), { status: 404 });
    if (failing.has(to)) throw new Error('restarting');
    posts.push({ to, ...message });
  },
  changed: (owner) => { changes.push(owner); },
  note: async (owner, note) => { if (collects) notes.push({ owner, ...note }); return collects; },
  now: () => clock,
});

beforeEach(() => {
  root = fs.realpathSync(fs.mkdtempSync(path.join(os.tmpdir(), 'budgets-')));
  repo = path.join(root, 'project');
  dataDir = path.join(root, 'data');
  fs.mkdirSync(repo);
  fs.mkdirSync(dataDir);
  execFileSync('git', ['-C', repo, 'init', '-q']);
  clock = NOON;
  sessions = new Map([[LEAD, { id: LEAD, directory: repo, leadDirectory: repo, model: 'm', created: NOON - MINUTE, tokens: 0, cost: 0 }]]);
  board = [];
  records = [];
  busy = true;
  halted = [];
  halts = [];
  userTurns = new Set();
  resting = new Set();
  awaited = new Set();
  gone = new Set();
  submitting = new Set();
  posts = [];
  notes = [];
  collects = true;
  failing = new Set();
  boardOf = () => ({ items: board, unread: [], complete: true });
  runs = new Map();
  pools = new Map();
  usage.clear();
  woken = 0;
  changes = [];
  enforces = true;
  store = createBudgetStore(dataDir);
  store.project(repo);
  runtime = open();
});
afterEach(async () => {
  await runtime.stop();
  store.close();
  fs.rmSync(root, { recursive: true, force: true });
});

describe('limits', () => {
  it('needs 8 landed items of the kind, and prefers the area once it has them', () => {
    const rows = Array.from({ length: 7 }, (_, i) => landedRow(100, i));
    expect(learnLimits(rows)(landedRow(0, 0))).toBeNull();
    const enough = [...rows, landedRow(100, 8), ...Array.from({ length: 8 }, (_, i) => landedRow(1000, 10 + i, { area: 'chat' }))];
    const limitOf = learnLimits(enough);
    expect(limitOf(landedRow(0, 0, { area: 'chat' }))).toMatchObject({ warn: 2000, stop: 4000 });
    expect(limitOf(landedRow(0, 0, { area: 'other' })).stop).toBe(4 * 550);
    expect(limitOf(landedRow(0, 0, { model: 'p/other' }))).toBeNull();
    expect(limitOf(landedRow(0, 0), 900)).toMatchObject({ warn: 675, stop: 900 });
  });

  it('only warns an ownWork session without a budget', () => {
    const rows = Array.from({ length: 20 }, (_, i) => landedRow((i + 1) * 100, i, { source: 'session', kind: 'session' }));
    expect(learnLimits(rows)(rows[0])).toMatchObject({ warn: 2000, stop: null });
  });
});

describe('an ownWork session', () => {
  it('is warned once inside its turn, then stopped, and its owner hears it once', async () => {
    await start({ budget: 1000 });
    spend(CHILD, 500);
    spend('ses_helper', 260, { parentID: CHILD });
    await runtime.tick();
    await runtime.tick();
    expect(posts).toHaveLength(1);
    expect(posts[0]).toMatchObject({ to: CHILD, delivery: 'steer' });
    expect(posts[0].text).toContain('OpenChamber stops it');
    expect(halted).toEqual([]);

    spend(CHILD, 800);
    await runtime.tick();
    expect(halted).toEqual([CHILD]);
    onBoard({ state: 'stopped', tokens: 1060 });
    const item = await shown();
    expect(item).toMatchObject({ state: 'needs decision', overBudget: true, limit: 1000 });
    expect(item.why).toContain('Last report: writes the parser');
    expect(canJudge(item)).toBe(true);

    const notice = runtime.stopNotice(CHILD);
    expect(notice.text).toContain('budget:N');
    expect(runtime.stopNotice(CHILD)).not.toBeNull();
    notice.sent();
    expect(runtime.stopNotice(CHILD)).toBeNull();
    clock += 5 * MINUTE;
    busy = false;
    await runtime.tick();
    expect(posts).toHaveLength(1);
  });

  it('tells the owner itself when no result carried the stop, and stops a worker that woke up again', async () => {
    await start({ budget: 1000 });
    spend(CHILD, 1200);
    await runtime.tick();
    busy = true;
    clock += 30_000;
    await runtime.tick();
    expect(halted).toEqual([CHILD, CHILD]);
    clock += MINUTE;
    await runtime.tick();
    await runtime.tick();
    expect(posts.map(({ to }) => to)).toEqual([LEAD]);
  });

  it('leaves room for a reply after a stop, and stops real work again with a new message', async () => {
    await start({ budget: 1000 });
    spend(CHILD, 1200);
    await runtime.tick();
    clock += 5 * MINUTE;
    await runtime.tick();
    expect(posts).toHaveLength(1);
    busy = true;
    spend(CHILD, 1400);
    await runtime.tick();
    expect(halted).toHaveLength(1);
    spend(CHILD, 1500);
    await runtime.tick();
    expect(halted).toHaveLength(2);
    clock += MINUTE;
    await runtime.tick();
    await runtime.tick();
    expect(posts.map(({ to }) => to)).toEqual([LEAD, LEAD]);
  });

  it('keeps the message about a stop until it is delivered', async () => {
    await start({ budget: 1000 });
    spend(CHILD, 1200);
    await runtime.tick();
    clock += MINUTE;
    failing.add(LEAD);
    await runtime.tick();
    expect(posts).toEqual([]);
    failing.clear();
    await runtime.tick();
    expect(posts).toHaveLength(1);
  });

  it('checks the others when one session cannot be reached', async () => {
    await start({ budget: 1000 });
    await send('session.create', { ownWork: true, budget: 1000 }, 'ses_second');
    spend('ses_second', 5000, { kind: 'operator-child', parentID: LEAD });
    spend(CHILD, 800);
    board.push({ ...board[0], id: 'ses_second', sessionId: 'ses_second' });
    failing.add(CHILD);
    await runtime.tick();
    expect(halted).toEqual(['ses_second']);
  });

  it('keeps the cost of an archived session, and takes an unread board for unknown', async () => {
    await start({ budget: 1000 });
    spend(CHILD, 700, { archived: clock });
    boardOf = () => ({ items: [], unread: ['sessions'], complete: true });
    clock += 11 * MINUTE;
    await runtime.tick();
    expect(store.landed(repo, 10)).toEqual([]);
    boardOf = () => ({ items: [], unread: [], complete: true });
    clock += 11 * MINUTE;
    await runtime.tick();
    expect(store.landed(repo, 10)).toMatchObject([{ item: CHILD, spent: { tokens: 700 } }]);
  });

  it('refuses to go on without a budget when the board cannot be read', async () => {
    await start({ budget: 1000 });
    spend(CHILD, 1200);
    await runtime.tick();
    boardOf = () => ({ items: [], unread: ['sessions'], complete: true });
    await expect(send('session.send', { sessionId: CHILD, returnResult: true })).rejects.toThrow(/has spent 1200/);
  });

  it('never interrupts a turn the user started in it, and stops the worker again once that turn is over', async () => {
    await start({ budget: 1000 });
    spend(CHILD, 1200);
    userTurns.add(CHILD);
    await runtime.tick();
    expect(halted).toEqual([]);
    userTurns.clear();
    await runtime.tick();
    expect(halted).toEqual([CHILD]);

    busy = true;
    userTurns.add(CHILD);
    clock += 30_000;
    await runtime.tick();
    clock += 5 * MINUTE;
    spend(CHILD, 9000);
    await runtime.tick();
    expect(halted).toEqual([CHILD]);
    userTurns.clear();
    spend(CHILD, 9100);
    await runtime.tick();
    expect(halted).toEqual([CHILD]);
    spend(CHILD, 9500);
    await runtime.tick();
    expect(halted).toEqual([CHILD, CHILD]);
  });

  it('leaves a session under it alone while the user writes there', async () => {
    await start({ budget: 1000 });
    spend(CHILD, 1200);
    spend('ses_helper', 0, { parentID: CHILD });
    spend('ses_nested', 0, { kind: 'operator-child', parentID: CHILD });
    spend('ses_nested_helper', 0, { parentID: 'ses_nested' });
    userTurns.add('ses_nested').add('ses_helper');
    await runtime.tick();
    expect(halts).toEqual([[CHILD, 'ses_helper']]);
  });

  it('leaves a session under it alone while it waits for a job of the user, and reports the stop once', async () => {
    await start({ budget: 1000 });
    spend(CHILD, 1200);
    spend('ses_nested', 0, { kind: 'operator-child', parentID: CHILD });
    resting.add('ses_nested');
    userTurns.add('ses_nested');
    await runtime.tick();
    expect(halts).toEqual([[CHILD]]);

    busy = true;
    resting = new Set([CHILD]);
    for (const tokens of [1000, 2000, 3000]) {
      clock += 3 * MINUTE;
      spend('ses_nested', tokens);
      await runtime.tick();
    }
    expect(halts).toEqual([[CHILD]]);
    expect(posts.filter(({ to }) => to === LEAD)).toHaveLength(1);
  });

  it('refuses a slash command while it has a budget', async () => {
    await expect(send('session.create', { ownWork: true, prompt: '/deliver it', budget: 5000 })).rejects.toThrow(/cannot start with a slash command/);
    await start({ budget: 5000, prompt: 'deliver it' });
    await expect(send('session.send', { sessionId: CHILD, prompt: ' /deliver it' })).rejects.toThrow(/cannot start with a slash command/);
    await expect(send('session.create', { ownWork: true, prompt: '/deliver it' }, 'ses_free')).resolves.toBeTruthy();
  });

  it('takes a new budget while the session index does not know it yet', async () => {
    await start({ budget: 5000 });
    sessions.delete(CHILD);
    await expect(send('session.send', { sessionId: CHILD, budget: 9000 })).resolves.toBeTruthy();
    expect(store.latest(CHILD)).toMatchObject({ budget: 9000 });
  });

  it('is held to its budget while its owner has a source that cannot be read', async () => {
    await start({ budget: 1000 });
    spend(CHILD, 1200);
    boardOf = () => ({ items: [], unread: ['sessions'], complete: true });
    busy = false;
    await runtime.tick();
    expect(halted).toEqual([]);
    busy = true;
    await runtime.tick();
    expect(halted).toEqual([CHILD]);
  });

  it('ends the message about a stop when its owner is gone', async () => {
    await start({ budget: 1000 });
    spend(CHILD, 1200);
    await runtime.tick();
    clock += MINUTE;
    gone.add(LEAD);
    await runtime.tick();
    expect(store.openSessions()).toEqual([]);
  });

  it('refuses a budget for a fork, a chat of the user and another machine', async () => {
    spend(CHILD, 500);
    const away = '/nodes/0123456789ab/home/project';
    for (const [action, input] of [
      ['session.fork', { sessionId: LEAD, returnResult: true }], ['session.send', { sessionId: CHILD, returnResult: true }], ['session.send', { sessionId: 'ses_far', returnResult: true }],
      ['session.create', { ownWork: true, directory: away }], ['session.create', { ownWork: true, target: { kind: 'node', node: 'studio' } }], ['session.create', { ownWork: true, target: { kind: 'auto' } }],
    ]) await expect(send(action, { ...input, budget: 5000 })).rejects.toThrow(/could stop a turn the user started/);
    await send('session.send', { sessionId: CHILD, returnResult: true });
    await expect(runtime.execute(LEAD, { item: CHILD, budget: 5000 })).rejects.toThrow(/could stop a turn the user started/);
    await expect(send('session.create', { ownWork: true, target: { kind: 'local' }, budget: 5000 }, 'ses_here')).resolves.toBeTruthy();
  });

  it.each([['session.fork', LEAD, 0], ['session.send', CHILD, 40_000]])('counts %s to the user until its result came back, and never touches it', async (action, sessionId, before) => {
    spend(CHILD, before);
    await runtime.tick();
    awaited.add(CHILD);
    await send(action, { sessionId, returnResult: true });
    spend(CHILD, before + 1100);
    busy = false;
    clock += 30 * MINUTE;
    await runtime.tick();
    expect(store.openSessions()).toHaveLength(1);
    expect(store.day(repo, '2026-06-10').tokens).toBe(1100);

    awaited.clear();
    busy = true;
    await runtime.tick();
    expect(store.landed(repo, 10)).toMatchObject([{ item: CHILD, spent: { tokens: 1100 } }]);
    spend(CHILD, before + 90_000);
    await runtime.tick();
    expect(store.day(repo, '2026-06-10').tokens).toBe(1100);
    expect([halted, posts]).toEqual([[], []]);
  });

  it('counts a session on another machine', async () => {
    const away = 'ses_away';
    const show = (tokens, state = 'working') => { board = [{ id: away, sessionId: away, kind: 'session', state, why: 'works', since: clock, tokens, cost: 0, resultAt: clock }]; };
    show(90_000, 'submitted');
    await runtime.dispatch('session.send', { sessionId: away, returnResult: true }, LEAD, async () => null, async () => ({ sessionId: away, directory: '/nodes/0123456789ab/home/project' }));
    show(90_400);
    await runtime.tick();
    expect(store.day(repo, '2026-06-10').tokens).toBe(400);
  });

  it('goes on in the same session only with a budget above what it has spent', async () => {
    await start({ budget: 1000 });
    spend(CHILD, 1200);
    await runtime.tick();
    onBoard({ state: 'stopped' });
    board = [await shown()];
    await expect(send('session.send', { sessionId: CHILD, returnResult: true })).rejects.toThrow(/has spent 1200/);
    await expect(send('session.send', { sessionId: CHILD, returnResult: true, budget: 1100 })).rejects.toThrow(/has spent 1200/);
    await send('session.send', { sessionId: CHILD, returnResult: true, budget: 2000 });
    onBoard();
    spend(CHILD, 1900);
    await runtime.tick();
    expect(halted).toHaveLength(1);
    spend(CHILD, 2100);
    await runtime.tick();
    expect(halted).toHaveLength(2);
  });

  it('counts the next assignment from its start', async () => {
    await start({ budget: 1000 });
    spend(CHILD, 900);
    onBoard({ state: 'submitted', resultAt: clock });
    clock += MINUTE;
    await send('session.send', { sessionId: CHILD, returnResult: true, budget: 1000 });
    spend(CHILD, 1500);
    onBoard();
    await runtime.tick();
    expect(halted).toEqual([]);
    expect((await shown()).tokens).toBe(600);
    expect(store.landed(repo, 10)[0]).toMatchObject({ item: CHILD, spent: { tokens: 900 } });
  });

  it('is never stopped while its work is proving', async () => {
    await start({ budget: 1000 });
    spend(CHILD, 5000);
    records = [{ item: CHILD, state: 'proving' }];
    onBoard({ state: 'returned' });
    await runtime.tick();
    expect(halted).toEqual([]);
    records = [];
    await runtime.tick();
    expect(halted).toEqual([CHILD]);
  });

  it('refuses a budget on work whose result nobody waits for', async () => {
    await expect(send('session.create', { budget: 5000 })).rejects.toThrow(/ownWork:true on session.create/);
    await expect(send('session.create', { ownWork: true, budget: '5M' })).rejects.toThrow(/budget:5000000/);
  });

  it('does nothing in a process that does not hold the lease', async () => {
    enforces = false;
    await start({ budget: 1000 });
    spend(CHILD, 5000);
    await runtime.tick();
    expect(halted).toEqual([]);
  });
});

describe('a squad task', () => {
  const squad = (tasks) => {
    const pool = create(LEAD, repo, { goal: 'Ship', approvedModels: ['p/m'], limit: 4, roles: [{ name: 'fix', model: 'p/m' }], tasks: tasks.map((task) => ({ brief: 'Do it', role: 'fix', ...task })) });
    pools.set(pool.poolId, pool);
    claim(pool, new Map());
    Object.assign(pool.tasks[0].attempt, { sessionId: 'ses_worker', admitted: true });
    return pool;
  };

  it('is warned at twice and stopped at 4 times the median, waits for its owner, and goes on in the same session', async () => {
    for (let i = 0; i < 8; i += 1) store.write(landedRow(1000, i));
    const pool = squad([{ key: 'parser' }]);
    const [task] = pool.tasks;
    usage.set('ses_worker', { tokens: 2100, cost: 0 });
    await runtime.tick();
    await runtime.tick();
    expect(pool.messages).toHaveLength(1);
    expect(pool.messages[0]).toMatchObject({ from: 'owner', pending: ['parser'] });
    expect((await runtime.view(LEAD)).limits.get(`${pool.poolId.replace('pool_', 'squad_')}/parser`)).toBe(4000);

    usage.set('ses_worker', { tokens: 4100, cost: 0 });
    clock += 5 * MINUTE;
    submitting.add(task.attempt.fence);
    await runtime.tick();
    expect(task.attempt.resolution).toBeUndefined();
    submitting.clear();
    await runtime.tick();
    expect(task.attempt.resolution.decision).toBe('limit');
    settle(pool, task, '', undefined, { input: 4100, output: 0, reasoning: 0, cacheRead: 0, cacheWrite: 0, cost: 0 }, 'idle_1');
    expect(task).toMatchObject({ state: 'blocked', overBudget: 4000, continueAfterQuestion: true });
    expect(task.question).toContain('Stopped at its limit');

    expect(() => mutate(pool, 'squad.answer', { key: 'parser', answer: 'Finish the tests' })).toThrow(/Give a budget/);
    mutate(pool, 'squad.answer', { key: 'parser', answer: 'Finish the tests', budget: 9000 });
    expect(task).toMatchObject({ state: 'queued', budget: 9000 });
    expect(task.overBudget).toBeUndefined();
    claim(pool, new Map());
    expect(task.attempt.sessionId).toBe('ses_worker');
  });

  it('is warned first when it is already past its stop, and stopped 5 minutes later', async () => {
    for (let i = 0; i < 8; i += 1) store.write(landedRow(1000, i));
    const pool = squad([{ key: 'parser' }]);
    const [task] = pool.tasks;
    task.spent = { tokens: 9000, cost: 0, missing: false };
    usage.set('ses_worker', { tokens: 100, cost: 0 });
    await runtime.tick();
    clock += 4 * MINUTE;
    await runtime.tick();
    expect(task.attempt.resolution).toBeUndefined();
    expect(pool.messages).toMatchObject([{ text: expect.stringContaining('happens in about 5 minutes') }]);
    clock += MINUTE;
    await runtime.tick();
    expect(task.attempt.resolution.decision).toBe('limit');
  });

  it('is stopped at once at a budget its owner set', async () => {
    const [task] = squad([{ key: 'parser', budget: 5000 }]).tasks;
    usage.set('ses_worker', { tokens: 5100, cost: 0 });
    await runtime.tick();
    expect(task.attempt.resolution.decision).toBe('limit');
  });

  it('takes a budget from squad.configure and not from a repeated enqueue', () => {
    const pool = squad([{ key: 'parser' }, { key: 'later', dependsOn: ['parser'], budget: 5000 }]);
    mutate(pool, 'squad.configure', { tasks: [{ key: 'later', budget: 9000 }] });
    expect(pool.tasks[1].budget).toBe(9000);
    expect(() => mutate(pool, 'squad.enqueue', { tasks: [{ key: 'later', brief: 'Do it', role: 'fix', dependsOn: ['parser'], budget: 5000 }] })).toThrow();
  });

  it('has a budget its owner can change while it works', async () => {
    const pool = squad([{ key: 'parser', budget: 5000 }]);
    const item = `${pool.poolId.replace('pool_', 'squad_')}/parser`;
    pool.tasks[0].spent = { tokens: 3000, cost: 0 };
    await expect(runtime.execute(LEAD, { item, budget: 2000 })).rejects.toThrow(/already spent 3000/);
    usage.set('ses_worker', { tokens: 1000, cost: 0 });
    await runtime.tick();
    expect((await runtime.execute(LEAD, { item, budget: 8000 })).budget).toContain('8k tokens');
    expect(pool.tasks[0].budget).toBe(8000);
    usage.set('ses_worker', { tokens: 3500, cost: 0 });
    await runtime.tick();
    expect(pool.messages).toHaveLength(2);
    usage.set('ses_worker', { tokens: 6000, cost: 0 });
    await expect(runtime.execute(LEAD, { item, budget: 8500 })).rejects.toThrow(/already spent 9000/);
    await expect(runtime.execute('ses_stranger', { item, budget: 9000 })).rejects.toThrow(/not a task of your squads/);
  });
});

describe('the daily cap', () => {
  const press = async (cap) => {
    const { runId } = await runtime.execute(LEAD, { cap });
    if (runId) Object.assign(runs.get(runId), { attempt: 1, state: 'running' });
    await runtime.tick();
    return runId;
  };

  it('is turned on, raised and removed by the user only, and lowered by an agent', async () => {
    const asked = await runtime.execute(LEAD, { cap: { tokens: 10_000 } });
    expect(asked.budget).toContain('not in force yet');
    expect(runs.get(asked.runId).script).toContain('at most 10k tokens a day');
    expect((await runtime.view(LEAD)).cap).toEqual([]);
    Object.assign(runs.get(asked.runId), { attempt: 1, state: 'running' });
    await runtime.tick();
    expect((await runtime.view(LEAD)).cap[0]).toContain('10k tokens used today');
    const lowered = await runtime.execute(LEAD, { cap: { tokens: 5000 } });
    expect(lowered).toEqual({ budget: expect.stringContaining('now 5k tokens') });
    expect((await runtime.execute(LEAD, { cap: { tokens: 6000 } })).runId).toBeTruthy();
    expect((await runtime.execute(LEAD, { cap: { dollars: 1 } })).runId).toBeTruthy();
    expect((await runtime.execute(LEAD, { cap: { off: true } })).runId).toBeTruthy();
    expect(store.project(repo).approved.cap).toEqual({ tokens: 5000 });
    await expect(runtime.execute(LEAD, { cap: { tokens: 'lots' } })).rejects.toThrow(/for example cap:/);
  });

  it('is set, changed and removed by the user at once, and settles a card that still waits', async () => {
    const { runId } = await runtime.execute(LEAD, { cap: { tokens: 10_000 } });
    expect((await runtime.view(LEAD)).figures).toMatchObject({ cap: null, percent: null, asked: { cap: { tokens: 10_000 }, by: LEAD } });
    spend(LEAD, 2500);
    await runtime.tick();
    expect(await runtime.setCap(LEAD, { tokens: 2000, dollars: 4 })).toMatchObject({ cap: { tokens: 2000, dollars: 4 }, percent: 125, asked: null, spent: { tokens: 2500 } });
    expect(runs.get(runId).state).toBe('declined');
    expect(runtime.mayStart(repo)).toBe(false);
    expect((await runtime.view(LEAD)).cap[0]).toContain('2k tokens');
    woken = 0;
    expect(await runtime.setCap(LEAD, { off: true })).toMatchObject({ cap: null, percent: null });
    await vi.waitFor(() => expect(woken).toBeGreaterThan(0));
    expect(runtime.mayStart(repo)).toBe(true);
    for (const cap of [{}, { tokens: 0 }, { tokens: 'lots' }, { off: true, tokens: 5 }]) await expect(runtime.setCap(LEAD, cap)).rejects.toMatchObject({ statusCode: 400 });
  });

  it('gives the numbers behind the lines the lead reads, and says that they changed at most once a minute', async () => {
    spend(LEAD, 1000);
    await runtime.tick();
    spend(LEAD, 2000);
    await runtime.tick();
    expect(changes).toEqual([LEAD]);
    clock += MINUTE;
    await runtime.tick();
    expect(changes).toEqual([LEAD, LEAD]);
    await runtime.tick();
    expect(changes).toHaveLength(2);
    const { figures } = await runtime.view(LEAD);
    expect(figures).toMatchObject({ project: repo, spent: { tokens: 2000 } });
    await runtime.setCap(LEAD, { tokens: 9000 });
    await vi.waitFor(() => expect(changes).toHaveLength(3));
  });

  it('counts what agents spend today and leaves out the user’s own chats', async () => {
    await press({ tokens: 10_000 });
    spend(LEAD, 1000);
    spend('ses_sub', 500, { parentID: LEAD });
    spend('ses_worker', 700, { kind: 'workflow-agent' });
    spend('ses_chat', 90_000);
    spend('ses_chat_sub', 90_000, { parentID: 'ses_chat' });
    await runtime.tick();
    await runtime.tick();
    expect(store.day(repo, '2026-06-10').tokens).toBe(2200);
    clock += 24 * 60 * MINUTE;
    spend(LEAD, 1300);
    await runtime.tick();
    expect(store.day(repo, '2026-06-11').tokens).toBe(300);
  });

  it('tells the lead at 80%, and at 100% starts nothing new while running work goes on', async () => {
    await press({ tokens: 10_000 });
    await start();
    spend(LEAD, 8100);
    await runtime.tick();
    await runtime.tick();
    expect(notes.map(({ text }) => text)).toEqual([expect.stringContaining('81%')]);
    expect(runtime.mayStart(repo)).toBe(true);
    spend(LEAD, 10_000);
    await runtime.tick();
    expect(notes).toHaveLength(2);
    expect(runtime.mayStart(repo)).toBe(false);
    expect(await runtime.refuseRun(repo)).toContain('until midnight, in 12 h');
    await expect(send('session.create', { ownWork: true }, 'ses_new')).rejects.toThrow(/daily cap .* is used up/);
    await send('session.send', { sessionId: CHILD, returnResult: true });
    onBoard({ state: 'submitted', resultAt: clock });
    await expect(send('session.send', { sessionId: CHILD, returnResult: true })).rejects.toThrow(/daily cap/);
    woken = 0;
    clock += 24 * 60 * MINUTE;
    await runtime.tick();
    expect(woken).toBeGreaterThan(0);
    expect(runtime.mayStart(repo)).toBe(true);
  });

  it('tells the lead again at the same share of a cap the user raised', async () => {
    await press({ tokens: 10_000 });
    spend(LEAD, 8100);
    await runtime.tick();
    clock += MINUTE;
    await press({ tokens: 20_000 });
    spend(LEAD, 16_100);
    await runtime.tick();
    expect(notes).toHaveLength(2);
    expect(notes[0].id).not.toBe(notes[1].id);
  });

  it('writes to a lead that collects nothing, once', async () => {
    collects = false;
    await press({ tokens: 10_000 });
    await start();
    posts = [];
    spend(LEAD, 10_000);
    await runtime.tick();
    await runtime.tick();
    expect(posts).toMatchObject([{ to: LEAD, text: expect.stringContaining('is used up') }]);
  });

  it('stops new workflow runs, and lets the user press Run on the card that changes the cap', async () => {
    const { runId } = await runtime.execute(LEAD, { cap: { off: true } }).then(() => runtime.execute(LEAD, { cap: { tokens: 5 } }));
    const approve = vi.fn(async () => ({}));
    const script = { [runId]: runs.get(runId).script, wf_work: 'export const meta = { name: \'audit\' };\nawait agent(\'x\');', wf_fake: `${runs.get(runId).script}\nawait agent('x');` };
    const guarded = admitRuns({ detail: async ({ runId: id }) => ({ script: script[id], directory: repo }), approve, executeAction: vi.fn(async () => 'ran') }, async () => 'cap used up');
    await guarded.approve({ runId });
    expect(approve).toHaveBeenCalledTimes(1);
    await expect(guarded.approve({ runId: 'wf_work' })).rejects.toThrow(/cap used up/);
    await expect(guarded.approve({ runId: 'wf_fake' })).rejects.toThrow(/cap used up/);
    await expect(guarded.executeAction('workflow.run', {}, { directory: repo })).rejects.toThrow(/cap used up/);
    expect(await guarded.executeAction('workflow.status', {}, { directory: repo })).toBe('ran');
  });
});

describe('cost of finished items', () => {
  it('gives median, total and the share of returned and dropped attempts, without counting nested work twice', () => {
    const rows = [
      landedRow(1000, 1, { returned: { tokens: 500, cost: 0 } }), landedRow(3000, 2), landedRow(1000, 3, { state: 'dropped' }),
      landedRow(400, 4, { owner: 'old_2', kind: 'session', source: 'session' }),
    ];
    expect(costsOf(rows)).toMatchObject({ landed: 3, dropped: 1, median: 1000, total: { tokens: 5000 } });
    expect(costLines(rows, NOON)[0]).toContain('Today: none finished yet. 7 days: 3 landed, median 1k tokens, 5k tokens in all, 1 dropped, 30%');
    expect(costTable(rows)[0]).toContain('squad task, role fix, p/m: 2 landed');
  });
});

describe('what models send', () => {
  const accepted = (input) => acceptInput('lead.budget', input).input;
  it('repairs near misses of lead.budget', () => {
    expect(accepted({ tokens: 5000 })).toMatchObject({ cap: { tokens: 5000 } });
    expect(accepted({ cap: '{"dollars":4}' })).toMatchObject({ cap: { dollars: 4 } });
    expect(accepted({ item: CHILD, tokens: 5000 })).toMatchObject({ item: CHILD, budget: 5000 });
  });
});
