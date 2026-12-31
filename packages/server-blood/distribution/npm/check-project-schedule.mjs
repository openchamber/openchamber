import assert from 'node:assert/strict';
import { createRequire } from 'node:module';
import { resolve } from 'node:path';
import { pathToFileURL } from 'node:url';

const [consumer, reference] = process.argv.slice(2);
const require = createRequire(resolve(consumer, 'consumer.mjs'));
async function exercise(root) {
  const load = name => import(pathToFileURL(root(`lib/projects/scheduled-task-${name}.js`)).href);
  const { normalizeState, keepServerOwnedState } = await load('state');
  const { normalizeExecution } = await load('execution');
  const input = {
    createdAt: -1, updatedAt: 12.5, lastStatus: 'running', runningOwner: { pid: 7, instance: ' agent ' },
    lastScheduledFor: 4, sendRetry: { due: 4, attempts: 2.7 }, nextRunAt: 12,
    lastRunBranch: 'a'.repeat(199) + '🚲', lastError: ' test ', lastDurationMs: Infinity,
  };
  const saved = normalizeState(undefined, input);
  const edited = normalizeState({ ...input, lastStatus: 'idle', updatedAt: 23 });
  const preserved = keepServerOwnedState(edited, saved);
  assert.equal(preserved.runningOwner, saved.runningOwner);
  assert.equal(preserved.sendRetry, saved.sendRetry);
  assert.equal(preserved.updatedAt, 23);
  const consumed = keepServerOwnedState(edited, saved, true);
  assert(!('sendRetry' in consumed || 'nextRunAt' in consumed));
  const request = { prompt: ' hello ', goalEnabled: true, goalTokenBudget: 34.9, check: '  ', checkOnChange: true };
  assert.throws(() => normalizeExecution({ ...request, modelID: 'model' }, 'session'), /required together/);
  assert.throws(() => normalizeExecution(request, null), /providerID is required/);
  return { saved, edited, consumed, execution: normalizeExecution(request, 'session') };
}
assert.deepEqual(await exercise(file => require.resolve(`@openchamber/web/server/${file}`)),
  await exercise(file => resolve(reference, file)));
console.log('Scheduled task ownership, retry retention, consumed runs and execution options match');
