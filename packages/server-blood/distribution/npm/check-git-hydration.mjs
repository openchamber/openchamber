import assert from 'node:assert/strict';
import { resolve } from 'node:path';
import { pathToFileURL } from 'node:url';
const api = await import(pathToFileURL(resolve(process.argv[2], 'build/server/lib/git/hydration-results.js')));
const trace = [];
for (const code of ['RUNTIME_UNSUPPORTED', 'TIMEOUT', 'CANCELLED', 'GIT_AUXILIARY_AUTHORIZATION_REQUIRED',
  'SOURCE_CONTROL_BINDING_STALE', 'LFS_DISCOVERY_LIMIT_EXCEEDED', 'INVALID_SUBMODULE_MANIFEST', 'UNKNOWN']) {
  const result = api.hydrationFailure({ code, submodulePath: '../outside' });
  assert.ok(Object.isFrozen(result));
  trace.push(result);
}
const input = { gitmodulesConfig: 'submodule.a.path\nlib\0submodule.a.url\nfile:///local\0', gitlinks: `160000 ${'a'.repeat(40)}\tlib\0` };
const { preparedHydrationFailure, inspection } = await api.inspectForHydrationPlan(
  value => api.parseHydrationSubmodules(value, 'outer'), input, 'head',
);
assert.equal(preparedHydrationFailure.submodules[0].path, 'outer/lib');
trace.push(preparedHydrationFailure, inspection);
for (const cancelled of [true, false]) {
  const work = { cancelled };
  const cleanup = new Error('clean');
  await assert.rejects(api.withHydrationCleanup(async () => { throw work; }, async () => { throw cleanup; }),
    error => error === (cancelled ? work : cleanup));
}
const entry = { kind: 'submodule', path: 'a' };
const plan = { requirements: [entry], transfers: [] };
assert.equal(api.checkoutAuxiliaryOf(plan, entry.kind, entry.path), entry);
plan.transfers.push({ ...entry, rawEndpoint: 'https://example.invalid/repo', derivedFromRemote: 'origin' });
trace.push(api.checkoutAuxiliaryOf(plan, entry.kind, entry.path));
assert.equal(api.withDerivedFromRemote(entry, 'origin'), entry);
assert.equal(entry.derivedFromRemote, 'origin');
console.log(JSON.stringify(trace));
