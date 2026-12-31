import assert from 'node:assert/strict';
import { resolve } from 'node:path';
import { pathToFileURL } from 'node:url';
const file = resolve(process.argv[2], 'build/server/lib/opencode/session-activity.js');
const { isRunningJob, createSessionActivityProbe } = await import(pathToFileURL(file));
const image = { kind: 'image', startedAt: 0, status: 'running' };
assert.equal(isRunningJob(image, 1860000), true);
assert.equal(isRunningJob(image, 1860001), false);
const jobs = ['shell', 'image', 'subagent', 'subagent'].map((kind, i) => ({
  id: `job${i}`, kind, status: 'running', sessionID: 'root', childSessionID: `child${i}`, time: { started: 0 },
}));
const calls = [];
let mode = 'ok';
const options = {
  buildOpenCodeUrl: route => route, getOpenCodeAuthHeaders: () => ({}),
  knownWalkLink: id => id === 'nested' ? { id: 'child2', viaWorkflowLink: false } : undefined,
  async fetchImpl(url, { signal, headers }) {
    calls.push(url);
    signal.throwIfAborted();
    if (mode === 'failed') throw new Error('offline');
    if (mode === 'missing') return Response.json({}, { status: 404 });
    if (mode === 'error') return Response.json({ _tag: 'failure' }, { status: 404 });
    if (url.startsWith('/api/experimental/job?')) return Response.json({ data: jobs });
    if (url === '/api/shell') {
      assert.equal(headers['x-opencode-directory'], '%2Fa%20b');
      return Response.json([{ status: 'running', command: 'test', metadata: { sessionID: 's' }, time: { started: 1 } }]);
    }
    if (url === '/api/session/active') return Response.json({ child2: { type: 'busy' } });
    const id = url.split('/').at(-1);
    return Response.json({ data: { id, parentID: id === 'loop' ? id : 'root', location: { directory: '/test' } } });
  },
};
const probe = createSessionActivityProbe(options);
assert.deepEqual((await probe.fetchRunningBackgroundJobs('root')).map(job => job.id), ['job0', 'job2']);
assert.equal(calls[0], '/api/experimental/job?sessionID=root&descendants=true&status=running');
assert.equal((await probe.fetchBackgroundJobs('root')).length, 4);
assert.equal((await probe.fetchAllRunningBackgroundJobs({ includeSubagents: false })).length, 1);
assert.equal(await probe.hasWorkingChildren('root', { nested: {} }), false);
assert.equal(await probe.hasWorkingDescendants('root', { nested: {} }), true);
assert.equal(await probe.hasWorkingChildren('root', { loop: {} }), null);
assert.equal(await probe.hasWorkingDescendants('root', { loop: {}, child2: {} }), true);
assert.deepEqual(await probe.fetchSubagentLink('child2'), { parentID: 'root', title: '', directory: '/test' });
assert.deepEqual(await probe.fetchRunningShells('/a b'), [{ sessionID: 's', command: 'test', startedAt: 1 }]);
const aborted = createSessionActivityProbe({ ...options, signal: AbortSignal.abort() });
assert.equal(await aborted.hasWorkingChildren('root', { child2: {} }), null);
mode = 'missing';
assert.equal(await probe.fetchBackgroundJobs('root'), undefined);
assert.equal(await probe.fetchSubagentLink('unknown'), undefined);
mode = 'error';
assert.equal(await probe.fetchBackgroundJobs('root'), null);
mode = 'failed';
assert.equal(await probe.fetchRunningBackgroundJobs('root'), null);
assert.equal(await probe.fetchActiveSessionStatuses(), null);
console.log('Job expiry, status filtering, parent loops, abort and missing versus failed reads passed.');
