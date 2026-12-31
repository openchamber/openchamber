import assert from 'node:assert/strict';
import { createRequire } from 'node:module';
import { join, resolve } from 'node:path';
import { pathToFileURL } from 'node:url';

const [consumer, reference] = process.argv.slice(2);
const require = createRequire(join(resolve(consumer), 'consumer.mjs'));
const file = 'lib/spaces/places/docker-engine.js';
const installed = require.resolve(`@openchamber/web/server/${file}`);
async function exercise(source) {
  const { createDockerEngine, isInterrupted } = await import(pathToFileURL(source).href);
  const calls = [];
  const replies = [
    { code: 0, stdout: 'one\ntwo\n', stderr: '' },
    { code: 1, stdout: '[{"Name":"one"}]', stderr: 'No such container: two' },
    { code: 1, stderr: 'removal of container one is already in progress' },
    { code: 1, stderr: 'resource is in use' },
    new Error('offline'),
    { code: 1, stderr: 'network gone not found' },
  ];
  const engine = createDockerEngine({
    dockerPath: '/bin/docker', dockerHost: 'ssh://example.invalid',
    connections: {
      async lease(space) {
        calls.push(['lease', space]);
        return { path: '/test', release: result => calls.push(['release', result.killed]) };
      },
    },
    async runCommand(file, args, { timeoutMs, env }) {
      calls.push([file, args, timeoutMs, env.PATH]);
      const step = replies.shift();
      if (step instanceof Error) throw step;
      return step;
    },
  });
  const available = await engine.findByLabel('container', ['--filter', 'label=managed']);
  assert.deepEqual(available, [{ Name: 'one' }]);
  assert.equal(await engine.removeStoppedContainer('one'), null);
  const failed = await engine.removeOne('volume', 'data');
  await assert.rejects(engine.run(['ps'], 100, { env: {} }, 'space'), /offline/);
  assert.deepEqual(calls.at(-1), ['release', true]);
  assert.equal(await engine.inspect('network', 'gone'), null);
  return { calls, failed, interrupted: isInterrupted({ code: 'command_timeout' }) };
}
assert.deepEqual(await exercise(installed), await exercise(resolve(reference, file)));
console.log('Docker leases, interrupted commands, partial inspection and removal results match');
