import assert from 'node:assert/strict';
import { once } from 'node:events';
import { createRequire } from 'node:module';
import { resolve } from 'node:path';
import { pathToFileURL } from 'node:url';

const [consumer, reference] = process.argv.slice(2);
const require = createRequire(resolve(consumer, 'consumer.mjs'));
const express = createRequire(resolve(reference, 'lib/guests/service.js'))('express');
async function exercise(file) {
  const load = name => import(pathToFileURL(file(`lib/${name}.js`)).href);
  const { createLimiter } = await load('workflows/limiter');
  const { registerGuestWorkflowReads } = await load('guests/workflow-reads');
  const { acquire } = createLimiter(1);
  const signal = AbortSignal.timeout(6000);
  const first = await acquire(signal);
  const cancel = new AbortController();
  const skipped = acquire(cancel.signal);
  const calls = [];
  const waiter = acquire(signal).then(release => { calls.push('local'); release(); });
  const remote = await acquire(signal, 'remote');
  calls.push('remote');
  remote();
  cancel.abort();
  await assert.rejects(skipped, { name: 'WorkflowAgentStopped', message: 'The agent was stopped' });
  first();
  await waiter;
  assert.deepEqual(calls, ['remote', 'local']);
  const app = express();
  const guest = { storageId: 'install', capabilities: ['workflows'], capabilityGrants: ['workflows'] };
  const run = { id: 'one', name: 'A'.repeat(65), directory: '/project', description: 'description', state: 'running',
    parentSessionId: 'session', attempt: 1, createdAt: 123, phases: ['A'], agents: [{ state: 'idle', phase: 'a'.repeat(121) }] };
  let revoke = false;
  registerGuestWorkflowReads(app, {
    loadGuest: async () => guest, isEnabled: async () => true,
    resolveSessionDirectory: async () => '/project',
    resolveProjectId: async path => path,
    list: async () => {
      if (revoke) guest.enabled = false;
      return [run, { ...run, directory: '/nodes/aabbcc112233/work' }, { ...run, parentSessionId: 'other' }];
    },
  });
  const server = app.listen(0, '127.0.0.1');
  await once(server, 'listening');
  try {
    async function read(params) {
      const response = await fetch(`http://127.0.0.1:${server.address().port}/api/guests/test/workflow-reads`, {
        method: 'POST', headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ storageId: 'install', sessionId: 'session', operation: 'list', ...params }),
      });
      return response.json();
    }
    const snapshot = await read({});
    assert.equal(snapshot.runsTotal, 1);
    assert.equal(snapshot.complete, false);
    assert.equal(snapshot.runs[0].agents[0].phase.length, 120);
    const open = { operation: 'open', runId: run.id, visibleDirectory: '/project', frameDirectory: '/project' };
    assert.deepEqual(await read(open), { allowed: true });
    assert.equal((await read({ ...open, frameDirectory: '/other' })).error, 'HOST_REJECTED');
    revoke = true;
    assert.equal((await read({})).error, 'NOT_GRANTED');
    return { calls, snapshot };
  } finally { server.close(); }
}
assert.deepEqual(await exercise(path => require.resolve(`@openchamber/web/server/${path}`)), await exercise(path => resolve(reference, path)));
console.log('Workflow per-node concurrency, abort, phase bounds, project identity and mid-read revocation match');
