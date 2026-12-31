import assert from 'node:assert/strict';
import { resolve } from 'node:path';
import { pathToFileURL } from 'node:url';

const { workerLink, workerPermissions, workerGuidance } = await import(pathToFileURL(resolve(process.argv[2], 'lib/pools/worker-policy.js')));
const link = { kind: 'workflow-agent', poolId: 'pool_id' };
assert.equal(workerLink({ openchamber: link }), link);
const fresh = workerPermissions([]);
const previous = fresh.filter(rule => rule.action !== 'opencode_api');
const execute = { action: 'execute', resource: '*', effect: 'deny' };
const inherited = { action: 'read', resource: '/data', effect: 'allow' };
const earlier = [execute, ...previous];
assert.deepEqual(fresh.slice(-4), [
  { action: 'openchamber_secret', resource: '*', effect: 'deny' },
  { action: 'opencode_api', resource: '*', effect: 'deny' },
  { action: 'openchamber', resource: '*', effect: 'allow' },
  { action: 'openchamber_report', resource: '*', effect: 'allow' },
]);
for (const active of [previous, earlier, [...earlier, ...previous], [...previous, ...earlier], fresh]) {
  const before = [inherited, ...active];
  const migrated = workerPermissions(before);
  assert.deepEqual(migrated, [inherited, ...fresh]);
  assert.equal(migrated[0], inherited);
  assert.equal(workerPermissions(migrated), migrated);
  assert.deepEqual(before, [inherited, ...active]);
}
const partial = [execute, ...previous.slice(0, -1), inherited];
assert.deepEqual(workerPermissions(partial), [...partial, ...fresh]);
const unrelated = [execute, ...fresh];
assert.equal(workerPermissions(unrelated), unrelated);
assert.deepEqual(workerPermissions([...previous, ...previous]), [...previous, ...fresh]);
console.log(JSON.stringify({ fresh, workerGuidance }));
