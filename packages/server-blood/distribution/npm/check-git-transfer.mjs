import assert from 'node:assert/strict';
import { resolve } from 'node:path';
import { pathToFileURL } from 'node:url';
const load = name => import(pathToFileURL(resolve(process.argv[2], 'build/server/lib/git', `${name}.js`)));
const { scanLfsPublication } = await load('lfs-publication-scan');
const { requestSshLfsLogin, withLfsLogin } = await load('lfs-ssh-authentication');
const { createCheckoutObjectTransfer, isCheckoutObjectsPlan } = await load('checkout-objects');
const { createAuxiliaryTransfers } = await load('auxiliary-transfer');
const trace = [];
const tip = 'a'.repeat(40);
const head = 'b'.repeat(40);
const limit = Object.assign(new Error('limit'), { code: 'LFS_DISCOVERY_LIMIT_EXCEEDED' });
const result = await scanLfsPublication(head, async (args, input, max) => {
  trace.push([args, String(input), max]);
  if (String(input) === `${head}\n`) throw limit;
  if (args[0] === 'cat-file') return Buffer.from(`${tip} commit 5\n${head} tag 12\n`);
  assert.equal(String(input), `${head}\n^${tip}\n`);
  return Buffer.alloc(0);
}, async () => `${tip}\trefs/heads/main\n${tip}\trefs/tags/also\n${head}\tunfinished`);
assert.deepEqual(result, []);
const cancel = { cancelled: true };
await assert.rejects(scanLfsPublication(head, async () => { throw limit; }, async () => { throw cancel; }), error => error === cancel);
const context = { env: { GIT_CONFIG_COUNT: '1' }, configArgs: [], secrets: [] };
const endpoint = 'https://example.invalid/repo/info/lfs';
const remote = 'ssh://git@example.invalid:1122/repo';
const login = await requestSshLfsLogin(context, remote, endpoint, async (args, env) => {
  trace.push([args, env]);
  return { code: 0, stdout: JSON.stringify({ header: { 'X-Example': 'sample', 'bad value': 'invalid', invalid: '\n' } }) };
});
assert.equal(login.headers.length, 1);
const ready = withLfsLogin(context, login);
assert.equal(ready.env.GIT_CONFIG_COUNT, '2');
assert.equal(context.env.GIT_CONFIG_COUNT, '1');
trace.push(ready);
const authority = { endpoint, transportMode: 'system', endpointFingerprint: 'id', transportRevision: 1 };
const controls = { isCancellationRequested: () => false, markStepCompleted: async step => trace.push(step) };
let confirmations = 0;
const transfer = createCheckoutObjectTransfer({
  platform: 'win32', validateGitTransportContext: async () => authority, transport: async () => context,
  commandResult: async (plan, control, args, current, deadline, options) => {
    assert.equal(current.secrets, context.secrets);
    trace.push([args, current, String(options.input)]);
  },
  safeRevoke: async value => trace.push(value === context ? 'release' : 'empty'),
});
const ids = [head];
const plan = await transfer.plan({ directory: 'cwd', remoteName: 'origin', endpoint, protocol: 'https', objectIds: ids,
  repositoryAuthority: {}, confirm: async () => { confirmations++; } }, 'op', {});
assert.equal(plan.objectIds, ids);
assert.ok(isCheckoutObjectsPlan(plan));
assert.deepEqual(await transfer.execute(plan, controls, 42), { state: 'succeeded' });
assert.equal(confirmations, 2);
authority.transportRevision++;
assert.equal((await transfer.execute(plan, controls, 42)).state, 'conflicted');
const aux = createAuxiliaryTransfers({
  runtimeIdentity: {}, cleanupTimeoutMs: 2000, auditTransportPart: () => ({ kind: 'system' }),
  auditStore: { plan: async item => trace.push(item.target), start: async () => trace.push('start'), finish: async (_, outcome) => trace.push(outcome) },
  commandResult: async () => ({ code: 0 }), currentAuxiliaryAuthority: async () => authority, sameAuxiliaryAuthority: (a, b) => a === b,
});
const input = { auxiliaryPlan: { rawEndpoint: endpoint, auxiliaryKind: 'lfs' }, authority, foundAfterPlanning: true };
const hydration = { operationId: 'op' };
await aux.auxiliaryTransfer(input, hydration, controls, [], context, Date.now() + 2000);
assert.deepEqual(trace.at(-1).steps, ['validated', 'transferred']);
await assert.rejects(aux.auxiliaryTransfer({ ...input, authority: {} }, hydration, controls, [], context, Date.now() + 2000), { code: 'REMOTE_CHANGED' });
assert.equal(trace.at(-1).state, 'failed');
console.log(JSON.stringify(trace));
