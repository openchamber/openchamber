import assert from 'node:assert/strict';
import { resolve } from 'node:path';
import { pathToFileURL } from 'node:url';

const root = resolve(process.argv[2], 'build/server/lib/session-assist');
const { readBackgroundResult, readActivity, renderActivity } = await import(pathToFileURL(resolve(root, 'activity.js')));
assert.deepEqual(readBackgroundResult({ source: 'shell', shellID: 'j', state: 'completed', exit: 2 }),
  { jobID: 'j', outcome: 'failed, exit 2' });
assert.deepEqual(readBackgroundResult({ source: 'subagent', childID: 'j', state: 'cancelled', exit: 0 }),
  { jobID: 'j', outcome: 'stopped' });
const tool = (name, input, metadata, status = 'completed') => ({ type: 'tool', name, state: { status, input, metadata } });
const activities = readActivity([
  tool('shell', { command: 'cd /work && bun run build && node tools/a.js "not shown"' }, { exit: 0 }),
  tool('shell', { command: 'first; second > out.txt' }, { exit: 0 }),
  tool('write', { path: '/work/test.ts' }, {}),
  tool('execute', {}, { toolCalls: [{ tool: 'read', status: 'completed' }, { tool: 'fetch', status: 'error' }] }),
]);
assert.equal(activities[0].coverage, 'every');
assert.equal(activities[1].coverage, 'last');
assert.equal(renderActivity(activities), [
  'Files changed: test.ts',
  'Ran, newest first: first, second > out.txt (last step ok); bun run build, node a.js (ok)',
  'Tools: fetch x1 (1 failed); read x1',
].join('\n'));
assert.equal(renderActivity(activities, 1), 'Files changed: +1 more\nRan, newest first: +2 more\nTools: +2 more');
assert.equal(renderActivity([]), 'none');
console.log('Background outcomes, command coverage, hidden arguments, failure ordering and summary budgets passed.');
