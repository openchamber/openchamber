import assert from 'node:assert/strict';
import { resolve } from 'node:path';
import { pathToFileURL } from 'node:url';
const load = name => import(pathToFileURL(resolve(process.argv[2], `${name}.js`)));
const { loadSqliteOpener } = await load('lib/message-search/sqlite');
const db = loadSqliteOpener()(':memory:');
try {
  db.exec('CREATE TABLE board_marks(owner TEXT, item TEXT, through INTEGER, at INTEGER, PRIMARY KEY(owner,item))');
  const task = { key: 'a', title: 'Build', state: 'done', outcome: 'pass', summary: 'ready', finishedAt: 12, evidence: ['proof'] };
  const pool = { poolId: 'pool_team', state: 'done', goal: 'Build this', limit: 3, revision: 5, tasks: [task],
    messages: [], result: { at: 12, conclusion: 'met', summary: 'ok', source: 'records' } };
  const status = { running: 0, queued: 0, blocked: 0, tokens: 9, cost: 0.1, spendMissing: false, tasks: [task] };
  const squads = [{ pool, status }];
  const readSquads = () => ({ squads, closedTasks: 3, followUps: new Set(['wf_test@2']), unread: ['restricted'] });
  const readTeam = async () => ({ members: [], complete: false, totals: { tokens: 12, cost: 1, missingTokens: 2, lead: { tokens: 3 } } });
  const readRuns = async () => [{ id: 'wf_test', name: 'test', attempt: 2, state: 'completed', endedAt: 12, agents: [], questions: [] }];
  const options = { readSquads, readRuns, readTeam, now: () => 30, database: () => db, createError: message => new Error(message) };
  const { createWorkBoard } = await load('lib/work-board/board');
  const board = createWorkBoard(options);
  const first = await board.units('lead');
  assert.equal(first.complete, false);
  assert.deepEqual(first.unread, ['squad "restricted"']);
  assert.deepEqual(first.spend, { tokens: 12, cost: 1, missing: 2, own: 3 });
  assert.equal(first.items.length, 2);
  const [unit, run] = first.items;
  assert.equal(unit.id, 'squad_team');
  assert.equal(unit.state, 'submitted');
  assert.equal(unit.result.summary, 'ready');
  assert.equal(run.state, 'landed');
  db.run('INSERT INTO board_marks VALUES(?,?,?,?)', ['lead', 'squad_team', 12, 20]);
  assert.equal((await board.units('lead')).items[0].state, 'landed');
  assert.equal((await board.units('other')).items[0].state, 'submitted');
  pool.result = undefined;
  pool.state = 'running';
  task.state = 'running';
  task.attempt = { providerStall: { since: 9, at: 12 } };
  const [stuck] = (await board.units('other')).items;
  assert.equal(stuck.stuck, true);
  assert.equal(stuck.since, 9);
  assert.match(stuck.why, /a: stalled-on-provider/);
  const { queueSummary } = await load('lib/work-board/queue-summary');
  const reason = { text: '"workspace" held by team', code: 'lockHeld' };
  const blocker = { name: 'workspace', reason: 'resource' };
  const waiting = { key: 'q', state: 'queued', reasons: [reason, reason], waitingFor: [blocker, blocker] };
  pool.messages.push({ pending: ['a'], at: 1, text: 'next', peer: { incoming: true, title: 'other' } });
  task.attempt.idleSince = 1;
  status.tasks.push(waiting);
  status.queued = 1;
  status.now = 700000;
  const summary = queueSummary(squads);
  assert.match(summary.header, /^0 working, 1 waiting · 1 waits for "workspace", held by team/m);
  assert.match(summary.header, /Silent: "Build" in Build this/);
  assert.match(summary.header, /Undelivered: 1 messages/);
  pool.state = 'stopped';
  assert.match(queueSummary(squads).footer, /^1 tasks in 1 stopped squads/);
  const judged = [];
  const actions = createWorkBoard({ ...options, now: () => 600001,
    createError: (message, status) => Object.assign(new Error(message), { status }),
    judged: owner => judged.push(owner),
    readSquads: () => ({ squads: [], closedTasks: 0, followUps: new Set() }),
    readRuns: async () => [...await readRuns(), { ...((await readRuns())[0]), id: 'wf_new', endedAt: 400000 }],
  });
  await assert.rejects(actions.execute('owner', { item: 'missing' }), { status: 404 });
  await assert.rejects(actions.execute('owner', { item: 'wf_test', judged: ['finished'] }), { status: 400 });
  assert.match((await actions.execute('owner', { item: 'wf_test' })).item, /workflow.result with runId wf_test/);
  const bulk = await actions.execute('owner', { judged: ['finished'] });
  assert.match(bulk.board, /Marked as judged: 1/);
  assert.match(bulk.board, /1 finished within the last 5 minutes/);
  assert.deepEqual(judged, ['owner']);
  const manual = await actions.execute('owner', { judged: ['wf_new', 'wf_new'] });
  assert.match(manual.board, /Marked as judged: 1/);
  assert.equal((await actions.items('owner')).items.every(row => row.state === 'landed'), true);
} finally { db.close(); }
console.log('Board units, owner-specific marks, cross-squad follow-ups, provider stalls and partial reads match');
