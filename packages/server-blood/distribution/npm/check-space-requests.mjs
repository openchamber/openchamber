import assert from 'node:assert/strict';
import { mkdtemp, rm, writeFile } from 'node:fs/promises';
import { createRequire } from 'node:module';
import { tmpdir } from 'node:os';
import { join, resolve } from 'node:path';
import { PassThrough, Readable } from 'node:stream';
import { pathToFileURL } from 'node:url';

const [consumer, reference] = process.argv.slice(2);
const require = createRequire(join(resolve(consumer), 'consumer.mjs'));
const installed = file => require.resolve(`@openchamber/web/server/lib/spaces/${file}.js`);
const oracle = file => resolve(reference, 'lib/spaces', `${file}.js`);

async function exercise(root, settingsPath) {
  const load = name => import(pathToFileURL(root(name)).href);
  const { createIdleStop } = await load('idle-stop');
  const events = [];
  let time = 0;
  let pending = {};
  const { check } = createIdleStop({
    settingsPath, now: () => time, readPendingRequests: () => pending,
    readSessionStates: () => ({ a: { status: 'retry', lastUpdateAt: 0 } }),
    stopSpace: async () => events.push('stop'), logger: { log: text => events.push(text) },
  });
  time = 3600000;
  assert.equal(await check(), false);
  pending = { a: { pages: [{ id: 'page' }] } };
  time += 3599999;
  assert.equal(await check(), false);
  time++;
  assert.equal(await check(), true);
  assert.equal(await check(), false);

  const { createSpaceFetch } = await load('space-fetch');
  const url = 'http://localhost/api/session/abc?limit=1';
  const fetchSpace = createSpaceFetch({
    maxBytes: 2,
    requestInside: async (id, opts) => {
      events.push([id, opts]);
      return Object.assign(Readable.from([Buffer.of(195), Buffer.of(169)]), { statusCode: 200 });
    },
  })('space');
  await assert.rejects(fetchSpace(`${url}`, { method: 'PUT' }), /only to read/);
  assert.equal(await (await fetchSpace(url)).text(), 'é');
  const late = Promise.withResolvers();
  const controller = new AbortController();
  const stream = new PassThrough();
  const result = createSpaceFetch({ requestInside: () => late.promise })('space')(url, { signal: controller.signal });
  controller.abort(new Error('cancelled'));
  await assert.rejects(result, error => error === controller.signal.reason);
  late.resolve(stream);
  await late.promise;
  assert.equal(stream.destroyed, true);
  const { SpaceError } = await load('errors');
  const { parseDockerJson } = await load('places/docker-wire');
  assert.throws(() => parseDockerJson('not json'), error => error instanceof SpaceError && error.code === 'docker_output_unreadable');
  const { packLocalTools } = await load('tools-pack');
  const archives = await packLocalTools({
    checkoutRoot: '/checkout', outputDirectory: '/output',
    runCommand: async (file, args, options) => {
      events.push({ file, args, options });
      return { code: 0, stdout: `packing\n${options.cwd.split('/').pop()}.tgz\n`, stderr: '' };
    },
  });
  return { events, archives };
}
const folder = await mkdtemp(join(tmpdir(), 'idle-'));
try {
  const settings = join(folder, 'setting');
  await writeFile(settings, '{"enabled":true,"hours":1}');
  assert.deepEqual(await exercise(installed, settings), await exercise(oracle, settings));
} finally {
  await rm(folder, { recursive: true, force: true });
}
console.log('Idle waits, split session responses, late stream cancellation, Docker errors and pack callbacks match');
