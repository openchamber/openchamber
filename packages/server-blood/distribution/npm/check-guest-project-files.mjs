import assert from 'node:assert/strict';
import { spawnSync } from 'node:child_process';
import { link, mkdir, mkdtemp, readFile, rm, stat, symlink, writeFile } from 'node:fs/promises';
import { createRequire } from 'node:module';
import { tmpdir } from 'node:os';
import { join, resolve } from 'node:path';
import { pathToFileURL } from 'node:url';

const [consumer, reference] = process.argv.slice(2);
const require = createRequire(resolve(consumer, 'consumer.mjs'));
async function exercise(file) {
  const load = name => import(pathToFileURL(file(`lib/node-self/project-files${name}.js`)).href);
  const api = await load('');
  const disk = await load('-disk');
  const dir = await mkdtemp(join(tmpdir(), 'worktree-copy-'));
  const source = join(dir, 'source');
  const worktree = join(dir, 'destination');
  const git = async (cwd, args, options = {}) => {
    const { status, stdout, stderr } = spawnSync('git', args, {
      cwd, input: options.input, encoding: 'utf8', env: { ...process.env, GIT_CONFIG_NOSYSTEM: '1', HOME: dir,
        ...(options.indexFile && { GIT_INDEX_FILE: options.indexFile }) },
    });
    return { exitCode: status, success: status === 0, stdout, stderr };
  };
  const run = async (...args) => {
    const result = await git(source, args);
    assert(result.success, result.stderr);
  };
  try {
    const paths = ['x//./a', '.Git/config', 'x/git~1/y', 'x/..', 'a.', 'a ', 'a:b', 'a\\b', 'x\u001f', '/path', 'é/x'];
    const normalized = paths.map(api.relativeProjectPath);
    assert.deepEqual(normalized, ['x/a', ...Array(9).fill(null), 'é/x']);
    await mkdir(source);
    await run('init', '-q');
    await writeFile(join(source, '.gitignore'), 'private/\n');
    await run('add', '.gitignore');
    await run('-c', 'user.name=Test', '-c', 'user.email=test@example.org', 'commit', '-qm', 'init');
    await run('worktree', 'add', '-q', '--detach', worktree, 'HEAD');
    const write = (path, data, afterCheck) => api.writeProjectFiles({
      directory: source, files: [{ path, content: Buffer.from(data).toString('base64'), mode: 0o700 }],
    }, { git, isIgnored: async (cwd, name) => {
      const { success } = await git(cwd, ['check-ignore', '--', name]);
      await afterCheck?.();
      return success;
    } });
    await assert.rejects(write('tracked.txt', 'x'), { code: 'path_not_ignored' });
    await Promise.all([write('private/one', 'a'), write('private/two', 'b')]);
    assert.deepEqual(await write('private/one', 'new'), { written: [], kept: ['private/one'] });
    await mkdir(join(worktree, 'private'));
    await writeFile(join(worktree, 'private/two'), 'keep');
    await api.carryProjectFiles(source, worktree, git);
    assert.equal(await readFile(join(worktree, 'private/one'), 'utf8'), 'a');
    assert.equal((await stat(join(worktree, 'private/one'))).mode & 0o777, 0o700);
    assert.equal(await readFile(join(worktree, 'private/two'), 'utf8'), 'keep');
    await assert.rejects(write('private/alias/file', 'x', () => symlink(dir, join(source, 'private/alias'))),
      { code: 'path_outside_project' });
    await link(join(source, 'private/one'), join(dir, 'hard'));
    assert.equal(await api.readIgnoredProjectFile(source, 'private/one', git), null);
    await assert.rejects(disk.readProjectFile(source, '.git/config', 1024, [join(source, '.git')]), disk.ProjectFilePathError);
    return { normalized, modes: [undefined, 0, 0o400, 0o700, 0o7777, 0o644].map(api.fileModeOf) };
  } finally { await rm(dir, { force: true, recursive: true }); }
}
assert.deepEqual(await exercise(path => require.resolve(`@openchamber/web/server/${path}`)), await exercise(path => resolve(reference, path)));
console.log('Real Git worktree carry, permissions, concurrent inventory, metadata isolation and non-replacement match');
