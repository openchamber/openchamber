import assert from 'node:assert/strict';
import fs from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { join, resolve } from 'node:path';
import { pathToFileURL } from 'node:url';
const { createGitNetworkOperationStore: create } = await import(pathToFileURL(resolve(process.argv[2], 'build/server/lib/git/network-operation-storage.js')));
const home = await fs.mkdtemp(join(tmpdir(), 'git-network-'));
try {
  const filePath = join(home, 'operations.json');
  let time = 100;
  const options = { filePath, now: () => time, maxRecords: 2, terminalRetentionMs: 20 };
  const store = create(options);
  assert.ok(Object.isFrozen(store));
  const endpoint = { displayUrl: 'git@example.invalid:repo', fingerprint: 'remote' };
  const remote = { name: 'origin', endpoint, sourceRef: 'refs/heads/main', destinationRef: 'refs/heads/main' };
  const plan = {
    operationId: 'one', state: 'planned', completedSteps: [], runtimeIdentity: { id: 'local', platform: 'web' },
    transport: { mode: 'system', verification: { status: 'unverified', reason: 'system-credentials' }, actor: { id: 'private' } },
    target: { operation: 'sync', repositoryId: 'repo', configRevision: 'cfg', bindingRevision: 0,
      fetch: remote, push: remote, pull: { destinationRef: remote.destinationRef }, directory: 'private' },
  };
  const invalid = { code: 'GIT_NETWORK_OPERATION_STORAGE_INVALID' };
  const conflict = { code: 'GIT_NETWORK_OPERATION_EXISTS', status: 409 };
  await assert.rejects(store.claim({ ...plan, target: { operation: 'other' } }), invalid);
  const [first, second] = await Promise.allSettled([store.claim(plan), store.claim(plan)]);
  assert.equal(first.status, 'fulfilled');
  assert.equal(second.reason.code, conflict.code);
  assert.equal(first.value.target.fetch.endpoint.displayUrl, 'example.invalid:repo');
  assert.ok(!(await fs.readFile(filePath, 'utf8')).includes('private'));
  first.value.target.configRevision = 'changed';
  assert.equal((await store.read('one')).target.configRevision, 'cfg');
  const running = { ...plan, state: 'running', completedSteps: ['validated'] };
  await store.update('one', { snapshot: running, remotePublicationStarted: true });
  await assert.rejects(store.update('one', { snapshot: { ...running, completedSteps: [] } }), conflict);
  await assert.rejects(store.update('one', { snapshot: { ...running, target: { ...plan.target, repositoryId: 'other' } } }), conflict);
  await store.claim({ ...plan, operationId: 'two' });
  await assert.rejects(store.claim({ ...plan, operationId: 'three' }), { code: 'GIT_NETWORK_OPERATION_CAPACITY' });
  assert.equal((await store.recover())[0].state, 'running');
  const next = create(options);
  const recovered = await next.recover();
  assert.deepEqual(recovered.map(s => s.state), ['outcome-unknown', 'cancelled']);
  assert.deepEqual(recovered[0].stepResults.map(s => s.status), ['succeeded', 'succeeded', 'cancelled']);
  await next.claim({ ...plan, operationId: 'three' });
  assert.equal(await next.read('two'), null);
  const fixture = { operationId: 'three', state: 'running', completedSteps: [], target: { operation: 'checkout-hydration' },
    runtimeIdentity: plan.runtimeIdentity, transport: null };
  const records = JSON.parse(await fs.readFile(filePath, 'utf8'));
  records.records.three.snapshot.target = { operation: 'future', hint: 'opaque' };
  const warnings = [];
  const warn = console.warn;
  try {
    console.warn = value => warnings.push(value);
    await fs.writeFile(filePath, JSON.stringify(records));
    assert.equal((await next.read('three')).target.operation, 'future');
    await next.read('three');
    assert.equal(warnings.length, 1);
    records.records.three.snapshot.target.hint = '/private';
    await fs.writeFile(filePath, JSON.stringify(records));
    await assert.rejects(next.read('three'), invalid);
  } finally { console.warn = warn; }
  await fs.unlink(filePath);
  await next.claim({ ...fixture, state: 'planned' });
  const failure = new Error('disk');
  const broken = create({ ...options, fsImpl: { ...fs, rename: async () => { throw failure; } } });
  await assert.rejects(broken.update('three', { snapshot: fixture }), error => error === failure);
  assert.equal((await next.read('three')).state, 'planned');
  await next.update('three', { snapshot: fixture });
  const snapshot = { ...fixture, state: 'failed', error: { code: 'TRANSPORT_FAILED', message: 'private' } };
  const result = await next.update('three', { snapshot });
  assert.equal(result.error.message, 'Git transport failed');
  assert.deepEqual(await next.update('three', { snapshot }), result);
  time += 20;
  assert.equal(await next.read('three'), null);
  if (process.platform !== 'win32') {
    await fs.chmod(filePath, 0o644);
    await assert.rejects(next.recover(), invalid);
  }
  console.log(JSON.stringify({ recovered, warnings, result }));
} finally { await fs.rm(home, { recursive: true, force: true }); }
