import { execFileSync } from 'node:child_process';
import fs from 'node:fs/promises';
import os from 'node:os';
import path from 'node:path';
import { afterEach, describe, expect, it } from 'vitest';

import { cleanupProjectsOf, isPullRequestWorktree } from './worktree.js';

const GIT_IDENTITY = ['-c', 'user.name=t', '-c', 'user.email=t@example.com', '-c', 'commit.gpgsign=false'];
const git = (cwd, ...args) => execFileSync('git', [...GIT_IDENTITY, ...args], { cwd, stdio: 'ignore' });

let root;

const readsThrough = (remote, sshUrl = null) => async () => ({ remote, sshUrl });

afterEach(async () => {
  if (root) await fs.rm(root, { recursive: true, force: true });
  root = undefined;
});

describe('cleanupProjectsOf', () => {
  it('lists the projects while merged-worktree cleanup is on, and nothing while it is off', () => {
    const projects = [{ id: 'a', path: '/repo' }];
    expect(cleanupProjectsOf({ mergedWorktreeCleanupEnabled: true, projects })).toEqual(['/repo']);
    expect(cleanupProjectsOf({ mergedWorktreeCleanupEnabled: false, projects })).toBeNull();
    expect(cleanupProjectsOf(null)).toBeNull();
  });
});

describe('isPullRequestWorktree', () => {
  const checkout = async (remote, pushRemote) => {
    // git answers real paths; macOS's temporary folder sits behind a symlink.
    root = await fs.realpath(await fs.mkdtemp(path.join(os.tmpdir(), 'openchamber-pr-worktree-')));
    const project = path.join(root, 'app');
    const worktree = path.join(root, 'app-fix');
    git(root, 'init', '-q', '-b', 'main', project);
    git(project, 'commit', '-q', '--allow-empty', '-m', 'init');
    git(project, 'remote', 'add', 'origin', remote);
    if (pushRemote) git(project, 'remote', 'set-url', '--push', 'origin', pushRemote);
    git(project, 'worktree', 'add', '-q', '-b', 'fix', worktree);
    return { project, worktree };
  };

  it.each([
    ['github', 'github.com', 'git@github.com:acme/app.git', undefined, 'Acme/App', true],
    ['github', 'github.com', 'ssh://git@github.com/acme/app.git', undefined, 'acme/app', true],
    ['github', 'github.com', 'https://github.com/acme/app.git/', undefined, 'acme/app', true],
    ['github', 'github.com', 'git@github.com:acme/app-docs.git', undefined, 'acme/app', false],
    ['github', 'git.acme.com', 'https://github.com/acme/app.git', undefined, 'acme/app', false],
    ['github', 'github.com', 'https://github.com/acme/app.git', 'https://github.com/me/app.git', 'me/app', false],
    ['github', 'github.com', 'https://github.com/acme/app.git', 'https://github.com/me/app.git', 'acme/app', true],
    ['gitlab', 'https://gitlab.example.com', 'https://gitlab.example.com/group/sub/app.git', undefined, 'group/sub/app', true],
    ['gitlab', 'https://gitlab.com', 'https://gitlab.example.com/group/sub/app.git', undefined, 'group/sub/app', false],
    ['gitlab', 'https://gitlab.example.com', 'https://gitlab.example.com/group/app.git', 'https://gitlab.example.com/me/app.git', 'group/app', false],
    ['gitlab', 'https://gitlab.example.com', 'https://gitlab.example.com/group/app.git', 'https://gitlab.example.com/me/app.git', 'me/app', true],
  ])('on %s %s, with origin %s (push %s), matches %s: %s', async (provider, instance, remote, pushRemote, repository, expected) => {
    const { project, worktree } = await checkout(remote, pushRemote);

    await expect(isPullRequestWorktree({
      directory: worktree, branch: 'fix', repository, projects: [project], provider, instance, readProviderRemote: readsThrough('origin'),
    })).resolves.toBe(expected);
  });

  it.each([
    [null, false],
    ['ssh://ssh.gitlab.example.com:2222', true],
  ])('on a GitLab instance with the SSH address %s, matches a remote on that host: %s', async (sshUrl, expected) => {
    const { project, worktree } = await checkout('ssh://git@ssh.gitlab.example.com:2222/group/app.git');

    await expect(isPullRequestWorktree({
      directory: worktree, branch: 'fix', repository: 'group/app', projects: [project], provider: 'gitlab',
      instance: 'https://gitlab.example.com', readProviderRemote: readsThrough('origin', sshUrl),
    })).resolves.toBe(expected);
  });

  it('reads the remote branch status reads, which need not be origin', async () => {
    const { project, worktree } = await checkout('https://github.com/me/app.git');
    git(project, 'remote', 'add', 'upstream', 'https://gitlab.example.com/group/app.git');
    const readProviderRemote = async (_directory, provider) => ({ remote: provider === 'gitlab' ? 'upstream' : 'origin', sshUrl: null });

    await expect(isPullRequestWorktree({
      directory: worktree, branch: 'fix', repository: 'group/app', projects: [project], provider: 'gitlab',
      instance: 'https://gitlab.example.com', readProviderRemote,
    })).resolves.toBe(true);
  });

  it('counts a project registered at a folder of the repository, not one of another repository nested in it', async () => {
    const { project, worktree } = await checkout('https://github.com/acme/app.git');
    const folder = path.join(project, 'frontend');
    await fs.mkdir(folder);
    const nested = path.join(project, 'vendor');
    git(root, 'init', '-q', nested);
    const matches = (projects) => isPullRequestWorktree({
      directory: worktree, branch: 'fix', repository: 'acme/app', projects, provider: 'github', instance: 'github.com',
      readProviderRemote: readsThrough('origin'),
    });

    await expect(matches([folder])).resolves.toBe(true);
    await expect(matches([nested])).resolves.toBe(false);
  });
});
