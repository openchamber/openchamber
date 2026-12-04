import { execFileSync } from 'node:child_process';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { afterAll, afterEach, beforeAll, describe, expect, it } from 'vitest';

import { runQuickPushCommit } from './commit.js';

const tempDirs = [];

const createTempDir = () => {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'openchamber-quick-push-commit-'));
  tempDirs.push(dir);
  return dir;
};

const gitEnv = () => (
  process.platform === 'win32'
    ? { ...process.env, MSYS: [process.env.MSYS, 'noglob'].filter(Boolean).join(' ') }
    : process.env
);

const runGit = (cwd, args) => execFileSync('git', args, {
  cwd,
  encoding: 'utf8',
  stdio: ['ignore', 'pipe', 'pipe'],
  env: gitEnv(),
});

const createRepo = ({ withCommit = true } = {}) => {
  const repo = createTempDir();
  runGit(repo, ['init', '-b', 'main']);
  runGit(repo, ['config', 'user.name', 'Test User']);
  runGit(repo, ['config', 'user.email', 'test@example.com']);
  if (withCommit) {
    fs.writeFileSync(path.join(repo, 'README.md'), '# test\n');
    runGit(repo, ['add', 'README.md']);
    runGit(repo, ['commit', '-m', 'init']);
  }
  return repo;
};

const headOf = (repo) => runGit(repo, ['rev-parse', 'HEAD']).trim();
const commitCount = (repo) => Number(runGit(repo, ['rev-list', '--count', 'HEAD']).trim());

afterEach(() => {
  for (const dir of tempDirs.splice(0)) {
    fs.rmSync(dir, { recursive: true, force: true });
  }
});

const emptyGlobalGitConfig = path.join(
  fs.mkdtempSync(path.join(os.tmpdir(), 'openchamber-quick-push-commit-config-')),
  'git-config',
);
fs.writeFileSync(emptyGlobalGitConfig, '');

let savedGitConfigGlobal;

beforeAll(() => {
  savedGitConfigGlobal = process.env.GIT_CONFIG_GLOBAL;
  process.env.GIT_CONFIG_GLOBAL = emptyGlobalGitConfig;
});

afterAll(() => {
  if (savedGitConfigGlobal === undefined) {
    delete process.env.GIT_CONFIG_GLOBAL;
  } else {
    process.env.GIT_CONFIG_GLOBAL = savedGitConfigGlobal;
  }
  fs.rmSync(path.dirname(emptyGlobalGitConfig), { recursive: true, force: true });
});

describe('quick push selected-files commit', () => {
  it('commits only the planned files and restores the previously staged ones', async () => {
    const repo = createRepo();
    fs.writeFileSync(path.join(repo, 'a.txt'), 'planned change\n');
    fs.writeFileSync(path.join(repo, 'b.txt'), 'other staged change\n');
    fs.writeFileSync(path.join(repo, 'c.txt'), 'untracked work\n');
    runGit(repo, ['add', 'b.txt']);

    const result = await runQuickPushCommit({
      directory: repo,
      subject: 'feat: 只提交计划文件',
      files: ['a.txt'],
      expectedHead: headOf(repo),
    });

    expect(result.commit).toMatch(/^[0-9a-f]{40}$/);
    expect(result.branch).toBe('main');

    const committedFiles = runGit(repo, ['show', '--name-only', '--format=', 'HEAD'])
      .trim()
      .split('\n')
      .filter(Boolean);
    expect(committedFiles).toEqual(['a.txt']);

    expect(runGit(repo, ['diff', '--cached', '--name-only']).trim()).toBe('b.txt');
    expect(runGit(repo, ['status', '--porcelain'])).toContain('?? c.txt');
  });

  it('rejects a path outside the repository without creating a commit', async () => {
    const repo = createRepo();
    const before = headOf(repo);

    await expect(runQuickPushCommit({
      directory: repo,
      subject: 'feat: 越权路径',
      files: ['../outside.txt'],
      expectedHead: before,
    })).rejects.toMatchObject({
      name: 'QuickPushCommitError',
      code: 'COMMIT_FAILED',
    });

    expect(headOf(repo)).toBe(before);
  });

  it('rejects a stale expected HEAD and leaves the repository untouched', async () => {
    const repo = createRepo();
    const preflightHead = headOf(repo);
    fs.writeFileSync(path.join(repo, 'external.txt'), 'external commit\n');
    runGit(repo, ['add', 'external.txt']);
    runGit(repo, ['commit', '-m', 'external commit']);
    const countAfterExternal = commitCount(repo);
    fs.writeFileSync(path.join(repo, 'a.txt'), 'planned change\n');

    await expect(runQuickPushCommit({
      directory: repo,
      subject: 'feat: 过期预检',
      files: ['a.txt'],
      expectedHead: preflightHead,
    })).rejects.toMatchObject({
      name: 'QuickPushCommitError',
      code: 'STALE_HEAD',
    });

    expect(commitCount(repo)).toBe(countAfterExternal);
    expect(runGit(repo, ['status', '--porcelain'])).toContain('?? a.txt');
  });

  it('requires at least one selected file', async () => {
    const repo = createRepo();

    await expect(runQuickPushCommit({
      directory: repo,
      subject: 'feat: 空计划',
      files: [],
      expectedHead: headOf(repo),
    })).rejects.toMatchObject({
      code: 'NO_FILES',
    });
  });

  it('commits the first commit on an unborn branch when the preflight HEAD was null', async () => {
    const repo = createRepo({ withCommit: false });
    fs.writeFileSync(path.join(repo, 'a.txt'), 'first file\n');

    const result = await runQuickPushCommit({
      directory: repo,
      subject: 'feat: 首个提交',
      files: ['a.txt'],
      expectedHead: null,
    });

    expect(result.commit).toMatch(/^[0-9a-f]{40}$/);
    expect(headOf(repo)).toBe(result.commit);
  });
});
