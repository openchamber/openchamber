import assert from 'node:assert/strict';
import { randomUUID } from 'node:crypto';
import { mkdtemp, rm } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { resolve } from 'node:path';
import { mock } from 'node:test';
import { pathToFileURL } from 'node:url';

const load = name => import(pathToFileURL(resolve(process.argv[2], 'build/server/lib/opencode', `${name}.js`)));
const { resolveOpenCodeUpgradeCapability: upgrade } = await load('upgrade-capability');
const { buildAppliedResponse, buildExternalManualRestartResponse } = await load('config-mutation-response');
const { errorFields, optionalErrorFields, isConfigObject, routeInputFields } = await load('route-inputs');
const { createStartRetrySchedule } = await load('start-retry');
const { providerCreationReceipt, creationDigest } = await load('provider-creation-receipt');
const input = { isSharedService: true, isExternal: true, hasManagedProcess: false, isBundledBinary: () => assert.fail() };
assert.deepEqual(upgrade(input), { supported: true, manager: 'opencode', reason: null });
assert.equal(upgrade({ ...input, pinnedByPolicy: true }).reason, 'external');
assert.equal(upgrade({ ...input, pinnedByPolicy: true, isExternal: false }).reason, 'policy');
assert.equal(upgrade({ ...input, isSharedService: false, isExternal: false }).reason, 'unavailable');
assert.equal(upgrade({ activeBinary: 'bin', hasManagedProcess: true, isBundledBinary: name => name === 'bin' }).reason, 'bundled');
assert.equal(buildAppliedResponse('a', { success: false }).success, false);
assert.deepEqual(buildExternalManualRestartResponse('x'), { message: 'x', success: true, requiresManualRestart: true, requiresReload: false });
assert.equal(routeInputFields(input), input);
assert.equal(optionalErrorFields(false), false);
assert.throws(() => errorFields(null, 'stack'), { name: 'TypeError', message: "Cannot read properties of null (reading 'stack')" });
assert(!isConfigObject([]));

const dir = await mkdtemp(resolve(tmpdir(), 'provider-attempt-'));
const previous = process.env.OPENCHAMBER_DATA_DIR;
try {
  process.env.OPENCHAMBER_DATA_DIR = dir;
  const receipt = providerCreationReceipt('local');
  const first = randomUUID();
  const second = randomUUID();
  receipt.save(first, 'a', {});
  receipt.save(first, 'b', {}, true);
  assert.equal(receipt.retired(first), false);
  assert.deepEqual(receipt.read(), { attempt: first, request: 'b', entry: creationDigest('{}'), completed: true });
  receipt.save(second, 'c', {});
  assert(receipt.retired(first));
  receipt.clear();
  assert(receipt.retired(second));
  assert.equal(receipt.read(), null);
} finally {
  if (previous === undefined) delete process.env.OPENCHAMBER_DATA_DIR;
  else process.env.OPENCHAMBER_DATA_DIR = previous;
  await rm(dir, { recursive: true, force: true });
}

mock.timers.enable({ apis: ['setTimeout'] });
try {
  let restarts = 0;
  const causes = [];
  const retry = createStartRetrySchedule({
    canRestart: cause => { causes.push(cause); return true; },
    restart: () => restarts++,
  });
  retry.bootstrapFailed(() => retry.bootstrapRetryStarted());
  retry.restartFailed(input);
  assert.deepEqual(causes, []);
  mock.timers.tick(5000);
  retry.restartFailed(input);
  retry.restartFailed(input);
  mock.timers.tick(14999);
  assert.equal(restarts, 0);
  mock.timers.tick(1);
  assert.equal(restarts, 1);
  assert.deepEqual(causes, [input, input, undefined]);
  retry.restartFailed(input);
  retry.reset();
  mock.timers.tick(60000);
  assert.equal(restarts, 1);
} finally {
  mock.timers.reset();
}
console.log('OpenCode upgrade policy, provider receipts, configuration and startup retries passed.');
