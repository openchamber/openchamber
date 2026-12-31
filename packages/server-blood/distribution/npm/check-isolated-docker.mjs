import assert from 'node:assert/strict';
import { resolve } from 'node:path';
import { pathToFileURL } from 'node:url';
import { PassThrough } from 'node:stream';

const load = (name, root = process.argv[2]) => import(pathToFileURL(resolve(root, `lib/spaces/${name}.js`)));
const { createFakeDocker } = await load('places/fake-docker', process.argv[3]);
const { createDockerPlace } = await load('places/docker');
const { parseDockerSize } = await load('places/docker-disk');
const { createDockerSetup } = await load('places/docker-setup');
const { createRegistryToolsSource } = await load('tools');
const { hashProjectDirectory } = await load('labels');
const { SpaceError } = await load('errors');
const toolsSource = createRegistryToolsSource({ webVersion: '2.12.1', openCodeVersion: '2.7.0' });
const id = '123456789abc';
const spec = { id, project: hashProjectDirectory('/test'), name: 'Example', created: new Date(0).toISOString(), memoryBytes: 536870912 };
const stream = new PassThrough();
function fixture(options) {
  const fake = createFakeDocker(options);
  return { fake, place: createDockerPlace({ ...fake, toolsSource, dockerPath: 'docker', owner: 'local', openCommandStream: () => stream }) };
}
const { fake, place } = fixture({ imagePresent: false });
console.log(['1B', '2.55 kB', '1KB', '0.5 MB', '1.25GB', '1 TB', '1PB', '1 GiB', null].map(parseDockerSize));
console.log(await place.readDisk());
const steps = [];
await place.create(spec, { onStep: step => steps.push(step) });
assert.deepEqual(await place.verify(id), []);
assert.equal(await place.connect(id), stream);
console.log(steps, await place.list(), await place.execArgv(id), await place.readDisk());
await assert.rejects(place.create(spec), e => e instanceof SpaceError && e.code === 'space_name_taken');
await place.stop(id);
await assert.rejects(place.connect(id), e => e instanceof SpaceError && e.code === 'space_not_running');
console.log(await place.list());
await Promise.all([place.start(id), place.start(id)]);
assert.equal((await place.list())[0].state, 'running');
console.log(await place.remove(id), await place.cleanUpDisk(), fake.names());
assert.deepEqual(await place.list(), []);
const broken = fixture({ failAt: args => args[0] === 'network' && args[1] === 'connect' });
await assert.rejects(broken.place.create(spec), error => {
  assert(error instanceof SpaceError);
  console.log(error.code, error.message, error.details);
  return true;
});
assert.deepEqual(await broken.place.list(), []);
stream.destroy();

const calls = [];
const check = async () => ({ available: false, code: 'docker_daemon_unreachable' });
const setup = createDockerSetup({
  check, platform: 'darwin', findProgram: name => `/test/${name}`,
  runCommand: async (file, args, { timeoutMs, env }) => {
    calls.push([file, args, timeoutMs, env.NONINTERACTIVE]);
    const stdout = args[0] === 'info' ? '[4294967296,"colima-work","Linux"]' :
      'warning\n{"name":"work"}\n{"name":"default"}';
    return { stdout, stderr: '', code: 0 };
  },
});
console.log(await setup.describe({ available: true }), await setup.describe(await check()));
const job = await setup.start('start_colima');
assert.equal(setup.readJob(), job);
await new Promise(resolve => setImmediate(resolve));
assert.equal(setup.readJob(), null);
assert.deepEqual(calls.at(-1)[1], ['start', 'default']);
console.log(calls);
