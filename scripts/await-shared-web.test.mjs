import assert from 'node:assert/strict';
import test from 'node:test';

import { awaitSharedWeb, pickSharedWeb } from '../.github/actions/await-shared-web/await.mjs';

const jobName = 'shared-web / build';
const digest = 'a'.repeat(64);
const artifact = (attempt, id, sha = digest) => ({ id, name: `shared-web-attempt-${attempt}-${sha}`, expired: false });

/** A run whose producer job answers `answers` in turn; the clock moves only when the wait sleeps. */
const run = (answers, artifactsAt = () => [artifact(1, 7)]) => {
  let time = 0;
  let polls = 0;
  const result = awaitSharedWeb({
    listJobs: async () => {
      const answer = answers[Math.min(polls, answers.length - 1)];
      polls += 1;
      if (answer instanceof Error) throw answer;
      return [{ name: 'Build Linux (x64)', status: 'completed', conclusion: 'failure' }, ...(answer ? [{ name: jobName, ...answer }] : [])];
    },
    listArtifacts: async () => artifactsAt(polls),
    jobName,
    timeoutMs: 60_000,
    pollMs: 5_000,
    now: () => time,
    sleep: async (ms) => { time += ms; },
    log: () => {},
  });
  return { result, polls: () => polls };
};

test('waits through a queued and running build, then returns its artifact', async () => {
  const { result, polls } = run([null, { status: 'queued' }, { status: 'in_progress' }, { status: 'completed', conclusion: 'success' }]);
  assert.deepEqual(await result, { id: 7, attempt: 1, digest });
  assert.equal(polls(), 4);
});

test('a build that did not succeed stops the wait at once', async () => {
  for (const conclusion of ['failure', 'cancelled', 'skipped', 'timed_out']) {
    const { result, polls } = run([{ status: 'completed', conclusion }]);
    await assert.rejects(result, new RegExp(`ended with ${conclusion}`));
    assert.equal(polls(), 1);
  }
});

test('one failed request does not end the wait', async () => {
  const { result } = run([new Error('GitHub answered 502'), { status: 'completed', conclusion: 'success' }]);
  assert.equal((await result).id, 7);
});

test('an artifact listed a moment after the build is found', async () => {
  const { result } = run([{ status: 'completed', conclusion: 'success' }], (polls) => (polls < 3 ? [] : [artifact(1, 7)]));
  assert.equal((await result).id, 7);
});

test('gives up at the deadline and says what it was waiting for', async () => {
  await assert.rejects(run([{ status: 'in_progress' }]).result, /did not arrive in time: shared-web \/ build is in_progress/);
  await assert.rejects(run([new Error('GitHub answered 403')]).result, /did not arrive in time: GitHub answered 403/);
});

test('takes the newest attempt and nothing that only looks like the artifact', () => {
  const newer = 'b'.repeat(64);
  assert.deepEqual(pickSharedWeb([artifact(2, 20, newer), artifact(10, 100), artifact(1, 10)]), { id: 100, attempt: 10, digest });
  assert.equal(pickSharedWeb([
    { ...artifact(1, 1), expired: true },
    { id: 2, name: 'shared-web-attempt-1', expired: false },
    { id: 3, name: `canary-shared-web-attempt-1-${digest}`, expired: false },
  ]), null);
});
