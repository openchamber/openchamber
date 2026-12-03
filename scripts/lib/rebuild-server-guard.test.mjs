import assert from 'node:assert/strict';
import test from 'node:test';

import { rebuildServerVerdict, rebuildServerWarning, waitForIdleServer } from './rebuild-server-guard.mjs';

test('a rebuild asks only when it replaces a server that has running or unknown sessions', () => {
  const newBuildId = '2.9.0+new';
  assert.deepEqual(rebuildServerVerdict({ running: null, newBuildId }), { kind: 'install' });
  assert.deepEqual(rebuildServerVerdict({ running: { buildId: newBuildId, workingSessions: 4 }, newBuildId }), { kind: 'install' });
  assert.deepEqual(rebuildServerVerdict({ running: { buildId: '2.9.0+old', workingSessions: 0 }, newBuildId }), { kind: 'install' });
  assert.deepEqual(rebuildServerVerdict({ running: { buildId: '2.9.0+old', workingSessions: 2 }, newBuildId }), { kind: 'ask', workingSessions: 2 });
  assert.deepEqual(rebuildServerVerdict({ running: { buildId: '2.9.0+old', workingSessions: null }, newBuildId }), { kind: 'ask', workingSessions: null });
  assert.match(rebuildServerWarning(1), /1 running session will/);
  assert.match(rebuildServerWarning(3), /3 running sessions will/);
  assert.match(rebuildServerWarning(null), /could not tell/);
});

test('waiting ends once the sessions finish or the server is gone', async () => {
  const answers = [{ buildId: 'old', workingSessions: 2 }, { buildId: 'old', workingSessions: 1 }, { buildId: 'old', workingSessions: 0 }];
  const seen = [];
  await waitForIdleServer({ probe: async () => answers.shift(), newBuildId: 'new', wait: async () => {}, onStill: (count) => seen.push(count) });
  assert.deepEqual(seen, [2, 1]);
  const gone = [{ buildId: 'old', workingSessions: null }, null];
  await waitForIdleServer({ probe: async () => gone.shift(), newBuildId: 'new', wait: async () => {}, onStill: () => {} });
  assert.equal(gone.length, 0);
});
