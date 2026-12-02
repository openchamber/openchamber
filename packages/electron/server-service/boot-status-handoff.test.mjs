import assert from 'node:assert/strict';
import test from 'node:test';

import { bootStatusHasRunningSessions, waitForBootStatusHandoff } from './boot-status-handoff.mjs';

test('only a snapshot with a running session holds the window\'s first requests', () => {
  assert.equal(bootStatusHasRunningSessions(null), false);
  assert.equal(bootStatusHasRunningSessions({ sessions: { a: { status: 'idle' } } }), false);
  assert.equal(bootStatusHasRunningSessions({ sessions: { a: { status: 'idle' }, b: { status: 'retry' } } }), true);
});

test('the window\'s first requests wait for the handoff, but never longer than half a second', async () => {
  const taken = Promise.withResolvers();
  let released = false;
  const waiting = waitForBootStatusHandoff(taken.promise).then(() => { released = true; });
  await new Promise((resolve) => setImmediate(resolve));
  assert.equal(released, false);
  taken.resolve();
  await waiting;
  assert.equal(released, true);

  const started = performance.now();
  await waitForBootStatusHandoff(new Promise(() => {}));
  const waited = performance.now() - started;
  assert.ok(waited >= 450 && waited < 2_000, `waited ${waited} ms`);
});
