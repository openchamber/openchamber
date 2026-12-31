import assert from 'node:assert/strict';
import { mkdtemp, rm } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { join, resolve } from 'node:path';
import { pathToFileURL } from 'node:url';

async function exercise(root) {
  const load = name => import(pathToFileURL(resolve(root, `lib/${name}.js`)));
  const { openOrchestrator } = await load('orchestrator/database');
  const { poolDemand } = await load('pools/review');
  const { poolSchema } = await load('pools/contracts');
  const directory = await mkdtemp(join(tmpdir(), 'demand-'));
  const db = openOrchestrator(directory);
  try {
    const profile = { name: 'execute', model: 'p/m' };
    const task = { state: 'queued', brief: 'test' };
    const pool = poolSchema.parse({
      poolId: 'pool_a', owner: 'owner', state: 'running', version: 1, revision: 1, directory, goal: 'test',
      approvedModels: ['p/m'], roles: [profile], limit: 3, knowledge: [], outbox: [], tasks: [
        { ...task, key: 'a', state: 'done', outcome: 'pass' },
        { ...task, key: 'b', verifies: 'a' }, { ...task, key: 'c', dependsOn: ['a'] },
        { ...task, key: 'd', phases: [{ name: 'write', brief: 'write', resources: ['checkout'] }] },
        { ...task, key: 'e', state: 'running', attempt: { profile, prompt: 'test', fence: 'f', worker: 'one' } },
        { ...task, key: 'f', worker: 'one' }, { ...task, key: 'g', state: 'done', outcome: 'fail' },
        { ...task, key: 'h', dependsOn: ['g'], dependencyConditions: { g: 'result' } },
      ],
    });
    const insert = (id, body) => db.run('INSERT INTO pools VALUES(?,?,?,?,?)', [id, 'owner', 1, JSON.stringify(body), 'summary']);
    insert('pool_a', pool);
    insert('pool_b', { tasks: [{ key: 'other', attempt: {}, resources: [], phases: [{ resources: ['checkout'] }] }] });
    assert.equal(poolDemand(db, 'other', 'pool_a', 1), null);
    assert.equal(poolDemand(db, 'owner', 'pool_a', 2), null);
    const read = () => poolDemand(db, 'owner', 'pool_a', 1);
    const before = read();
    assert.deepEqual(before.candidates.map(item => item.key), ['b', 'h']);
    db.run("UPDATE pools SET active=0 WHERE id='pool_b'");
    const after = read();
    assert.deepEqual(after.candidates.map(item => item.key), ['b', 'd', 'h']);
    db.run(`UPDATE pools SET body=json_set(body,'$.roles[0].limit',1) WHERE id='pool_a'`);
    assert.equal(read().ready, 0);
    return { before, after };
  } finally { db.close(); await rm(directory, { recursive: true, force: true }); }
}
assert.deepEqual(await exercise(process.argv[3]), await exercise(process.argv[2]));
console.log('Squad demand respects revision, active phase resources, role capacity, verifier and worker occupancy');
