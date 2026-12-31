import assert from 'node:assert/strict';
import { DatabaseSync } from 'node:sqlite';
import { resolve } from 'node:path';
import { pathToFileURL } from 'node:url';

const load = name => import(pathToFileURL(resolve(process.argv[2], `lib/pools/${name}.js`)));
const [api, facts] = await Promise.all(['contracts', 'knowledge'].map(load));
const config = api.createInput.parse({ goal: 'check', approvedModels: ['p/m'] });
assert.equal(config.limit, 8);
assert.throws(() => api.createInput.parse({ ...config, roles: [{ name: 'one', model: 'p/m', target: { kind: 'auto' } }] }), /Change target in the squad role/);
const request = api.assignment.parse({ outcome: 'build', authority: 'local' });
const result = api.unitResult.parse({ source: 'coordinator', at: 1, conclusion: 'met', summary: 'ok', evidence: [] });
const pool = api.poolSchema.parse({ ...config, version: 1, owner: 'me', directory: '/tmp', poolId: 'pool_id', revision: 1,
  state: 'running', requests: [{ ...request, batch: 1, result }], tasks: [{ key: 'coordinator', state: 'running', brief: 'test' }], outbox: [], knowledge: [] });
const reports = [];
for (const raw of [
  { state: 'waiting', summary: 'ok', knowledge: [{ team: true, key: 'tip', text: 'ready' }], waitingOn: ['a'] },
  { state: 'progress', summary: 'ok', decisions: [], findings: [], waitOver: true },
  { state: 'progress', summary: 'error', outcome: 'pass', waitingOn: ['a'] },
  { state: 'failed', summary: 'error', findings: [] },
  { state: 'needs-decision', summary: 'error', question: '[squad-help]please help' },
  { state: 'done', summary: 'ok', decisions: [{ key: 'x', decision: 'cancel', dependents: 'invalid' }] },
  { state: 'done', summary: 'ok', result: { conclusion: 'met' }, decisions: [{ key: 'x', answer: 'yes' }] },
]) {
  try { reports.push(api.readWorkerReport(raw)); }
  catch (error) { reports.push(error.issues ?? error.message); }
}
assert.match(reports[2][0].message, /Remove outcome, waitingOn/);
assert.match(reports[5], /repeat openchamber_report/);
const db = new DatabaseSync(':memory:');
try {
  db.exec('CREATE TABLE pool_facts(pool TEXT,seq INTEGER,body TEXT,author TEXT,search TEXT, UNIQUE(pool,body))');
  const connection = { run: (sql, args) => db.prepare(sql).run(...args), all: (sql, args) => db.prepare(sql).all(...args) };
  const boss = pool.tasks[0];
  assert.throws(() => facts.publishTeam(connection, pool, { ...boss }, 'one', 'test'), /Members do not/);
  for (let i = 0; i < 13; i++) facts.publishTeam(connection, pool, boss, `fact${i}`, 'a  b');
  facts.publishTeam(connection, pool, boss, 'fact0', '😊'.repeat(350));
  const lines = facts.teamFacts(connection, 'me');
  assert.equal(lines.length, 12);
  assert.equal(Array.from(lines[0]).length, 300);
  assert.deepEqual(facts.teamFacts(connection, 'other'), []);
  console.log(JSON.stringify({ pool, reports, lines }));
} finally { db.close(); }
