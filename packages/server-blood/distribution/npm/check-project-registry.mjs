import assert from 'node:assert/strict';
import { execFileSync } from 'node:child_process';
import * as fsPromises from 'node:fs/promises';
import { createRequire } from 'node:module';
import { tmpdir } from 'node:os';
import path from 'node:path';
import { pathToFileURL } from 'node:url';

const [consumer, reference] = process.argv.slice(2);
const require = createRequire(path.resolve(consumer, 'consumer.mjs'));
async function exercise(root) {
  const load = name => import(pathToFileURL(root(`lib/project-identity/${name}.js`)).href);
  const { createProjectIdentityRuntime } = await load('runtime');
  const { createNodeProjectIdentityRuntime } = await load('index');
  const dir = await fsPromises.mkdtemp(path.join(tmpdir(), 'registry-'));
  try {
    const trace = [];
    const config = { registryFilePath: path.join(dir, 'registry.json'), projectsDirPath: dir, adopters: [] };
    const identity = { kind: 'path', id: 'moved' };
    const gitConfig = { path: 'config', mtimeMs: 1, size: 2 };
    const projects = [{ id: 'old', path: dir }];
    let fail = true;
    const create = () => createProjectIdentityRuntime({
      ...config, path, fsPromises, storageStemOf: value => value, now: () => 10,
      probe: async () => ({ status: 'resolved', identity, gitConfig }),
      statGitConfig: async () => gitConfig, warn: message => trace.push(message),
      adopters: [async change => trace.push(change), async () => {
        trace.push('second');
        if (fail) throw new Error('recoverable');
      }],
    });
    await fsPromises.mkdir(path.join(dir, 'old'));
    const first = create();
    await first.reconcile(projects);
    assert.equal(first.identityOf('old'), identity);
    fail = false;
    const resumed = create();
    await resumed.load();
    const unsubscribe = resumed.subscribe(() => trace.push('changed'));
    await Promise.all([resumed.reconcile(projects), resumed.reconcile(projects)]);
    unsubscribe();
    assert.equal(trace.filter(entry => entry === 'second').length, 2);
    assert.equal(trace.filter(entry => entry === 'changed').length, 1);
    assert((await fsPromises.stat(path.join(dir, '.identity-backup', 'old-10'))).isDirectory());
    const state = JSON.parse(await fsPromises.readFile(config.registryFilePath, 'utf8'));
    assert(!('pendingStep' in state.projects.old));
    execFileSync('git', ['init', '-q'], { cwd: dir });
    execFileSync('git', ['remote', 'add', 'origin', 'https://github.com/Test/Repo.git'], { cwd: dir });
    const runtime = createNodeProjectIdentityRuntime(config);
    await runtime.reconcile([{ id: 'local', path: dir }]);
    const real = runtime.identityOf('local');
    assert.equal(real?.kind, 'git');
    return { trace, state, real };
  } finally {
    await fsPromises.rm(dir, { recursive: true, force: true });
  }
}
assert.deepEqual(await exercise(file => require.resolve(`@openchamber/web/server/${file}`)),
  await exercise(file => path.resolve(reference, file)));
console.log('Registry resumes after a failed adopter, serializes writes and resolves a real Git project');
