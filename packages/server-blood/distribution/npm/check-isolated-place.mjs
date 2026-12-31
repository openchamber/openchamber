import assert from 'node:assert/strict';
import { get } from 'node:http';
import { once } from 'node:events';
import { text } from 'node:stream/consumers';
import { mkdtemp, readdir, rm } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { join, resolve } from 'node:path';
import { pathToFileURL } from 'node:url';
import { randomUUID } from 'node:crypto';

const root = pathToFileURL(resolve(process.argv[2], 'lib/spaces') + '/');
const load = name => import(new URL(`${name}.js`, root));
const { createSpaceManager } = await load('manager');
const { createMemoryPlace } = await load('places/memory-place');
const { SpaceError } = await load('errors');
const { runCommand } = await load('run-command');
const { createHostGit } = await load('host-git');
const transfer = await load('code-transfer');
const key = 'abcd12345678';
const space = createMemoryPlace();
const registry = { get: id => id === space.id ? space : null, list: () => [space] };
let now = 0;
const manager = createSpaceManager({ registry, now: () => new Date(now) });
const options = { placeId: space.id, projectDirectory: '/project', name: ' Example ', id: key };
const failure = code => e => e instanceof SpaceError && e.code === code;
const steps = [];
const create = space.create;
space.create = async (spec, { onStep, startConfig }) => {
  onStep?.(startConfig);
  return create(spec);
};
async function exercise() {
  const spec = await manager.createSpace({ ...options, onStep: value => steps.push(value), startConfig: 'config' });
  assert.equal(await manager.placeOf(key), space);
  assert.deepEqual(steps, ['config']);
  await assert.rejects(manager.createSpace(options), failure('space_name_taken'));
  assert.equal((await manager.listAllSpaces()).spaces[0].state, 'running');
  const host = ['cat', '/etc/hostname'];
  const name = (await manager.exec(key, host)).stdout;
  assert.notEqual((await manager.exec(key, host, { target: 'gatekeeper' })).stdout, name);
  const [file, ...args] = await manager.execArgv(key);
  assert.equal((await runCommand(file, args.concat(host))).stdout, name);
  const socket = await manager.connect(key);
  const [response] = await once(get({ path: '/health', createConnection: () => socket }), 'response');
  assert.equal(JSON.parse(await text(response)).spaceId, key);
  socket.destroy();
  await manager.stopSpace({ spaceId: key });
  await assert.rejects(manager.connect(key), failure('space_not_running'));
  await manager.startSpace({ spaceId: key });
  assert.deepEqual(await manager.verify(key), []);
  assert.equal((await manager.removeSpace({ spaceId: key })).removed.length, 3);
  const reason = new SpaceError('offline', 'offline');
  space.verify = async () => { throw reason; };
  await assert.rejects(manager.createSpace(options), e => e.cause === reason && e.details.removal.removed.length === 3);
  assert.deepEqual(await space.list(), []);
  let attempts = 0;
  space.list = async () => { attempts++; throw reason; };
  const reader = createSpaceManager({ registry, now: () => new Date(now), recall: async () => [spec] });
  for (now of [0, 14999, 15000, 44999, 45000]) {
    const snapshot = await reader.listAllSpaces();
    assert.equal(snapshot.unavailable[0].failure, reason);
    assert.equal(snapshot.spaces[0].state, 'unreachable');
  }
  assert.equal(attempts, 3);
  return { spec, steps, attempts };
}
const folder = await mkdtemp(join(tmpdir(), 'isolated-place-'));
try {
  const result = await exercise();
  const environment = { HOME: folder, PATH: process.env.PATH, GIT_CONFIG_NOSYSTEM: '1' };
  const git = createHostGit({ runCommand, environment });
  const session = transfer.createTransferSession({ git, name: 'code in', temporaryDirectory: folder });
  const marker = {};
  const returned = await session.withHostGit('git_failed', async (client, dir) => {
    await session.requireGitVersion(client, dir);
    await client.output(dir, ['init', '-q']);
    assert.equal(await session.requireWorkTree(client, dir), dir);
    assert.equal(transfer.line(await client.output(dir, ['config', 'core.hooksPath'])), join(dir, 'no-hooks'));
    return marker;
  });
  assert.equal(returned, marker);
  assert.deepEqual(await readdir(folder), []);
  const error = new SpaceError('stop', 'stop', { step: 1 });
  const failed = transfer.createTransferSession({ git, name: 'code out', temporaryDirectory: folder, removeDirectory: async () => { throw new Error('IO'); } });
  await assert.rejects(failed.withHostGit('git_failed', async () => { throw error; }),
    e => e === error && e.details.temporaryDirectoryLeft.startsWith(folder) && e.details.step === 1);
  assert.equal(transfer.buildExtUrl(['a%', 'b c']), 'ext::a%% b% c');
  assert.throws(() => transfer.buildExtUrl(['a\n']), failure('invalid_ext_argument'));
  assert.throws(() => transfer.requireTimeout(999), failure('invalid_timeout'));
  assert.equal(transfer.innerSeconds(1001, 5), 7);
  if (process.argv[3]) {
    const name = `oc-space-test-${randomUUID()}`;
    const docker = async (...argv) => {
      const result = await runCommand('/bin/docker', ['-H', 'unix:///var/run/docker.sock', ...argv],
        { env: { ...environment, DOCKER_CONFIG: folder }, timeoutMs: 20000 });
      assert.equal(result.code, 0, result.stderr);
      return result.stdout.trim();
    };
    const id = await docker('create', '--pull=never', '--network=none', '--name', name, '--user', '1000:1000',
      '--memory=96m', '--cpus=0.25', '--read-only', '--cap-drop=ALL', '--security-opt=no-new-privileges',
      process.argv[3], 'node', '-e', 'setInterval(()=>{},1000)');
    try {
      await docker('start', id);
      assert.equal(await docker('exec', id, 'id', '-u'), '1000');
      await docker('stop', '-t', '1', id);
      assert.equal(await docker('inspect', '--format', '{{.State.Status}}', id), 'exited');
      await docker('start', id);
      assert.equal(await docker('inspect', '--format', '{{.State.Status}}', id), 'running');
    } finally { await docker('rm', '-f', id); }
  }
  console.log(JSON.stringify(result));
} finally {
  await space.remove(key);
  await rm(folder, { recursive: true, force: true });
}
