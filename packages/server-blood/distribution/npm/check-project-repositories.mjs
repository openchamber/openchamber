import assert from 'node:assert/strict';
import * as fs from 'node:fs/promises';
import { createRequire } from 'node:module';
import { tmpdir } from 'node:os';
import path from 'node:path';
import { pathToFileURL } from 'node:url';

const [consumer, reference] = process.argv.slice(2);
const require = createRequire(path.join(path.resolve(consumer), 'consumer.mjs'));
const installed = file => require.resolve(`@openchamber/web/server/lib/${file}.js`);
const oracle = file => path.resolve(reference, 'lib', `${file}.js`);

async function sample(root, dir) {
  const load = file => import(pathToFileURL(root(file)).href);
  const { normalizeRepositoryUrl, repositoryIdentityOfRemotes } = await load('projects/repository-identity');
  const { satelliteRemoteOf, parseSatelliteUrl } = await load('node-self/satellite-url');
  const remotes = [
    { name: 'other', fetchUrl: 'git@EXAMPLE.test:User/Test.git' },
    { name: 'origin', fetchUrl: 'ssh://git@Github.com:22/My/Repo.git' },
  ];
  assert.equal(satelliteRemoteOf(remotes), remotes[1]);
  const urls = [...remotes.map(row => row.fetchUrl), 'C:\\repo', 'http://example.test/x', 'ssh://[::1]:2200/name',
    'https://example.test/%23', 'git://host:9418/a/.git', 'https://host/%ZZ'];
  const normalized = urls.map(value => [normalizeRepositoryUrl(value), parseSatelliteUrl(value, false)]);
  const { adoptLoopDefinition, holdUnapprovedLoops, loopAdoptionGuard } = await load('projects/loop-task-adoption');
  const task = { loopFile: 'loop', execution: { agent: 'a', check: 'old' }, state: { lastStatus: 'queued' }, runsOn: 'node' };
  const guard = loopAdoptionGuard([task], () => true);
  const loop = { scope: 'project', filePath: 'loop', definition: { enabled: true, execution: {} }, fingerprint: 'new' };
  task.state.lastStatus = 'done';
  assert.equal(guard({}, loop), false);
  assert.equal(guard(task, loop), true);
  const held = new Map();
  const [unapproved] = holdUnapprovedLoops([loop], { loop: 'old' }, held);
  assert.equal(loop.definition.enabled, true);
  assert.equal(holdUnapprovedLoops([loop], { loop: 'new' }, held)[0], loop);
  const adopted = adoptLoopDefinition(task, loop, true);
  const { resolvePlansDirectory } = await load('projects/plans-directory');
  for (const name of ['dangling', 'external']) {
    await assert.rejects(resolvePlansDirectory(fs, path, dir, `${name}/missing`), { code: 'plans_dir_outside_project' });
  }
  const plans = await resolvePlansDirectory(fs, path, dir, 'nested/missing');
  return { normalized, remote: repositoryIdentityOfRemotes(remotes), adopted, held, unapproved, plans };
}
const dir = await fs.mkdtemp(path.join(tmpdir(), 'plans-'));
try {
  await fs.symlink(path.join(dir, 'missing'), path.join(dir, 'dangling'));
  await fs.symlink(path.dirname(dir), path.join(dir, 'external'));
  assert.deepEqual(await sample(installed, dir), await sample(oracle, dir));
} finally {
  await fs.rm(dir, { recursive: true, force: true });
}
console.log('Repository identity, loop ownership and real plan locations match');
