import assert from 'node:assert/strict';
import { execFileSync, spawn } from 'node:child_process';
import { createHash } from 'node:crypto';
import { mkdtemp, writeFile, readFile, readdir, rm, stat } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { dirname, join, resolve } from 'node:path';
import { pathToFileURL } from 'node:url';
const load = name => import(pathToFileURL(resolve(process.argv[2], 'build/server/lib', `${name}.js`)));
const { createNetworkOperations: create, createTrustedDirectoriesConfig: trust } = await load('git/network-operations');
const { fingerprintRemoteUrl } = await load('source-control/url-redaction');
const { createGitNetworkOperationStore } = await load('git/network-operation-storage');
const { createGitCredentialBroker } = await load('git/credential-broker');
const home = await mkdtemp(join(tmpdir(), 'git-network-'));
const events = [];
const env = { PATH: process.env.PATH, HOME: home, GIT_CONFIG_NOSYSTEM: '1', GIT_AUTHOR_NAME: 'Test', GIT_AUTHOR_EMAIL: 'test@example.invalid',
  GIT_COMMITTER_NAME: 'Test', GIT_COMMITTER_EMAIL: 'test@example.invalid', GIT_AUTHOR_DATE: '2021-01-01T00:00:00Z', GIT_COMMITTER_DATE: '2021-01-01T00:00:00Z' };
const git = (cwd, ...args) => execFileSync('git', args, { cwd, env, encoding: 'utf8', stdio: ['ignore', 'pipe', 'pipe'] }).trim();
const url = 'https://example.invalid/repo.git';
const endpoint = { displayUrl: url, fingerprint: fingerprintRemoteUrl(url) };
const remote = { name: 'origin', endpoint };
const ref = 'refs/heads/main';
const directory = join(home, 'source');
const bare = join(home, 'bare');
const common = { directory, repositoryId: 'repository', configRevision: 'cfg', bindingRevision: 1 };
const side = { remote, transportMode: 'system', sourceRef: ref, destinationRef: ref };
const fetch = { ...side, destinationRef: 'refs/remotes/origin/main' };
let revision = 'one';
let seq = 0;
const options = {
  inheritedEnv: env, runtimeIdentity: { id: 'one', platform: 'web' }, idFactory: () => `op${++seq}`,
  credentialResolver: { resolve() { throw new Error('No managed credential for the fixture'); } },
  validateGitTransportContext: async () => ({ endpoint: url, endpointFingerprint: endpoint.fingerprint, transportMode: 'system', transportRevision: revision }),
};
try {
  assert.throws(() => create(), TypeError);
  const config = trust({ inheritedEnv: env, tmpdir: () => home });
  assert.equal(await config(), null);
  for (const value of ['one', 'quote"slash\\', 'bad\nline', '']) git(home, 'config', '--global', '--add', 'safe.directory', value);
  const file = await config();
  assert.equal((await stat(file)).mode & 0o777, 0o600);
  const content = await readFile(file, 'utf8');
  assert.ok(!content.includes('bad'));
  events.push(content);
  await rm(dirname(file), { recursive: true });
  assert.equal(await readFile(await config(), 'utf8'), content);
  git(home, 'init', '--bare', '-b', 'main', bare);
  git(home, 'init', '-b', 'main', directory);
  git(home, 'config', '--global', `url.file://${bare}.insteadOf`, url);
  git(directory, 'remote', 'add', 'origin', url);
  await writeFile(join(directory, 'note'), 'first\n');
  git(directory, 'add', 'note');
  git(directory, 'commit', '-m', 'first');
  const head = git(directory, 'rev-parse', 'HEAD');
  const filePath = join(home, 'operations.json');
  const auditStore = {
    async plan(record) { events.push(record); return { status: 'claimed' }; },
    async start(id) { events.push(['start', id]); },
    async finish(id, result) { events.push(['finish', id, result]); },
  };
  const api = create({ ...options, operationStore: createGitNetworkOperationStore({ filePath }), auditStore });
  assert.ok(Object.isFrozen(api));
  async function execute(request, state = 'succeeded') {
    const plan = await api.plan(request);
    const operation = api.execute(plan.operationId);
    assert.equal(operation, api.execute(plan.operationId));
    const result = await operation;
    assert.equal(result.state, state, JSON.stringify(result));
    assert.deepEqual(await api.get(plan.operationId), result);
    events.push(result);
    return result;
  }
  await execute({ ...common, ...side, operation: 'push', configureUpstream: true });
  assert.equal(git(bare, 'rev-parse', ref), head);
  assert.equal(git(directory, 'config', 'branch.main.remote'), 'origin');
  await execute({ ...common, operation: 'fetch', remote, transportMode: 'system', fetchScope: 'remote' });
  await execute({ ...common, ...side, operation: 'pull' });
  assert.equal(git(directory, 'for-each-ref', 'refs/openchamber/network'), '');
  await execute({ ...common, operation: 'sync', fetch, pull: { destinationRef: ref }, push: side });
  await execute({ ...common, operation: 'checkout-hydration', remote });
  const deletion = { ...common, operation: 'delete-remote-branch', remote, destinationRef: ref, transportMode: 'system' };
  assert.equal((await execute(deletion, 'failed')).error.code, 'INVALID_REQUEST');
  const topic = 'refs/heads/topic';
  await execute({ ...common, ...side, operation: 'push', destinationRef: topic });
  await execute({ ...deletion, destinationRef: topic });
  assert.equal(git(bare, 'for-each-ref', topic), '');
  const stale = await api.plan({ ...common, ...fetch, operation: 'fetch' });
  revision = 'two';
  assert.equal((await api.execute(stale.operationId)).state, 'conflicted');
  const cancelled = await api.plan({ ...common, ...fetch, operation: 'fetch' });
  assert.equal((await api.cancel(cancelled.operationId)).state, 'cancelled');
  const recovered = create({ ...options, operationStore: createGitNetworkOperationStore({ filePath }) });
  assert.equal((await recovered.get(stale.operationId)).state, 'conflicted');
  assert.ok(!(await readFile(filePath, 'utf8')).includes(home));
  const local = create({ ...options, bindClonedRepository: async input => {
    assert.equal(input.approvedEndpoint, url);
    events.push(input.transportMode);
  } });
  const destinationPath = join(home, 'checkout');
  const clone = await local.cloneRepository({ remoteUrl: url, destinationPath, unverifiedConfirmed: true });
  assert.equal(clone.state, 'succeeded', JSON.stringify(clone));
  assert.equal(await readFile(join(destinationPath, 'note'), 'utf8'), 'first\n');
  assert.equal((await readdir(home)).some(name => name.startsWith('.checkout.') || name.startsWith('.openchamber-quarantine')), false);
  events.push(clone.completedSteps, clone.hydration);
  await assert.rejects(local.cloneRepository({ remoteUrl: url, destinationPath, unverifiedConfirmed: true }), { code: 'CONFLICT' });
  const input = { directory, parentRemoteName: 'origin', parentEndpoint: url };
  events.push(await local.inspectCheckoutHydration(input), await local.hydrateBoundCheckout(input));
  const trustInput = { directory, repositoryId: 'repository', headSha: head, digest: 'first', nullRef: '0'.repeat(40),
    inspect: async () => ({ digest: 'first', actions: [{ kind: 'command', command: 'echo ran > action-result' }] }) };
  assert.equal((await local.decideCheckoutTrust({ ...trustInput, decision: 'skip' })).state, 'skipped');
  await assert.rejects(local.decideCheckoutTrust({ ...trustInput, digest: 'stale', decision: 'run' }), { code: 'STALE_CONFIG' });
  assert.equal((await local.decideCheckoutTrust({ ...trustInput, decision: 'run' })).state, 'succeeded');
  assert.equal(await readFile(join(directory, 'action-result'), 'utf8'), 'ran\n');
  let started;
  const ready = new Promise(resolve => { started = resolve; });
  const slow = create({ ...options, spawnImpl(binary, args, settings) {
    if (args[0] !== 'fetch') return spawn(binary, args, settings);
    const child = spawn('sleep', ['30'], settings);
    child.once('spawn', started);
    return child;
  } });
  const pending = await slow.plan({ ...common, ...fetch, operation: 'fetch' });
  const operation = slow.execute(pending.operationId);
  await ready;
  await slow.cancel(pending.operationId);
  assert.equal((await operation).state, 'cancelled');
  const broker = createGitCredentialBroker();
  try {
    let checks = 0;
    const managed = create({ ...options, credentialBroker: broker, credentialResolver: { resolve: async ({ endpoint }) => ({
      mode: 'managed', transport: 'https', allowedEndpoint: endpoint, username: 'test', password: 'synthetic',
    }) }, validateGitTransportContext: async () => ({ endpoint: url, endpointFingerprint: endpoint.fingerprint,
      transportMode: 'managed', credentialId: 'test', transportRevision: ++checks === 4 ? 'changed' : 'original' }) });
    const request = await managed.plan({ ...common, ...fetch, operation: 'fetch', transportMode: 'managed' });
    const result = await managed.execute(request.operationId);
    assert.equal(result.state, 'conflicted', JSON.stringify(result));
    assert.deepEqual(result.completedSteps, ['validated', 'authenticated']);
    assert.equal(broker.snapshot().activeOperations, 0);
    assert.ok(!JSON.stringify(result).includes('synthetic'));
    events.push(result);
  } finally { await broker.close(); }
  await writeFile(join(directory, '.gitmodules'), '[submodule "lib"]\n\tpath = lib\n\turl = https://example.invalid/lib.git\n');
  git(directory, 'add', '.gitmodules');
  git(directory, 'update-index', '--add', '--cacheinfo', `160000,${head},lib`);
  git(directory, 'commit', '-m', 'module');
  const inspection = await local.inspectCheckoutHydration(input);
  assert.equal(inspection.requirements[0].kind, 'submodule');
  assert.deepEqual(await local.inspectCheckoutAuxiliary({ ...input, path: 'lib', kind: 'submodule' }),
    { ...inspection.requirements[0], rawEndpoint: 'https://example.invalid/lib.git' });
  const blocked = await local.hydrateBoundCheckout(input);
  assert.equal(blocked.status, 'authorization-required');
  events.push(inspection, blocked);
  console.log(createHash('sha256').update(JSON.stringify(events)).digest('hex'));
} finally { await rm(home, { recursive: true, force: true }); }
