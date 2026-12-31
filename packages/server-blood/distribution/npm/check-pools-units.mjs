import assert from 'node:assert/strict';
import { resolve } from 'node:path';
import { pathToFileURL } from 'node:url';

const load = name => import(pathToFileURL(resolve(process.argv[2], `lib/pools/${name}.js`)));
const [units, manager, wait, records] = await Promise.all(['unit-result', 'coordinator', 'member-wait', 'record-result'].map(load));
const good = { key: 'a', title: 'Build', state: 'done', outcome: 'pass', summary: 'ready', finishedAt: 12, evidence: ['proof'], batch: 2 };
const bad = { key: 'b', brief: 'Check', state: 'blocked', question: 'Where?', verifies: 'a', requireAcceptance: true };
const silent = { key: 'coordinator', question: 'Which?', attempt: { stallAt: 20, progressAt: 20 }, state: 'queued' };
const reply = { key: 'reply', state: 'queued', replyTo: 'a' };
const parked = { key: 'c', state: 'running', title: 'Wait', source: 'b', attempt: {
  admitted: true, parked: true, waitSince: 7, updates: [{ summary: 'earlier' }, { summary: 'build', waitingOn: ['a'] }],
  providerStall: { since: 2, at: 5, error: 'slow' },
} };
const request = { batch: 2 };
const pool = { poolId: 'pool_team', state: 'running', goal: 'Goal', limit: 3, revision: 5, authority: 'Local',
  requests: [{ result: {} }, request], tasks: [silent, good, reply, bad, parked], batches: [{ batch: 2, outcome: 'one' }], result: { decision: 'Approve?' } };
const status = { running: 1, queued: 1, blocked: 1, tokens: 9, cost: 0.1, spendMissing: false,
  tasks: [silent, good, reply, bad, { ...parked, parked: 'build', why: 'needs input' }] };
assert.equal(manager.coordinatorTask(pool), silent);
assert.equal(manager.currentRequest(pool), request);
assert.equal(manager.members(pool)[0], good);
assert.equal(manager.reservedForLead(pool, good), true);
assert.equal(units.composeResult(pool), undefined);
const summary = units.unitStatus(pool, status);
assert.equal(summary.why, 'Which?\nApprove?\nWhere?\nCoordinator silent, claim still active');
assert.equal(summary.squadId, 'squad_team');
assert.deepEqual(summary.queue, [{ key: 'c', title: 'Wait', why: 'needs input' }]);
const manual = { ...pool, requests: undefined, state: 'stopped', result: undefined, tasks: [good, reply, bad, parked] };
const result = units.composeResult(manual);
assert.equal(result.conclusion, 'partly');
assert.deepEqual(result, records.composeRecords([good, bad, parked]));
const long = records.composeRecords(Array.from({ length: 34 }, () => ({ ...good, summary: '😊'.repeat(5000) })));
assert.equal(long.evidence.length, 32);
assert.equal(long.evidence[0].length, 8000);
const batches = units.manualBatches(manual);
assert.deepEqual(batches.map(row => row.batch), [2, 1]);
assert.equal(batches[0].result.conclusion, 'met');
assert.equal(batches[1].result, undefined);
const text = manager.resultText({ ...result, closures: [{ key: 'x', reason: 'duplicate' }] });
assert.equal(wait.allParked([good, parked])[0], parked);
assert.deepEqual(wait.allParked([bad, parked]), []);
assert.equal(wait.parked(undefined), undefined);
assert.equal(wait.parked({ ...parked.attempt, report: {} }), false);
assert.equal(wait.needs(parked.attempt, 60006), 'parked, needs: build (0 min)');
assert.equal(wait.working(parked), false);
const claim = { admitted: true, idleSince: 12 };
assert.equal(wait.observeMember(claim, 'job'), true);
assert.equal(claim.idleSince, 12);
assert.equal(wait.working({ attempt: claim }), true);
assert.equal(wait.observeMember(claim, 'active'), true);
assert.equal('idleSince' in claim, false);
assert.equal(wait.observeMember({ report: {} }, 'job'), false);
const full = wait.memberResult(pool, parked.attempt);
assert.deepEqual(JSON.parse(full).evidence, ['proof']);
const brief = wait.memberResult({ tasks: [{ ...good, evidence: ['😊'.repeat(32000)] }] }, parked.attempt);
assert.equal(JSON.parse(brief).evidence, undefined);
console.log(JSON.stringify({ summary, result, text, batches, full, brief, lines: wait.parkedLines([parked, bad], 60006),
  manual: units.unitStatus(manual, status), empty: records.composeRecords([]) }));
