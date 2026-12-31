import assert from 'node:assert/strict';
import { randomUUID } from 'node:crypto';
import { mkdtemp, rm, stat, writeFile } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { join, resolve } from 'node:path';
import { pathToFileURL } from 'node:url';

async function exercise(root) {
  const load = name => import(pathToFileURL(resolve(root, `lib/${name}.js`)));
  const { openOrchestrator, hasOrchestrator } = await load('orchestrator/database');
  const { directionSchema, schema } = await load('orchestrator/schema');
  const { loadSqliteOpener } = await load('message-search/sqlite');
  const contracts = await load('pools/contracts');
  const facts = await load('pools/knowledge');
  const files = await load('pools/artifacts');
  const dir = await mkdtemp(join(tmpdir(), 'orchestrator-'));
  const fence = randomUUID();
  const input = [{ kind: 'test', label: 'Result', text: 'one' }, { kind: 'before', label: 'Proof', name: 'proof.png' }];
  const staged = join(tmpdir(), files.artifactPrompt(fence).match(/oc-squad-[a-f0-9]+-proof.png/)[0]);
  let db;
  try {
    const reports = [];
    for (const raw of [
      { summary: 'working', state: 'progress', outcome: 'pass' },
      { summary: 'busy', state: 'waiting', minutes: 3 },
      { summary: 'failed', state: 'failed', findings: [] },
      { summary: 'reason', state: 'needs-decision', question: '[squad-help]please help' },
    ]) {
      try { reports.push(contracts.readWorkerReport(raw)); }
      catch (error) { reports.push(error.issues); }
    }
    assert.equal(reports[3].help.task, 'please help');
    assert.match(reports[0][0].message, /progress/);
    const config = contracts.createInput.parse({ goal: 'test', approvedModels: ['local/model'] });
    const pool = contracts.poolSchema.parse({ ...config, version: 1, poolId: 'pool_one', owner: 'owner', directory: '/work',
      revision: 1, state: 'running', knowledge: [{ source: 'one', text: 'first' }], outbox: [] });
    assert.equal(hasOrchestrator(dir, 'pools'), false);
    const old = loadSqliteOpener()(join(dir, 'pools.sqlite'));
    old.exec('CREATE TABLE pools(id TEXT PRIMARY KEY, owner TEXT NOT NULL, active INTEGER NOT NULL, body TEXT NOT NULL, summary TEXT NOT NULL)');
    old.run('INSERT INTO pools VALUES(?,?,?,?,?)', [pool.poolId, 'owner', 1, JSON.stringify(pool), 'summary']);
    old.close();
    assert.equal(hasOrchestrator(dir, 'pools'), true);
    db = openOrchestrator(dir);
    assert.equal((await stat(join(dir, 'openchamber.sqlite'))).mode & 0o777, 0o600);
    assert.equal(db.get('PRAGMA user_version').user_version, 13);
    assert.equal(facts.latest(db, pool.poolId).newest, 1);
    facts.publish(db, pool.poolId, [...pool.knowledge, ...Array.from({ length: 15 }, (_, id) => ({ source: 'two', text: id + 'x'.repeat(7000) }))]);
    const page = facts.page(db, pool.poolId, contracts.knowledgeInput.parse({ query: 'TWO' }));
    assert.equal(page.hasMore, true);
    const latest = facts.latest(db, pool.poolId);
    assert.equal(latest.newest, 16);
    assert.ok(latest.omitted > 0);
    await writeFile(staged, Buffer.from('89504e470d0a1a0a', 'hex'), { mode: 0o600 });
    const captured = files.captureArtifacts(fence, input);
    files.discardStagedArtifacts(fence, input);
    await assert.rejects(stat(staged), { code: 'ENOENT' });
    assert.throws(() => files.saveArtifacts(db, pool.poolId, 'task', input, ['YQ==', captured[1]]), { statusCode: 400 });
    const artifacts = files.saveArtifacts(db, pool.poolId, 'task', input, captured);
    db.run('UPDATE pools SET body=?', [JSON.stringify({ tasks: [{ key: 'task', artifacts }] })]);
    const read = owner => files.readArtifact(db, owner, pool.poolId, 'task', artifacts[1].id);
    assert.throws(() => read('other'), { statusCode: 404 });
    const { mime, base64 } = read('owner');
    assert.equal(mime, 'image/png');
    assert.equal(base64, captured[1]);
    db.run('DELETE FROM pools');
    assert.equal(db.get('SELECT count(*) AS n FROM pool_artifacts').n, 0);
    db.close();
    db = openOrchestrator(dir);
    const tables = db.all("SELECT name,sql FROM sqlite_master WHERE type='table' ORDER BY name");
    db.exec('PRAGMA user_version=14');
    assert.throws(() => openOrchestrator(dir), /Unsupported/);
    return { reports, page, latest, tables, mime, base64, schema, directionSchema, prompt: files.artifactPrompt('same') };
  } finally { db?.close(); await rm(staged, { force: true }); await rm(dir, { recursive: true, force: true }); }
}
assert.deepEqual(await exercise(process.argv[3]), await exercise(process.argv[2]));
console.log('SQLite migration, fact budgets, report contracts, staged bytes, scoped retrieval and cascade match');
