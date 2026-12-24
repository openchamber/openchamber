import { execFileSync } from 'node:child_process';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { describe, expect, it, vi } from 'vitest';
import { getWorktrees, resolveWorktreeTopLevel, validateWorktreeDirectory } from '../git/service.js';
import { createProjectWorktreeDirectoryLister } from './project-worktree-directories.js';

const listerFor = (overrides = {}) => createProjectWorktreeDirectoryLister({
  listWorktrees: vi.fn(async () => [
    { path: '/repo' },
    { path: '/worktrees/prunable', prunable: true },
    { path: '/worktrees/integrate', integrateCheckout: true },
    { path: '/worktrees/a' },
    { path: '/worktrees/b' },
    { path: '/worktrees/a' },
  ]),
  resolveWorktreeTopLevel: vi.fn(async () => ({ root: '/repo', prefix: 'packages/app' })),
  validateWorktreeDirectory: vi.fn(async (directory) => ({
    valid: directory === '/worktrees/a/packages/app',
    insideWorktreeRoot: true,
    resolvedCwd: directory,
  })),
  ...overrides,
});

describe('createProjectWorktreeDirectoryLister', () => {
  it('maps linked worktrees to the project folder and falls back to the worktree root', async () => {
    const list = listerFor();

    await expect(list('/repo/packages/app')).resolves.toEqual([
      '/worktrees/a/packages/app',
      '/worktrees/b',
    ]);
  });

  it('lists linked worktree roots for a repository-root project and skips the primary checkout', async () => {
    const list = listerFor({
      resolveWorktreeTopLevel: vi.fn(async () => ({ root: '/repo', prefix: '' })),
    });

    await expect(list('/repo')).resolves.toEqual(['/worktrees/a', '/worktrees/b']);
  });

  it('returns no linked worktrees for a plain folder or failed git lookup', async () => {
    await expect(listerFor({
      resolveWorktreeTopLevel: vi.fn(async () => { throw new Error('not a repository'); }),
    })('/plain')).resolves.toEqual([]);
    await expect(listerFor({
      listWorktrees: vi.fn(async () => { throw new Error('git failed'); }),
    })('/repo')).resolves.toEqual([]);
  });

  it('skips the checkout the project is already opened in', async () => {
    const list = listerFor({
      listWorktrees: vi.fn(async () => [{ path: '/repo' }, { path: '/worktrees/a' }, { path: '/worktrees/b' }]),
      resolveWorktreeTopLevel: vi.fn(async () => ({ root: '/worktrees/a', prefix: '' })),
      validateWorktreeDirectory: vi.fn(async (directory) => ({ valid: true, insideWorktreeRoot: true, resolvedCwd: directory })),
    });

    await expect(list('/worktrees/a')).resolves.toEqual(['/worktrees/b']);
  });

  it('lists only linked worktrees of the project repository from real git metadata', async () => {
    const root = fs.realpathSync(fs.mkdtempSync(path.join(os.tmpdir(), 'openchamber-control-worktrees-')));
    const git = (cwd, ...args) => execFileSync('git', args, {
      cwd,
      encoding: 'utf8',
      stdio: ['ignore', 'pipe', 'pipe'],
      env: { ...process.env, GIT_CONFIG_GLOBAL: path.join(root, 'gitconfig'), GIT_CONFIG_NOSYSTEM: '1' },
    }).trim();
    try {
      fs.writeFileSync(path.join(root, 'gitconfig'), '[user]\n\tname = Test\n\temail = test@example.com\n[commit]\n\tgpgsign = false\n[core]\n\tautocrlf = false\n');
      const repo = path.join(root, 'repo');
      fs.mkdirSync(path.join(repo, 'packages', 'app'), { recursive: true });
      git(root, 'init', '-q', '-b', 'main', repo);
      fs.writeFileSync(path.join(repo, 'packages', 'app', 'file.txt'), 'base\n');
      git(repo, 'add', 'packages/app/file.txt');
      git(repo, 'commit', '-qm', 'base');
      const first = path.join(root, 'worktree-a');
      const second = path.join(root, 'worktree-b');
      git(repo, 'worktree', 'add', '-q', '-b', 'feat-a', first);
      git(repo, 'worktree', 'add', '-q', '-b', 'feat-b', second);

      const unrelated = path.join(root, 'unrelated');
      fs.mkdirSync(unrelated);
      git(root, 'init', '-q', '-b', 'main', unrelated);
      fs.writeFileSync(path.join(unrelated, 'file.txt'), 'other\n');
      git(unrelated, 'add', 'file.txt');
      git(unrelated, 'commit', '-qm', 'other');
      git(unrelated, 'worktree', 'add', '-q', '-b', 'other', path.join(root, 'unrelated-worktree'));

      const lister = createProjectWorktreeDirectoryLister({
        listWorktrees: getWorktrees,
        resolveWorktreeTopLevel,
        validateWorktreeDirectory,
      });
      const folders = await lister(path.join(repo, 'packages', 'app'));
      expect(folders.sort()).toEqual([
        path.join(first, 'packages', 'app'),
        path.join(second, 'packages', 'app'),
      ].sort());
      const roots = await lister(repo);
      expect(roots.sort()).toEqual([first, second].sort());
    } finally {
      fs.rmSync(root, { recursive: true, force: true });
    }
  });
});
