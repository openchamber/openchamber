import { mkdtemp, rm } from 'node:fs/promises';
import os from 'node:os';
import path from 'node:path';
import { afterEach, beforeEach, expect, it, vi } from 'vitest';
import { openOrchestrator } from '../orchestrator/database.js';
import { claim, create, mutate, settle } from '../pools/queue.js';
import { poolStatus } from '../pools/status.js';
import { createSessionLeadServer } from '../session-lead/server.js';
import { nodeKeyOf } from '../nodes/paths.js';
import { observedTeam } from './observe.js';
import { createWorkBoard } from './board.js';
import { followUpsOf } from './squad-items.js';

const owner = 'ses_owner';
const MINUTE = 60_000;
const NOW = 1000 * MINUTE;
let dataDir;
let db;
let server;

beforeEach(async () => {
  vi.useFakeTimers({ toFake: ['Date'] });
  vi.setSystemTime(NOW);
  dataDir = await mkdtemp(path.join(os.tmpdir(), 'work-board-'));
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

const squad = (tasks, extra = {}) => create(owner, '/project', { goal: 'Ship', approvedModels: ['p/m'], limit: 4, tasks: tasks.map((task) => ({ brief: 'Do it', ...task })), ...extra });
const idOf = (pool, key) => `${pool.poolId.replace('pool_', 'squad_')}/${key}`;
const task = (pool, key) => pool.tasks.find((item) => item.key === key);
const finish = (pool, key, report) => {
  const item = task(pool, key);
  item.attempt.sessionId = `ses_${key}`;
  item.attempt.report = { knowledge: [], tasks: [], evidence: ['Checked'], ...report };
  settle(pool, item, 'reply');
  item.finishedAt = Date.now();
};
const run = (extra = {}) => ({ id: 'wf_12345678', name: 'audit', description: 'Audit every route', state: 'completed', agents: [], questions: [], attempt: 1, createdAt: NOW, endedAt: NOW, ...extra });
const board = ({ pools = [], runs = [], ...extra } = {}) => createWorkBoard({
  database: () => db, createError: (message, status) => Object.assign(new Error(message), { status }),
  readTeam: async () => ({ at: Date.now(), complete: true, members: [], squads: [], totals: { tokens: 5_400_000, cost: 12.5, missingTokens: 0, lead: { tokens: 1000 } } }),
  readSquads: (_owner, id) => ({
    squads: pools.filter((pool) => (id ? pool.poolId === id : pool.closedAt === undefined)).map((pool) => ({ pool, status: poolStatus(pool, [], () => null, Date.now()) })),
    closedTasks: 0, followUps: new Set(pools.flatMap(followUpsOf)),
  }),
  readRuns: async () => runs, ...extra,
});
const sections = (text) => Object.fromEntries(text.split('\n\n').map((part) => [part.split(/[:(,]/)[0].trim(), part]));

it('sorts squad tasks and runs by what the owner has to do with them', async () => {
  const pool = squad([
    { key: 'asks' }, { key: 'partial' }, { key: 'works' }, { key: 'accepted' }, { key: 'later', dependsOn: ['works'] }, { key: 'queued' },
    { key: 'mine', requireAcceptance: true },
  ], { limit: 5 });
  for (let i = 0; i < 5; i += 1) claim(pool, new Map());
  finish(pool, 'asks', { summary: 'Which color?', state: 'needs-decision', question: 'Red or blue?' });
  finish(pool, 'partial', { summary: 'Half of it works', outcome: 'partial' });
  finish(pool, 'accepted', { summary: 'All green', outcome: 'pass' });
  const text = (await board({ pools: [pool], runs: [run(), run({ id: 'wf_landing1', name: 'turn-on-landing' }), run({ id: 'wf_cap1', name: 'set-daily-cap' }), run({ id: 'wf_87654321', state: 'waiting', questions: [{ question: 'Ship it?', askedAt: NOW }] })] }).execute(owner, {})).board;
  const { 'Need a decision': decisions, 'To judge': judge, Finished: finished, Working: working, Counts: counts } = sections(text);
  expect(decisions).toContain(`${idOf(pool, 'asks')}`);
  expect(decisions).toContain('Red or blue?');
  expect(decisions).toContain('asks the user: Ship it?');
  expect(judge).toContain('ended as partial: Half of it works');
  expect(finished).toContain('wf_12345678');
  expect(judge).not.toContain('wf_12345678');
  expect(text).not.toContain('wf_landing1');
  expect(judge).not.toContain(idOf(pool, 'accepted'));
  expect(working).toContain(idOf(pool, 'works'));
  expect(counts).toContain('1 planned');
  expect(counts).toContain('1 landed');
  expect(counts).toContain('Spent: 5.4M tokens, $12.50, and 1k tokens by you.');
  expect(text.indexOf('Need a decision')).toBeLessThan(text.indexOf('To judge'));
});

it('says a worker is stuck, or what it waits for and how long against its first estimate', async () => {
  const pool = squad([{ key: 'silent' }, { key: 'builds' }]);
  claim(pool, new Map());
  claim(pool, new Map());
  Object.assign(task(pool, 'silent').attempt, { sessionId: 'ses_silent', progressAt: NOW - 50 * MINUTE, stallAt: NOW });
  Object.assign(task(pool, 'builds').attempt, { sessionId: 'ses_builds', waitSince: NOW - 30 * MINUTE, updates: [
    { state: 'working', summary: 'Started' }, { state: 'waiting', summary: 'Release build', minutes: 20 }, { state: 'waiting', summary: 'Release build', minutes: 45 },
  ] });
  const { 'Stopped or stuck': stuck, Working: working } = sections((await board({ pools: [pool] }).execute(owner, {})).board);
  expect(stuck).toContain('no sign of work for 50 min');
  expect(working).toContain('waits: Release build, 30 min so far, first estimate 20 min');
});

it('keeps an item judged until it produces a new result', async () => {
  const pool = squad([{ key: 'audit' }]);
  claim(pool, new Map());
  finish(pool, 'audit', { summary: 'Two gaps', outcome: 'fail' });
  const work = board({ pools: [pool] });
  expect((await work.execute(owner, { judged: [pool.poolId.replace('pool_', 'squad_'), 'ses_nobody'] })).board).toMatch(/^Marked as judged: 1\.\n\nNot marked: ses_nobody is not on the board\./);
  expect((await work.execute(owner, {})).board).toContain('1 landed');
  expect((await board({ pools: [pool] }).execute('ses_other', {})).board).toContain('To judge');
  vi.setSystemTime(NOW + MINUTE);
  task(pool, 'audit').finishedAt = Date.now();
  expect((await work.execute(owner, {})).board).toContain('To judge');
});

it('leaves what only a squad call can settle on the board, and offers the call that works', async () => {
  const pool = squad([{ key: 'crash' }, { key: 'mine', requireAcceptance: true, maxRework: 0 }, { key: 'code' }, { key: 'check', verifies: 'code' }]);
  for (let i = 0; i < 3; i += 1) claim(pool, new Map());
  finish(pool, 'crash', { summary: 'Disk is full', state: 'failed' });
  finish(pool, 'mine', { summary: 'Ready', outcome: 'pass' });
  finish(pool, 'code', { summary: 'Written', outcome: 'pass' });
  claim(pool, new Map());
  finish(pool, 'check', { summary: 'Half checked', outcome: 'partial' });
  const work = board({ pools: [pool] });
  const text = (await work.execute(owner, { judged: [pool.poolId.replace('pool_', 'squad_'), 'crash'] })).board;
  expect(text).toContain('is settled with squad.answer');
  const { 'Need a decision': decisions, 'To judge': judge, 'Stopped or stuck': stopped } = sections(text);
  expect(stopped).toContain(idOf(pool, 'crash'));
  expect(judge).toContain(idOf(pool, 'mine'));
  expect(judge).not.toContain(idOf(pool, 'code'));
  expect(decisions).toContain(idOf(pool, 'check'));
  expect((await work.execute(owner, { item: 'mine' })).item).toContain('Next: squad.accept');
  expect(() => mutate(pool, 'squad.accept', { key: 'mine', reason: 'Good' })).not.toThrow();
});

it('lets a follow-up take over only the attempt it names, also after its squad closed', async () => {
  const pool = squad([{ key: 'audit' }]);
  claim(pool, new Map());
  finish(pool, 'audit', { summary: 'Two gaps', outcome: 'fail' });
  const next = squad([{ key: 'fix' }]);
  next.tasks[0].followUp = { squadId: pool.poolId, key: 'audit', attempt: 1, findingId: 'gap' };
  next.closedAt = NOW;
  const work = board({ pools: [pool, next] });
  expect((await work.execute(owner, {})).board).not.toContain('To judge');
  task(pool, 'audit').attempts = 2;
  expect((await work.execute(owner, {})).board).toContain('To judge');
});

it('keeps unfinished work in front of a long list, shows the rest of it and clears finished work in one call', async () => {
  const keys = ['owes', ...Array.from({ length: 60 }, (_, index) => `verdict-${index}`), 'mine'];
  const pool = squad(keys.map((key) => ({ key, ...(key === 'mine' && { requireAcceptance: true }) })));
  pool.limit = keys.length;
  for (const key of keys) {
    claim(pool, new Map());
    finish(pool, key, key === 'owes' ? { summary: 'Not landed, needs a review', outcome: 'partial' } : key === 'mine' ? { summary: 'Ready', outcome: 'pass' } : { summary: 'A gap. '.repeat(30), outcome: 'fail' });
  }
  task(pool, 'owes').finishedAt = NOW - 300 * MINUTE;
  const old = Array.from({ length: 9 }, (_, index) => run({ id: `wf_old${index}`, endedAt: NOW - 60 * MINUTE }));
  const work = board({ pools: [pool], runs: [...old, run({ id: 'wf_new' })] });
  const parts = sections((await work.execute(owner, {})).board);
  expect(parts['To judge']).toContain(idOf(pool, 'owes'));
  expect(parts['To judge']).toMatch(/and \d+ more, all of them: item:"unfinished"$/);
  expect(parts.Finished.match(/^- /gm)).toHaveLength(5);
  expect(parts.Finished).toContain('and 5 more, all of them: item:"finished"');
  expect(await work.summary(owner)).toMatch(/^62 to judge, 10 finished,.*[\s\S]*Ended unfinished: .*owes \(ended as partial/);
  const { board: list } = await work.execute(owner, { item: 'unfinished' });
  for (const key of keys) expect(list).toContain(idOf(pool, key));
  expect(list.length).toBeLessThanOrEqual(24_000);
  const { board: marked } = await work.execute(owner, { judged: ['finished'] });
  expect(marked).toMatch(/^Marked as judged: 9\./);
  expect(sections(marked).Finished).toContain('wf_new');
  expect(sections(marked)['To judge']).toContain(': 62');
  expect((await work.execute(owner, { judged: ['finished'] })).board).toContain('Not marked: nothing finished more than 5 minutes ago');
});

it('sends a worker to its check, its acceptance or a question, never to two of them', () => {
  const pool = squad([{ key: 'code' }, { key: 'mine', requireAcceptance: true }, { key: 'free' }, { key: 'check', verifies: 'code' }]);
  for (let i = 0; i < 3; i += 1) claim(pool, new Map());
  const promptOf = (key) => task(pool, key).attempt.prompt;
  expect(promptOf('code')).toContain('checked by task check');
  expect(promptOf('mine')).toContain('The owner judges your result');
  expect(promptOf('free')).toContain('ask for it with state needs-decision');
  for (const key of ['code', 'mine']) expect(promptOf(key)).not.toContain('ask for it with state needs-decision');
});

it('does not clear finished work while it cannot tell what is still open', async () => {
  const judged = vi.fn();
  const work = board({ runs: [run({ endedAt: NOW - 60 * MINUTE })], judged, readLandings: async () => { throw new Error('disk'); } });
  expect((await work.execute(owner, { judged: ['finished'] })).board).toContain('Not marked: finished, because landings could not be read');
  expect(judged).not.toHaveBeenCalled();
});

it('keeps a run with failed agents among the unfinished, and names unfinished work beside many other lines', async () => {
  const pool = squad([...Array.from({ length: 12 }, (_, index) => ({ key: `asks-something-with-a-long-name-${index}` })), ...Array.from({ length: 12 }, (_, index) => ({ key: `crashed-somewhere-with-a-long-name-${index}` }))]);
  pool.limit = 24;
  for (const { key } of pool.tasks) {
    claim(pool, new Map());
    finish(pool, key, key.startsWith('asks') ? { summary: 'What now?', state: 'needs-decision', question: 'What now? '.repeat(20) } : { summary: 'It broke. '.repeat(20), state: 'failed' });
  }
  const summary = await board({ pools: [pool], runs: [run({ agents: [{ key: 'a', state: 'failed' }, { key: 'b', state: 'completed' }] })] }).summary(owner);
  expect(summary).toContain('Ended unfinished: wf_12345678');
  expect(summary).toMatch(/Details: lead\.board\.$/);
});

it('says in a wake summary what it could not read', async () => {
  const work = board({ readTeam: async () => { throw new Error('offline'); } });
  expect(await work.summary(owner)).toContain('Could not read sessions');
});

it('takes a returned task off the list without a mark', async () => {
  const pool = squad([{ key: 'fix' }]);
  claim(pool, new Map());
  finish(pool, 'fix', { summary: 'Half', outcome: 'partial' });
  mutate(pool, 'squad.rework', { key: 'fix', reason: 'Finish it' });
  const { board: text } = await board({ pools: [pool] }).execute(owner, {});
  expect(text).not.toContain('To judge');
  expect(text).toContain('1 ready');
});

it('stays within 6,000 characters and still shows the end of every section', async () => {
  const pools = [1, 2].map(() => {
    const pool = squad(Array.from({ length: 80 }, (_, index) => ({ key: `task-${index}`, title: `A task with a long title number ${index}` })));
    pool.limit = 80;
    for (let index = 0; index < 60; index += 1) {
      claim(pool, new Map());
      if (index < 40) finish(pool, `task-${index}`, { summary: 'Long story. '.repeat(100), ...(index % 2 ? { outcome: 'fail' } : { state: 'needs-decision', question: 'What now? '.repeat(50) }) });
    }
    return pool;
  });
  const work = board({ pools });
  const { board: text } = await work.execute(owner, {});
  expect(text.length).toBeLessThanOrEqual(6000);
  expect(text.match(/^and \d+ more(, all of them: item:"unfinished")?$/gm)).toHaveLength(3);
  expect(text).toContain('Counts:');
  const summary = await work.summary(owner);
  expect(summary.split('\n')[0]).toBe('40 to judge, 0 stopped or stuck, 40 need a decision, 40 working.');
  expect(summary.length).toBeLessThanOrEqual(1500);
});

it('gives one item in full and names the parts it could not read', async () => {
  const pool = squad([{ key: 'audit', acceptance: 'Every route is checked' }]);
  claim(pool, new Map());
  finish(pool, 'audit', { summary: 'Two gaps', outcome: 'fail', evidence: ['curl shows 500'], findings: [{ id: 'gap', title: 'Gap', detail: 'No auth' }] });
  pool.closedAt = NOW;
  const work = board({ pools: [pool], readRuns: async () => { throw new Error('disk'); } });
  const { item } = await work.execute(owner, { item: idOf(pool, 'audit') });
  for (const part of ['Every route is checked', 'Two gaps', 'curl shows 500', 'gap: Gap. No auth', 'sessionId ses_audit']) expect(item).toContain(part);
  expect((await work.execute(owner, {})).board).toContain('Could not read workflow runs');
  await expect(work.execute(owner, { item: 'ses_gone' })).rejects.toMatchObject({ status: 404 });
  await expect(work.execute(owner, { item: 'a', judged: ['b'] })).rejects.toThrow(/not both.*\{item:/);
});

const status = (sessionID, type) => ({ type: 'session.status', properties: { sessionID, status: { type } } });
const serve = (metadata, sessions = []) => {
  const child = (id) => ({ id, parentID: owner, kind: 'operator-child', title: `Title of ${id}`, leadDirectory: null, created: 1, idle: NOW - 10 * MINUTE, tokens: 10, cost: 1 });
  const rows = [{ id: owner, parentID: null, kind: null, leadDirectory: metadata ? dataDir : null, tokens: 1, cost: 1 }, ...['ses_done', 'ses_busy', 'ses_quiet'].map(child)];
  vi.stubGlobal('fetch', async () => Response.json({ data: {} }));
  server = createSessionLeadServer({
    dataDir, createError: (message, code) => Object.assign(new Error(message), { status: code }),
    listPools: () => [], readWatch: () => [], isQuiet: () => false,
    entries: () => rows, complete: () => true, ready: async () => true, indexed: (id) => rows.find((row) => row.id === id) ?? null,
    resolveSessionDirectory: async () => dataDir, readSessionMetadata: async () => metadata ?? {},
    buildOpenCodeUrl: (route) => `http://localhost${route}`, getOpenCodeAuthHeaders: () => ({}),
    listLeads: async () => (metadata ? [{ id: owner, directory: dataDir }] : []), pendingRequests: () => ({}),
    readInstanceSettings: async () => ({ leadsAutoCompact: false }), readWaits: async () => [], readPoolStatus: () => [],
    executeControl: async (action, input, _directory, options) => {
      expect([action, input, options]).toEqual(['session.list', { mine: true }, { contextSessionId: owner }]);
      return { sessions };
    },
  });
  server.observeDelegations(() => [], async () => {});
  return (input = {}) => server.actions.execute('lead.board', input, owner);
};

it('answers a session that is not a lead from the reports and states of its own sessions', async () => {
  const read = serve(null, [
    { id: 'ses_done', status: { type: 'idle' }, report: { state: 'done', summary: 'Shipped it', at: NOW - MINUTE } },
    { id: 'ses_busy', status: { type: 'busy' } }, { id: 'ses_quiet', status: { type: 'idle' } },
  ]);
  const { Finished: judge, 'Stopped or stuck': stopped, Working: working } = sections((await read()).board);
  expect(judge).toContain('ses_done');
  expect(judge).toContain('Shipped it');
  expect(stopped).toContain('ses_quiet');
  expect(working).toContain('ses_busy');
  expect(judge).not.toContain('ses_busy');
  expect((await read({ judged: ['ses_done'] })).board).not.toContain('Finished');
  expect((await read({ item: 'ses_done' })).item).toContain('Shipped it');
  await expect(server.actions.execute('lead.board', {}, null)).rejects.toMatchObject({ status: 400 });
});

it('shows a finished session on another machine to an owner that is not a lead', () => {
  const directory = nodeKeyOf('0123456789ab', '/work');
  const team = observedTeam({ sessions: [
    { id: 'ses_far', directory, updated: 5, status: { type: 'idle' } }, { id: 'ses_runs', directory, updated: 5, status: { type: 'busy' } },
    { id: 'ses_lost', directory, status: { type: 'unreachable' } },
  ] }, NOW);
  expect([...team.reports]).toMatchObject([['0123456789ab:ses_far', { state: 'done', at: 5 }]]);
  expect([...team.live.keys()]).toEqual(['0123456789ab:ses_runs']);
  expect(team.known.has('0123456789ab:ses_lost')).toBe(false);
});

it('takes a session off the list to judge when the lead sends it new work', async () => {
  const read = serve({ openchamber: { lead: { at: 1 } } });
  server.onStreamStatus({ type: 'connect' });
  server.recordReport(owner, 'm1', {
    text: '<openchamber-session sessionID="ses_done">\nStatus: done\nShipped it\n</openchamber-session>',
    metadata: { source: 'openchamber-session', sessionID: 'ses_done', state: 'completed', status: 'done' },
  });
  await vi.waitFor(async () => expect((await read()).board).not.toContain('still reading'));
  expect(sections((await read()).board).Finished).toContain('Shipped it');
  vi.setSystemTime(NOW + MINUTE);
  server.actions.assign(owner, 'msg_next', 'ses_done', null, Date.now());
  server.processPayload(status('ses_done', 'busy'), dataDir);
  const { Finished: judge, Working: working } = sections((await read()).board);
  expect(judge).toBeUndefined();
  expect(working).toContain('ses_done');
});

it('lists a session past its estimate as working until its wait counts as hung', async () => {
  const member = (sessionId, hung) => ({
    sessionId, title: sessionId, machine: null, model: 'p/m', state: 'waiting', stateSince: NOW - 110 * MINUTE, lastProgressAt: null, lastReport: null,
    wait: { for: 'the landing', since: NOW - 110 * MINUTE, ageMinutes: 110, firstEstimate: 45, estimate: 45, reports: 2, running: [] },
    idle: false, stalled: true, hung, assignmentId: null, assignedAt: null, assignments: 1, trackId: null, tokens: 1, cost: 0,
    subtree: { agents: 0, active: 0, tokens: null, cost: null },
  });
  const readTeam = async () => ({ at: NOW, complete: true, members: [member('ses_late', false), member('ses_hung', true)], squads: [], totals: { tokens: 1, cost: 0, missingTokens: 0, lead: { tokens: 0 } } });
  const { 'Stopped or stuck': stuck, Working: working } = sections((await board({ readTeam }).execute(owner, {})).board);
  expect(stuck).toContain('ses_hung');
  expect(stuck).not.toContain('ses_late');
  expect(working).toContain('waits for the landing, 110 min so far, first estimate 45 min');
});

const record = (item, extra) => ({
  id: `land_${item}`, project: '/project', item, owner, state: 'queued', at: NOW - 20 * MINUTE, worker: 'ses_a', title: 'Fix the draft', directory: '/copy', message: 'fix', args: [],
  submitted: NOW - 30 * MINUTE, snapshot: 'a', tree: 'b', returns: 0, runs: 0, turns: 0, outbox: [], ...extra,
});
const landingsOf = (records, copies = []) => async () => ({ records, copies, branches: new Map([['/project', 'main']]) });

it('shows where each submitted item is, and only a decision asks for the owner', async () => {
  const keys = ['proves', 'waits', 'back', 'stuck', 'unsent', 'arrived'];
  const pool = squad(keys.map((key) => ({ key })), { limit: 6 });
  for (const _ of keys) claim(pool, new Map());
  for (const key of keys) finish(pool, key, { summary: 'Made it', outcome: 'pass' });
  const readLandings = landingsOf([
    record(idOf(pool, 'proves'), { state: 'proving' }), record(idOf(pool, 'waits')),
    record(idOf(pool, 'stuck'), { state: 'decision', why: 'the proof ended with exit code 1', returns: 3, log: '/log' }),
    record(idOf(pool, 'unsent'), { state: 'unsubmitted', why: 'its copy still holds changes' }),
    record(idOf(pool, 'arrived'), { state: 'landed', commit: '0123456789abcdef', at: NOW, endedAt: NOW }),
    record('ses_lost', { state: 'decision', why: 'it conflicts with main in a.ts', returns: 3 }),
  ], [{ project: '/project', at: NOW, total: 9, changed: [{ path: '/c/old', touched: NOW - 200 * MINUTE }, { path: '/c/new', touched: NOW - MINUTE }] }]);
  const work = board({ pools: [pool], readLandings });
  const text = (await work.execute(owner, {})).board;
  const parts = sections(text);
  expect(parts['Need a decision']).toContain(idOf(pool, 'stuck'));
  expect(parts['Need a decision']).toContain('did not land: the proof ended with exit code 1');
  expect(parts['Need a decision']).toContain('ses_lost');
  expect(parts['On the way to the branch']).toContain(idOf(pool, 'proves'));
  expect(parts['On the way to the branch']).toContain('waits in the landing queue');
  expect(parts['Ended with changes nobody submitted']).toContain(idOf(pool, 'unsent'));
  expect(parts['To judge']).toBeUndefined();
  expect(text).toContain('Copies nobody claims in /project: 2 of 9 hold changes');
  expect(text).toContain('1 for over an hour');
  const summary = await work.summary(owner);
  expect(summary).toContain('2 on the way to the branch, 1 not submitted');
  const { item } = await work.execute(owner, { item: idOf(pool, 'stuck') });
  for (const part of ['returned 3 times', 'log /log', 'decision:"retry"', 'squad.rework']) expect(item).toContain(part);
  expect((await work.execute(owner, { item: idOf(pool, 'arrived') })).item).toContain('0123456789abcdef');
});

it('counts work as landed when landing ended before the turn that submitted it', async () => {
  const member = (sessionId, lands, assignedAt = NOW - 30 * MINUTE) => ({
    sessionId, title: sessionId, machine: null, model: 'p/m', state: 'done', stateSince: NOW, lastProgressAt: null,
    lastReport: { state: 'done', at: NOW, summary: 'Done', ...(lands && { lands }) }, wait: null,
    idle: false, stalled: null, hung: false, assignmentId: null, assignedAt, assignments: 1, trackId: null, tokens: 1, cost: 0,
    subtree: { agents: 0, active: 0, tokens: null, cost: null },
  });
  const readTeam = async () => ({ at: NOW, complete: true, members: [member('ses_fast', true), member('ses_later', false)], squads: [], totals: { tokens: 1, cost: 0, missingTokens: 0, lead: { tokens: 0 } } });
  const landed = { state: 'landed', commit: '0123456789abcdef', at: NOW - MINUTE, endedAt: NOW - MINUTE };
  const work = board({ readTeam, readLandings: landingsOf([record('ses_fast', landed), record('ses_later', landed)]) });
  const { Finished: judge } = sections((await work.execute(owner, {})).board);
  expect(judge).toContain('ses_later');
  expect(judge).not.toContain('ses_fast');
  expect((await work.execute(owner, { item: 'ses_fast' })).item).toContain('Landing: landed');
});

it('tells landing what the owner judged', async () => {
  const pool = squad([{ key: 'audit' }]);
  claim(pool, new Map());
  finish(pool, 'audit', { summary: 'Done', outcome: 'fail' });
  const judged = vi.fn();
  await board({ pools: [pool], judged, readLandings: landingsOf([]) }).execute(owner, { judged: ['audit', 'ses_nobody'] });
  expect(judged.mock.calls).toEqual([[owner, [idOf(pool, 'audit')]]]);
});
