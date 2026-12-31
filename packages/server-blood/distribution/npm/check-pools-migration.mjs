import assert from 'node:assert/strict';
import { mkdtempSync, rmSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join, resolve } from 'node:path';
import { pathToFileURL } from 'node:url';

const from = root => name => import(pathToFileURL(resolve(root, `lib/${name}.js`)));
const current = from(process.argv[2]);
const older = from(process.argv[3]);
const dir = mkdtempSync(join(tmpdir(), 'pool-migration-'));
const sorted = value => JSON.stringify(value, (_, row) => row && !Array.isArray(row) && Object(row) === row
  ? Object.fromEntries(Object.entries(row).sort(([a], [b]) => a < b ? -1 : 1)) : row);
const now = Date.now;
Date.now = () => 1700000000000;
try {
  const { create, claim, remember, settle } = await older('pools/queue');
  const before = (await older('pools/store')).createPoolStore(dir);
  const pool = create('lead', '/repo', { goal: 'Ship', approvedModels: ['p/m'], tasks: [
    { key: 'one', brief: 'Build' }, { key: 'two', brief: 'Check', role: 'verify', verifies: 'one' }, { key: 'three', brief: 'Publish', dependsOn: ['one'] },
  ] });
  pool.poolId = 'pool_old';
  delete pool.explicitVerification;
  const [one, two] = pool.tasks;
  claim(pool, new Map(), undefined, one);
  settle(pool, one, JSON.stringify({ outcome: 'pass', summary: 'built', evidence: ['log'] }));
  remember(pool, ['port 80'], one);
  claim(pool, new Map(), undefined, two);
  two.attempt.fence = 'fence';
  Object.assign(two.attempt, { admitted: true, sessionId: 'ses', updates: [{ state: 'waiting', summary: 'waits', evidence: [], knowledge: [], tasks: [] }], waitSince: 5 });
  before.transaction(save => save(pool));
  before.close();
  const { openOrchestrator } = await current('orchestrator/database');
  const { createPoolStore } = await current('pools/store');
  const { poolStatus } = await current('pools/status');
  const read = () => {
    const store = createPoolStore(dir);
    const saved = store.get('pool_old');
    const view = { pool: saved, active: store.active().length, plans: store.plans(), owned: store.owned('lead', true), page: store.page('pool_old', { query: '', knowledge: [], after: 0, limit: 20 }),
      details: store.details('lead', 'pool_old'), one: store.details('lead', 'pool_old', 'one'), status: poolStatus(saved, store.plans(), id => ({ tokens: id.length, cost: 1, updatedAt: 9 }), 1700000060000) };
    store.close();
    const db = openOrchestrator(dir);
    const tables = db.all("SELECT name,sql FROM sqlite_master WHERE name LIKE 'pool%' ORDER BY name");
    const rows = tables.filter(row => row.sql?.startsWith('CREATE TABLE')).map(({ name }) => [name, db.all(`SELECT * FROM ${name}`).length]);
    const version = db.get('PRAGMA user_version');
    db.close();
    return sorted({ view, tables, rows, version });
  };
  const first = read();
  assert.equal(read(), first);
  assert.equal(read(), first);
  const { view } = JSON.parse(first);
  assert.equal(view.pool.tasks[1].legacyVerify, true);
  assert.equal(view.page.facts[0].text, 'port 80');
  assert.equal(view.status.tasks[1].sessionId, 'ses');
  // A build with the 2.12.1 status also returns resources for every task. The current upstream omits an empty one.
  for (const task of view.status.tasks) {
    if (view.status.free !== undefined) assert.ok(Array.isArray(task.resources));
    if (!task.resources?.length) delete task.resources;
  }
  delete view.status.free;
  console.log(sorted({ ...JSON.parse(first), view }).replaceAll(`"pid":${process.pid}`, '"pid":0').replace(/oc-squad-[a-f0-9]{32}/g, 'oc-squad').replace(/[a-f0-9]{8}-[a-f0-9-]{27}/g, 'uuid'));
} finally { Date.now = now; rmSync(dir, { recursive: true, force: true }); }
