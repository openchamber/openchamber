import assert from 'node:assert/strict';
import { resolve } from 'node:path';
import { pathToFileURL } from 'node:url';
async function exercise(root) {
  const load = name => import(pathToFileURL(resolve(root, `lib/${name}.js`)));
  const { taskDetails, sessionDetails, runDetails } = await load('work-board/details');
  const { loadSqliteOpener } = await load('message-search/sqlite');
  const db = loadSqliteOpener()(':memory:');
  try {
    db.exec('CREATE TABLE lead_assignments(owner,member,sent);CREATE TABLE lead_facts(owner,sequence,body)');
    db.run('INSERT INTO lead_assignments VALUES(?,?,?)', ['lead', 'remote:s1', 42]);
    for (const machineId of ['remote', 'wrong']) {
      const row = { source: 'session', id: 'm', sessionId: 's1', machineId, at: 1, state: 'done', text: machineId };
      db.run('INSERT INTO lead_facts VALUES(?,?,?)', ['lead', 1, JSON.stringify(row)]);
    }
    const team = { members: [{ sessionId: 's1', machine: 'A', machineId: 'remote',
      wait: { on: [{ id: 'c', label: ' build ', ended: true, lastOutputAt: 4 }] } }], at: 360004 };
    const session = sessionDetails(() => db, 'lead', team, { id: 's1', machine: 'A', state: 'stopped' });
    assert.equal(session.reports.length, 1);
    assert.match(session.reports[0], /remote$/);
    const run = runDetails({ id: 'wf', resultPreview: 0, questions: [{ question: 'why?' }],
      agents: Array.from({ length: 22 }, (_, i) => ({ key: `agent${i}`, label: 'task', state: 'failed', error: 'failed' })) });
    const task = { key: 'test', attempts: 2, summary: 'z'.repeat(8001), evidence: ['one', 'two'],
      findings: [{ id: 'a', title: 'problem', detail: 'failure' }], artifacts: [{}],
      history: [{ attempt: 1, startedAt: 1, finishedAt: 99999, worker: 'A', reason: 'failed', requestedHelp: true }] };
    const tasks = ['submitted', 'needs decision', 'blocked'].flatMap(state => [false, true].map(escalated =>
      taskDetails({ poolId: 'pool_team' }, { ...task, escalated, state, outcome: 'pass', continueAfterQuestion: true }, { state })));
    return { session, run, tasks };
  } finally { db.close(); }
}
assert.deepEqual(await exercise(process.argv[3]), await exercise(process.argv[2]));
console.log('Board detail limits, machine-specific evidence, unanswered prompts and next actions match');
