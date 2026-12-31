import assert from 'node:assert/strict';
import { mkdtemp, rm, stat, writeFile } from 'node:fs/promises';
import { createRequire } from 'node:module';
import { tmpdir } from 'node:os';
import { join, resolve } from 'node:path';
import { pathToFileURL } from 'node:url';

const [consumer, reference] = process.argv.slice(2);
const require = createRequire(resolve(consumer, 'consumer.mjs'));
async function exercise(file) {
  const load = name => import(pathToFileURL(file(`lib/nodes/${name}.js`)));
  const { autoCandidates, passedOverText, refusesAgentsOf } = await load('auto');
  const { createClaimsStore } = await load('claims-store');
  const nodes = ['relay', 'direct', 'busy', 'blocked', 'missing', 'offline', 'excluded', 'personal'].map(name =>
    ({ name, id: name, auto: name !== 'excluded', agents: name !== 'personal', routes: [] }));
  const calls = [];
  const identity = 'example';
  const status = id => ({ capabilities: ['squad'], agentsOff: id === 'blocked' ? ['hub'] : [],
    models: ['model'], slots: { free: id === 'busy' ? 0 : 1, total: 2 } });
  const sources = {
    nodes: async () => nodes, local: async () => ({ included: true, free: 1 }),
    agentsOf: async () => 'hub', now: () => 100,
    liveOf: id => ({ reach: id === 'offline' ? 'offline' : 'online', checkedAt: 0, status: status(id),
      route: id === 'relay' ? 'relay' : 'direct', projects: id === 'missing' ? [] : [{ identity }] }),
    satelliteStateOf(id, project) {
      assert.equal(this, sources);
      assert.equal(project, identity);
      return 'ready';
    },
    askStatus: async (id, ms) => { calls.push([id, ms]); return status(id); },
  };
  assert(refusesAgentsOf(status('blocked'), 'hub'));
  const options = { identity, model: 'model', localName: 'here', caller: 'agent' };
  const result = await autoCandidates(sources, options);
  assert.equal(calls.length, 0);
  assert.equal(result.candidates[1].node, nodes[1]);
  assert.equal(result.candidates[2].node, nodes[0]);
  assert.deepEqual(await autoCandidates(sources, { ...options, requiredCapability: 'squad' }), result);
  assert.equal(calls.length, 5);
  const directory = await mkdtemp(join(tmpdir(), 'claims-'));
  const warnings = [];
  try {
    const store = createClaimsStore({ directory, logger: { warn: text => warnings.push(text) }, debounceMs: 30000 });
    const rows = [['session', '123456789abc']];
    store.save([['old', 'aaaaaaaaaaaa']]);
    store.save(rows);
    const writing = store.flush();
    assert.equal(store.flush(), writing);
    await writing;
    assert.deepEqual(await store.load(), rows);
    const path = join(directory, 'claims.json');
    assert.equal((await stat(path)).mode & 0o077, 0);
    await Promise.all([store.saveNow([]), store.saveNow(rows)]);
    assert.deepEqual(await store.load(), rows);
    await writeFile(path, JSON.stringify({ version: 1, claims: { session: 'invalid' } }));
    assert.deepEqual(await store.load(), []);
    assert.equal(warnings.length, 1);
    return { calls, result, warnings, reasons: passedOverText(result.passed) };
  } finally { await rm(directory, { recursive: true, force: true }); }
}
assert.deepEqual(await exercise(path => require.resolve(`@openchamber/web/server/${path}`)), await exercise(path => resolve(reference, path)));
console.log('Machine ranking, refresh, original references, ordered private claims and flush identity match');
