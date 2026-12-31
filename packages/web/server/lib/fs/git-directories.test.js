import { execFileSync } from 'node:child_process';
import fs from 'node:fs/promises';
import os from 'node:os';
import path from 'node:path';
import { afterEach, beforeEach, describe, expect, it } from 'vitest';
import { spawnGit } from '../git-process/index.js';
import { findGitDirectories } from './git-directories.js';
import { readIgnoredFoldersWithin } from './search.js';

// Real repositories: the shape of a linked worktree's and a submodule's `.git` file is git's, not ours.
const git = (cwd, ...args) => execFileSync('git', [
  '-c', 'user.name=Test', '-c', 'user.email=test@example.com', '-c', 'init.defaultBranch=main', '-c', 'protocol.file.allow=always',
  ...args,
], { cwd, stdio: 'pipe' });

const initRepository = async (directory) => {
  await fs.mkdir(directory, { recursive: true });
  git(directory, 'init', '-q');
  await fs.writeFile(path.join(directory, 'readme.md'), 'hello\n');
  git(directory, 'add', '.');
  git(directory, 'commit', '-q', '-m', 'init');
};

const discover = async (rootPath) => {
  const { repositories, root, complete } = await findGitDirectories({
    rootPath,
    fsPromises: fs,
    path,
    readIgnoredFolders: readIgnoredFoldersWithin(spawnGit, 'git', 0),
  });
  return {
    repositories: repositories.map((repository) => path.relative(rootPath, repository.path).split(path.sep).join('/')),
    complete,
  };
};

describe('repository discovery and linked worktrees', () => {
  let root;
  let scratch;

  beforeEach(async () => {
    scratch = await fs.realpath(await fs.mkdtemp(path.join(os.tmpdir(), 'oc-git-dirs-')));
    root = path.join(scratch, 'project');
    await initRepository(root);
  });

  afterEach(async () => {
    await fs.rm(scratch, { recursive: true, force: true });
  });

  it('hides a linked worktree of the root repository and keeps nested repositories and submodules', async () => {
    await initRepository(path.join(scratch, 'library'));
    git(root, 'submodule', 'add', '-q', path.join(scratch, 'library'), 'vendor/library');
    git(root, 'commit', '-q', '-m', 'add submodule');
    git(root, 'worktree', 'add', '-q', '.worktrees/feature');
    await initRepository(path.join(root, 'tools', 'cli'));

    expect(await discover(root)).toEqual({ repositories: ['tools/cli', 'vendor/library'], complete: true });
  });

  it('tells a submodule of the root from a nested repository and gives each repository its own last activity', async () => {
    await initRepository(path.join(scratch, 'library'));
    git(root, 'submodule', 'add', '-q', path.join(scratch, 'library'), 'vendor/library');
    git(root, 'commit', '-q', '-m', 'add submodule');
    await initRepository(path.join(root, 'tools', 'cli'));
    // A submodule already committed at this path but no longer declared in
    // .gitmodules is still a submodule: its git directory sits under the root's modules folder.
    const nested = path.join(root, 'tools', 'nested');
    await initRepository(nested);
    await fs.writeFile(path.join(root, '.gitmodules'), '[submodule "vendor/library"]\n\tpath = vendor/library\n\turl = ./library\n');
    const { repositories } = await findGitDirectories({
      rootPath: root,
      fsPromises: fs,
      path,
      readIgnoredFolders: readIgnoredFoldersWithin(spawnGit, 'git', 0),
    });
    const described = Object.fromEntries(repositories.map((repository) => [
      path.relative(root, repository.path).split(path.sep).join('/'),
      { kind: repository.kind, hasLastActivity: repository.lastActivity !== null },
    ]));
    expect(described).toEqual({
      'tools/cli': { kind: 'nested', hasLastActivity: true },
      'vendor/library': { kind: 'submodule', hasLastActivity: true },
      'tools/nested': { kind: 'nested', hasLastActivity: true },
    });
  });

  it('ignores reflog entries that did not change the commit or branch', async () => {
    const nested = path.join(root, 'tools', 'cli');
    await initRepository(nested);
    const reflogPath = path.join(root, '.git', 'logs', 'HEAD');
    const original = await fs.readFile(reflogPath, 'utf8');
    const lastCommitTs = Number(/(\d+) [+-]\d{4}\t/.exec(original.split('\n').filter(Boolean).at(-1))[1]);
    const head = git(root, 'rev-parse', 'HEAD').toString().trim();
    // A switch back to the same commit and a reset to the same commit are
    // what an editor's periodic checkout or a script's `git reset --hard HEAD`
    // leaves behind; neither is real activity.
    await fs.appendFile(reflogPath, [
      `${head} ${head} Test <test@example.com> ${lastCommitTs + 60} +0800\tcheckout: moving from main to main`,
      `${head} ${head} Test <test@example.com> ${lastCommitTs + 120} +0800\treset: moving to HEAD`,
      '',
    ].join('\n'));
    const { repositories } = await findGitDirectories({
      rootPath: root,
      fsPromises: fs,
      path,
      readIgnoredFolders: readIgnoredFoldersWithin(spawnGit, 'git', 0),
    });
    const cli = repositories.find((repository) => repository.path === nested);
    expect(cli?.lastActivity).toBe(lastCommitTs * 1000);
  });

  it('recurses submodule nesting and keeps the innermost repository a submodule', async () => {
    await initRepository(path.join(scratch, 'leaf'));
    await initRepository(path.join(scratch, 'middle'));
    git(path.join(scratch, 'middle'), 'submodule', 'add', '-q', path.join(scratch, 'leaf'), 'leaf');
    git(path.join(scratch, 'middle'), 'commit', '-q', '-m', 'add leaf');
    git(root, 'submodule', 'add', '-q', path.join(scratch, 'middle'), 'middle');
    git(root, 'commit', '-q', '-m', 'add middle');
    git(path.join(root, 'middle'), 'submodule', 'update', '--init', '--recursive');

    const { repositories } = await findGitDirectories({
      rootPath: root,
      fsPromises: fs,
      path,
      readIgnoredFolders: readIgnoredFoldersWithin(spawnGit, 'git', 0),
    });
    const kinds = Object.fromEntries(repositories.map((repository) => [
      path.relative(root, repository.path).split(path.sep).join('/'),
      repository.kind,
    ]));
    expect(kinds).toEqual({ middle: 'submodule', 'middle/leaf': 'submodule' });
  });

  it('hides a linked worktree of the root also when the root is a linked worktree itself', async () => {
    const checkout = path.join(scratch, 'checkout');
    git(root, 'worktree', 'add', '-q', checkout);
    git(root, 'worktree', 'add', '-q', path.join(checkout, '.worktrees', 'feature'));

    expect(await discover(checkout)).toEqual({ repositories: [], complete: true });
  });

  it.skipIf(process.platform === 'win32')('hides a linked worktree of the root reached through a folder link or a linked .git file', async () => {
    const outside = path.join(scratch, 'outside');
    await fs.mkdir(outside);
    git(root, 'worktree', 'add', '-q', path.join(outside, 'feature'));
    await fs.writeFile(path.join(outside, 'feature', '.git'), 'gitdir: ../../project/.git/worktrees/feature\n');
    await fs.symlink(outside, path.join(root, 'linked'));

    const checkout = path.join(root, '.worktrees', 'aliased');
    git(root, 'worktree', 'add', '-q', checkout);
    await fs.rename(path.join(checkout, '.git'), path.join(checkout, 'gitfile'));
    await fs.symlink('gitfile', path.join(checkout, '.git'));

    expect(await discover(root)).toEqual({ repositories: [], complete: true });
  });

  it('keeps a linked worktree of another repository', async () => {
    const other = path.join(scratch, 'other');
    await initRepository(other);
    git(other, 'worktree', 'add', '-q', path.join(root, 'other-feature'));

    expect(await discover(root)).toEqual({ repositories: ['other-feature'], complete: true });
  });

  it('keeps a linked worktree when the project folder is no repository', async () => {
    const folder = path.join(scratch, 'folder');
    await fs.mkdir(folder);
    git(root, 'worktree', 'add', '-q', path.join(folder, 'feature'));

    expect(await discover(folder)).toEqual({ repositories: ['feature'], complete: true });
  });

  it('hides a repository in a folder its enclosing repository ignores', async () => {
    await fs.writeFile(path.join(root, '.gitignore'), '/tmp/\n/shortcut\n');
    await initRepository(path.join(root, 'tmp', 'fixture', 'project'));
    await initRepository(path.join(scratch, 'outside', 'clone'));
    await fs.symlink(path.join(scratch, 'outside'), path.join(root, 'shortcut'));
    await initRepository(path.join(root, 'lib'));
    await fs.writeFile(path.join(root, 'lib', '.gitignore'), 'cache/\n');
    await initRepository(path.join(root, 'lib', 'cache', 'clone'));
    await initRepository(path.join(root, 'lib', 'plugins', 'one'));

    expect(await discover(root)).toEqual({ repositories: ['lib', 'lib/plugins/one'], complete: true });
  });

  it('keeps every repository when the project folder is no repository', async () => {
    const folder = path.join(scratch, 'folder');
    await fs.mkdir(folder);
    await fs.writeFile(path.join(folder, '.gitignore'), 'tmp/\n');
    await initRepository(path.join(folder, 'tmp', 'project'));

    expect(await discover(folder)).toEqual({ repositories: ['tmp/project'], complete: true });
  });
});
