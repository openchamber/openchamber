import assert from 'node:assert/strict';
import { mkdtemp, rm, writeFile } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { join, resolve } from 'node:path';
import { pathToFileURL } from 'node:url';
const api = await import(pathToFileURL(resolve(process.argv[2], 'lib/source-control/mutation-storage.js')));
const root = await mkdtemp(join(tmpdir(), 'forge-mutation-'));
const filePath = join(root, 'mutations.json');
try {
  let time = 100;
  const store = api.createMutationStore({ filePath, now: () => time, maxRecords: 2, terminalTtlMs: 100 });
  const claim = { key: 'first', inputDigest: 'a', kind: 'issue-update',
    actor: { provider: 'gitlab', instance: 'https://gitlab.example', accountId: 'offline' },
    target: { repositoryId: 'r', primaryRemote: 'origin', bindingRevision: 1, project: { id: 'p', owner: 'org', name: 'app' } } };
  const first = await Promise.all([store.claim(claim), store.claim(claim), store.claim({ ...claim, inputDigest: 'b' })]);
  assert.deepEqual(first.map(row => row.status), ['claimed', 'existing', 'conflict']);
  assert.notEqual(first[0].record.actor, claim.actor);
  assert(Object.isFrozen(api.SOURCE_CONTROL_MUTATION_KINDS));
  const out = [api.SOURCE_CONTROL_MUTATION_KINDS, first];
  await store.claim({ ...claim, key: '__proto__' });
  await assert.rejects(store.claim({ ...claim, key: 'third' }), { code: 'SOURCE_CONTROL_MUTATION_CAPACITY' });
  await assert.rejects(store.complete('first', 'b', { state: 'failed' }), { code: 'SOURCE_CONTROL_MUTATION_CONFLICT' });
  time++;
  const completion = { state: 'succeeded', result: { merged: false, number: 7 } };
  out.push(await store.complete('first', 'a', completion));
  out.push(await store.complete('first', 'a', { ...completion, result: { number: 7, merged: false } }));
  await store.claim({ ...claim, key: 'third' });
  assert.equal(await store.read('first'), null);
  await store.complete('__proto__', 'a', { state: 'outcome-unknown' });
  await store.complete('third', 'a', { state: 'failed', result: { failureStatus: 500 } });
  time += 200;
  out.push(await store.claim(claim), await store.list());
  assert.equal((await store.read('__proto__')).state, 'outcome-unknown');
  assert.equal(await store.read('third'), null);
  assert.equal(await store.withExecutionLock('first', () => claim), claim);
  await writeFile(filePath, '{"version":1,"records":{"bad":{}}}');
  await assert.rejects(store.list(), { code: 'INVALID_SOURCE_CONTROL_MUTATIONS' });
  console.log(JSON.stringify(out));
} finally {
  await rm(root, { force: true, recursive: true });
}
