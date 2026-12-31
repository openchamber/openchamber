import assert from 'node:assert/strict';
import { resolve } from 'node:path';
import { pathToFileURL } from 'node:url';

async function exercise(root) {
  const { createOwnWork } = await import(pathToFileURL(resolve(root, 'lib/dispatch-results/own-work.js')));
  const link = (sessionID, childSessionID) => ({
    sessionID, childSessionID, id: sessionID, title: childSessionID, status: 'running', kind: 'subagent',
  });
  const listed = [
    link('p', 'a'), link('a', 'b'), link('b', 'a'),
    { sessionID: 'p', kind: 'shell', command: 'echo   test', status: 'running', id: 'shell' },
    { sessionID: 'b', kind: 'shell', status: 'running', id: 'lost' },
  ];
  let gone = true;
  const deps = {
    jobs: {
      fetchBackgroundJobs: async () => listed,
      fetchSubagentLink: async id => id === 'unknown' ? null : { parentID: 'p', title: id, directory: '/test' },
    },
    readShell: async () => gone ? 'gone' : { status: 'running' },
    dispatched: () => ['other'],
    sources: () => ({
      extensionWaits: { async load() {}, snapshot: () => ({ waits: [
        { sessionID: 'p', waitId: 'w', source: 'check', title: 'ready' }, { sessionID: 'b', waitId: 'skip' },
      ] }) },
      prWatch: { listWaits: async () => [{ waitId: 'pr', title: 'merge' }] },
      workflows: { list: async () => [
        { id: '1', name: 'one', state: 'running' }, { id: '2', name: 'two', state: 'waiting' },
        { id: '3', name: 'three', state: 'declined' },
      ] },
      waitsOnAnswer: () => false,
    }),
  };
  const { read } = createOwnWork(deps);
  const idle = await read('p', new Set());
  assert.equal(idle.jobs, listed);
  assert.equal(idle.running.filter(line => line === 'subagent').length, 1);
  assert.equal(idle.waitsOnAnswer, true);
  const live = await read('p', new Set(['a', 'unlisted']));
  assert.equal(live.running.filter(line => line === 'subagent').length, 3);
  assert.equal(await read('p', new Set(['unknown'])), null);
  gone = false;
  const nested = await read('p', new Set());
  assert.equal(nested.running.filter(line => line === 'subagent').length, 3);
  assert.equal(await createOwnWork({ ...deps, sources() { throw new Error('offline'); } }).read('p', new Set()), null);
  return { idle, live, nested };
}
assert.deepEqual(await exercise(process.argv[3]), await exercise(process.argv[2]));
console.log('Nested work, stale cycles, lost shells, workflow waits, source failures and job identity match');
