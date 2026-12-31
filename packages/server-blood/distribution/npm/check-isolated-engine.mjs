import assert from 'node:assert/strict';
import { randomBytes } from 'node:crypto';
import { resolve } from 'node:path';
import { pathToFileURL } from 'node:url';

const load = name => import(pathToFileURL(resolve(process.argv[2], `lib/spaces/${name}.js`)));
const { createDockerPlace } = await load('places/docker');
const { createRegistryToolsSource } = await load('tools');
const { runCommand } = await load('run-command');
const labels = await load('labels');
const id = randomBytes(6).toString('hex');
const owner = `test-${id}`;
const toolsSource = createRegistryToolsSource({ webVersion: '2.12.1', openCodeVersion: '2.7.0' });
const place = createDockerPlace({ runCommand, dockerPath: 'docker', owner, toolsSource });
const info = await place.check();
assert.equal(info.available, true, JSON.stringify(info));
const name = labels.spaceResourceName(id, 'space');
const tags = labels.buildSpaceLabels({ id, name: 'Local', owner, project: labels.hashProjectDirectory('/test'),
  role: 'space', created: new Date().toISOString() });
async function docker(...args) {
  const result = await runCommand('docker', args, { timeoutMs: 30000 });
  assert.equal(result.code, 0, result.stderr);
  return result.stdout.trim();
}
const container = await docker('create', '--pull=never', '--network=none', '--name', name, '--init',
  '--memory=128m', '--cpus=0.5', '--read-only', '--cap-drop=ALL', '--user=1000:1000',
  ...labels.labelArgs(tags), process.argv[3], 'sleep', '90');
try {
  await docker('start', container);
  assert.equal((await place.list())[0].state, 'running');
  const result = await place.exec(id, ['node', '-e', 'process.stdin.pipe(process.stdout)'], { stdin: 'offline' });
  assert.equal(result.stdout, 'offline');
  await place.stop(id);
  assert.equal((await place.list())[0].state, 'exited');
  await docker('start', container);
  assert.equal((await place.list())[0].state, 'running');
  assert.deepEqual((await place.remove(id)).failed, []);
  assert.deepEqual(await place.list(), []);
  console.log(info, result.stdout);
} finally {
  await runCommand('docker', ['rm', '-f', container], { timeoutMs: 30000 });
  await place.close();
}
