import { afterEach, describe, expect, it } from 'vitest';
import fs from 'node:fs/promises';
import os from 'node:os';
import path from 'node:path';

import { inspectRestoreTarget } from './restorable-workspace.js';

const roots = [];

const makeRoot = async () => {
  const root = await fs.realpath(await fs.mkdtemp(path.join(os.tmpdir(), 'restore-target-')));
  roots.push(root);
  return root;
};

const makeDirectory = async (...segments) => {
  const directory = path.join(...segments);
  await fs.mkdir(directory, { recursive: true });
  return directory;
};

const linkWorktree = async (worktree, gitDirectory) => {
  await fs.writeFile(path.join(worktree, '.git'), `gitdir: ${gitDirectory}\n`, 'utf8');
};

const inspect = (directory, { keptRoots = [], refused = [] } = {}) => inspectRestoreTarget(directory, {
  resolveDirectory: (value) => (value.trim() ? path.resolve(value.trim()) : null),
  refuseDirectory: (candidate) => (refused.includes(candidate) ? 'refused' : null),
  keptRoots,
});

afterEach(async () => {
  await Promise.all(roots.splice(0).map((root) => fs.rm(root, { recursive: true, force: true })));
});

describe('inspectRestoreTarget', () => {
  it('keeps ordinary folders, registered projects and managed chats', async () => {
    const root = await makeRoot();
    const folder = await makeDirectory(root, 'notes');
    await fs.writeFile(path.join(folder, 'todo.md'), 'x');
    const project = await makeDirectory(root, 'empty-project');
    const chats = await makeDirectory(root, 'chats');
    const chat = await makeDirectory(chats, 'chat-1');

    expect(await inspect(folder)).toBe('restorable');
    expect(await inspect(project, { keptRoots: [project] })).toBe('restorable');
    expect(await inspect(chat, { keptRoots: [chats] })).toBe('restorable');
  });

  it('keeps a registered project saved under another spelling', async () => {
    const root = await makeRoot();
    const project = await makeDirectory(root, 'project');
    const alias = path.join(root, 'alias');
    await fs.symlink(project, alias, 'dir');

    expect(await inspect(`${alias}${path.sep}`, { keptRoots: [project] })).toBe('restorable');
    expect(await inspect(project, { keptRoots: [alias] })).toBe('restorable');
  });

  it('keeps a checkout, a folder inside it and a linked worktree whose Git directory exists', async () => {
    const root = await makeRoot();
    const checkout = await makeDirectory(root, 'checkout');
    await makeDirectory(checkout, '.git');
    const inside = await makeDirectory(checkout, 'src', 'empty');
    const worktree = await makeDirectory(root, 'worktree');
    await linkWorktree(worktree, await makeDirectory(checkout, '.git', 'worktrees', 'worktree'));

    expect(await inspect(checkout)).toBe('restorable');
    expect(await inspect(inside)).toBe('restorable');
    expect(await inspect(worktree)).toBe('restorable');
  });

  it('reads a gitdir pointer with significant spaces the way Git does', async () => {
    const root = await makeRoot();
    const worktree = await makeDirectory(root, 'worktree');
    await linkWorktree(worktree, await makeDirectory(root, 'common ', 'worktrees', 'spaced '));

    expect(await inspect(worktree)).toBe('restorable');
  });

  it('rejects a linked worktree whose Git directory is gone, even inside a project', async () => {
    const root = await makeRoot();
    const worktree = await makeDirectory(root, 'worktree');
    await fs.writeFile(path.join(worktree, 'file.txt'), 'x');
    await linkWorktree(worktree, path.join(root, 'common', 'worktrees', 'gone'));

    expect(await inspect(worktree, { keptRoots: [root] })).toBe('stale');
  });

  it('follows a symlink in a relative gitdir pointer before its `..`', async () => {
    const root = await makeRoot();
    const worktree = await makeDirectory(root, 'worktree');
    const destination = await makeDirectory(root, 'elsewhere', 'deep');
    await makeDirectory(root, 'elsewhere', 'metadata');
    await fs.symlink(destination, path.join(worktree, 'hop'), 'dir');
    await linkWorktree(worktree, 'hop/../metadata');

    expect(await inspect(worktree)).toBe('restorable');
  });

  it.runIf(process.platform === 'darwin')('gives no verdict for a worktree whose Git directory sits on an unmounted volume', async () => {
    const root = await makeRoot();
    const worktree = await makeDirectory(root, 'worktree');
    await linkWorktree(worktree, '/Volumes/openchamber-unmounted-test-volume/repo/.git/worktrees/worktree');

    expect(await inspect(worktree)).toBe('unknown');
  });

  it('rejects the empty folder a removed worktree leaves, a file and a missing folder', async () => {
    const root = await makeRoot();
    const leftover = await makeDirectory(root, 'removed-worktree');
    const file = path.join(root, 'file.txt');
    await fs.writeFile(file, 'x');

    expect(await inspect(leftover)).toBe('stale');
    expect(await inspect(file)).toBe('stale');
    expect(await inspect(path.join(root, 'missing'))).toBe('stale');
  });

  it('gives no verdict for a refused directory or a .git file it cannot read as a pointer', async () => {
    const root = await makeRoot();
    const refused = await makeDirectory(root, 'space');
    const odd = await makeDirectory(root, 'odd');
    await fs.writeFile(path.join(odd, '.git'), 'not a pointer\n');

    expect(await inspect(refused, { refused: [refused] })).toBe('unknown');
    expect(await inspect(odd)).toBe('unknown');
  });
});
