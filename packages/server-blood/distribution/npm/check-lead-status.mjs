import assert from 'node:assert/strict';
import { mkdtempSync, rmSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join, resolve } from 'node:path';
import { pathToFileURL } from 'node:url';
const load = name => import(pathToFileURL(resolve(process.argv[2], `lib/session-lead/${name}.js`)));
const { createLeadJournal } = await load('journal');
const { createTeamStatus } = await load('team-status');
const root = mkdtempSync(join(tmpdir(), 'lead-status-'));
const journal = createLeadJournal(root, message => new Error(message));
const original = Date.now;
try {
  const owner = 'lead';
  Date.now = () => 180030;
  const db = journal.database();
  db.run('INSERT INTO lead_assignments(owner,id,member,direction,sent) VALUES(?,?,?,?,?)', [owner, 'work', 'a', null, 90]);
  const report = { id: 'f', source: 'session', sessionId: 'a', state: 'done', text: 'a     b', at: 80 };
  db.run('INSERT INTO lead_facts(owner,id,body) VALUES(?,?,?)', [owner, report.id, JSON.stringify(report)]);
  const members = new Map(['a', 'b', 'remote:c', 'd', 'e'].map(key => [key, `Worker ${key}`]));
  const workers = new Map([...members.keys()].map(key => [key, { sessionId: key.split(':').at(-1), machine: key.includes(':') ? 'remote' : null, tokens: 1 }]));
  workers.set('child', { tokens: 5, cost: 0.1 });
  const live = new Map([['child', 60], ['b', 42]]);
  const dispatch = [];
  const deliveryProblems = new Map();
  const read = createTeamStatus({
    journal, steps: new Map(), complete: () => true, isHeld: () => false,
    roster: { live: () => live, hasSnapshot: () => false, known: key => key !== 'remote:c' },
    directions: {
      inventory: () => ({ workers, members, deliveryProblems, descend: ([key]) => key === 'a' ? [key, 'child'] : [key] }),
      read: () => new Map([['x', { id: 'x', assignmentIds: ['work'] }]]), loadRemote: async () => {},
    },
    readWaits: async () => [...dispatch, { sessionId: 'd', parentSessionId: owner, dispatchedAt: 20, held: { since: 30 } }],
    readPoolStatus: () => [{ squadId: 'squad', goal: 'x'.repeat(260), tasks: Array.from({ length: 22 }, (_, key) => ({ key, waitingFor: ['work'] })) }],
  });
  const status = await read(owner);
  assert.equal(status.complete, false);
  assert.deepEqual(status.members.map(item => item.state), ['waiting', 'working', 'unknown', 'waiting', 'idle']);
  assert.equal(status.members[0].trackId, 'x');
  assert.equal(status.members[0].subtree.tokens, 5);
  assert.equal(status.members[3].wait.ageMinutes, 3);
  assert.equal(status.squads[0].waitingOmitted, 2);
  assert.equal(status.squads[0].goal.length, 240);
  const reports = new Map([['a', { ...report, at: 100 }], ['remote:c', { state: 'waiting', at: 100, text: 'wait', wait: { since: 30, waitingFor: 'build', minutes: 5 } }]]);
  const observed = await read(owner, undefined, { live, reports, held: new Set(['b']), known: new Set() }, true);
  assert.equal(observed.complete, true);
  assert.equal(observed.totals.tokens, 10);
  assert.deepEqual(observed.members.map(item => item.state), ['done', 'blocked', 'waiting', 'waiting', 'unknown']);
  dispatch.push({ sessionId: 'b', parentSessionId: owner, deliveryProblem: true, dispatchedAt: 60, provider: { stall: { at: 45, since: 40 } } });
  deliveryProblems.set('remote:c', 42);
  reports.set('a', { ...report, state: 'cancelled', at: 100 });
  const failed = await read(owner, undefined, { live, reports, held: new Set(['b']), known: new Set() });
  assert.equal(failed.totals.failed, 3);
  assert.equal(failed.members[1].stateSince, 60);
  assert.equal(failed.members[1].providerStall.at, 45);
  console.log(JSON.stringify([status, observed, failed]));
} finally { Date.now = original; journal.close(); rmSync(root, { force: true, recursive: true }); }
