import assert from 'node:assert/strict';
import test from 'node:test';

import { rebuildServerVerdict, rebuildServerWarning, waitForIdleServer } from './rebuild-server-guard.mjs';

const server = (buildId, workingSessions, survivesRelaunch = true) => ({ buildId, workingSessions, survivesRelaunch });

test('a rebuild asks only when the server it would stop has running or unknown sessions', () => {
  const newBuildId = '2.9.0+new';
  assert.deepEqual(rebuildServerVerdict({ running: null, newBuildId }), { kind: 'install' });
  assert.deepEqual(rebuildServerVerdict({ running: server(newBuildId, 4), newBuildId }), { kind: 'install' });
  assert.deepEqual(rebuildServerVerdict({ running: server('2.9.0+old', 0), newBuildId }), { kind: 'install' });
  assert.deepEqual(rebuildServerVerdict({ running: server('2.9.0+old', 2), newBuildId }), { kind: 'ask', workingSessions: 2, reason: 'update' });
  assert.deepEqual(rebuildServerVerdict({ running: server(newBuildId, 2, false), newBuildId }), { kind: 'ask', workingSessions: 2, reason: 'quit' });
  assert.deepEqual(rebuildServerVerdict({ running: server(null, null, null), newBuildId }), { kind: 'ask', workingSessions: null, reason: 'update' });
  assert.deepEqual(rebuildServerVerdict({ running: server(newBuildId, null, null), newBuildId }), { kind: 'ask', workingSessions: null, reason: 'quit' });
  assert.match(rebuildServerWarning({ workingSessions: 1, reason: 'update' }), /code changed.*1 running session will/);
  assert.match(rebuildServerWarning({ workingSessions: 3, reason: 'quit' }), /will not keep the running server.*3 running sessions will/);
  assert.match(rebuildServerWarning({ workingSessions: null, reason: 'update' }), /could not tell/);
});

test('waiting ends once the sessions finish or the server is gone', async () => {
  const answers = [server('old', 2), server('old', 1), server('old', 0)];
  const seen = [];
  await waitForIdleServer({ probe: async () => answers.shift(), newBuildId: 'new', wait: async () => {}, onStill: (count) => seen.push(count) });
  assert.deepEqual(seen, [2, 1]);
  const gone = [server('old', null, null), null];
  await waitForIdleServer({ probe: async () => gone.shift(), newBuildId: 'new', wait: async () => {}, onStill: () => {} });
  assert.equal(gone.length, 0);
});
