import { execFileSync } from 'node:child_process';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { afterAll, afterEach, beforeAll, describe, expect, it, vi } from 'vitest';

import { runQuickPushPreflight } from './preflight.js';

const tempDirs = [];

const createTempDir = () => {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'openchamber-quick-push-preflight-'));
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

/** Runs a git command expected to fail (merge/rebase/cherry-pick conflicts). */
const runGitIgnoringExit = (cwd, args) => {
  try {
    return runGit(cwd, args);
  } catch (error) {
    return String(error.stdout || '');
  }
};

const createRepo = () => {
  const repo = createTempDir();
  runGit(repo, ['init', '-b', 'main']);
  runGit(repo, ['config', 'user.name', 'Test User']);
  runGit(repo, ['config', 'user.email', 'test@example.com']);
  return repo;
};

const createRepoWithRemote = () => {
  const repo = createRepo();
  const remote = createTempDir();
  runGit(remote, ['init', '--bare']);
  runGit(repo, ['remote', 'add', 'origin', remote]);
  return { repo, remote };
};

const commitFile = (repo, file, content, message) => {
  fs.writeFileSync(path.join(repo, file), content);
  runGit(repo, ['add', file]);
  runGit(repo, ['commit', '-m', message]);
};

afterEach(() => {
  for (const dir of tempDirs.splice(0)) {
    fs.rmSync(dir, { recursive: true, force: true });
  }
});

// A developer's global excludesFile can hide fixture files from status; every
// git spawn (fixture and service) must read an empty global config instead.
const emptyGlobalGitConfig = path.join(
  fs.mkdtempSync(path.join(os.tmpdir(), 'openchamber-quick-push-config-')),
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

describe('quick push preflight', () => {
  it('reports a clean repository as ready with remotes and the authoritative HEAD', async () => {
    const { repo } = createRepoWithRemote();
    commitFile(repo, 'README.md', '# test\n', 'init');
    fs.writeFileSync(path.join(repo, 'changed.txt'), 'work in progress\n');

    const result = await runQuickPushPreflight(repo);

    expect(result.kind).toBe('ready');
    expect(result.snapshot.directory).toBe(repo);
    expect(result.snapshot.branch).toBe('main');
    expect(result.snapshot.tracking).toBeNull();
    expect(result.snapshot.operation).toBeNull();
    expect(result.snapshot.conflictFiles).toEqual([]);
    expect(result.snapshot.remotes).toEqual(['origin']);
    expect(result.snapshot.expectedHead).toMatch(/^[0-9a-f]{40}$/);
    expect(result.snapshot.files.map((file) => file.path)).toContain('changed.txt');
    expect(result.snapshot.files.find((file) => file.path === 'changed.txt')?.workingDir).toBe('?');
  });

  it('reports an unborn branch as ready without an expected HEAD', async () => {
    const repo = createRepo();

    const result = await runQuickPushPreflight(repo);

    expect(result.kind).toBe('ready');
    expect(result.snapshot.unborn).toBe(true);
    expect(result.snapshot.expectedHead).toBeNull();
    expect(result.snapshot.remotes).toEqual([]);
  });

  it('surfaces a merge conflict and does not require remotes to classify it', async () => {
    const repo = createRepo();
    commitFile(repo, 'conflict.txt', 'base\n', 'base');
    runGit(repo, ['checkout', '-b', 'feature']);
    commitFile(repo, 'conflict.txt', 'theirs\n', 'theirs');
    runGit(repo, ['checkout', 'main']);
    commitFile(repo, 'conflict.txt', 'ours\n', 'ours');
    runGitIgnoringExit(repo, ['merge', 'feature']);

    const result = await runQuickPushPreflight(repo);

    expect(result.kind).toBe('conflict');
    expect(result.snapshot.operation).toBe('merge');
    expect(result.snapshot.conflictFiles).toEqual(['conflict.txt']);
    expect(result.snapshot.headInfo).toMatch(/^MERGE_HEAD: [0-9a-f]{40}$/);
    expect(result.snapshot.remotes).toBeUndefined();
  });

  it('reports a resolved-but-uncommitted merge as merge-pending', async () => {
    const repo = createRepo();
    commitFile(repo, 'README.md', 'base\n', 'base');
    runGit(repo, ['checkout', '-b', 'feature']);
    commitFile(repo, 'feature.txt', 'feature\n', 'feature');
    runGit(repo, ['checkout', 'main']);
    commitFile(repo, 'main.txt', 'main\n', 'main');
    runGit(repo, ['merge', '--no-commit', 'feature']);

    const result = await runQuickPushPreflight(repo);

    expect(result.kind).toBe('merge-pending');
    expect(result.snapshot.operation).toBe('merge');
    expect(result.snapshot.conflictFiles).toEqual([]);
    expect(result.snapshot.headInfo).toMatch(/^MERGE_HEAD: /);
  });

  it('blocks an unfinished rebase even after its conflicts were resolved', async () => {
    const repo = createRepo();
    commitFile(repo, 'file.txt', 'line\n', 'base');
    runGit(repo, ['checkout', '-b', 'feature']);
    commitFile(repo, 'file.txt', 'feature line\n', 'feature');
    runGit(repo, ['checkout', 'main']);
    commitFile(repo, 'file.txt', 'main line\n', 'main');
    runGit(repo, ['checkout', 'feature']);
    runGitIgnoringExit(repo, ['rebase', 'main']);
    fs.writeFileSync(path.join(repo, 'file.txt'), 'resolved\n');
    runGit(repo, ['add', 'file.txt']);

    const result = await runQuickPushPreflight(repo);

    expect(result.kind).toBe('blocked');
    expect(result.snapshot.operation).toBe('rebase');
    expect(result.snapshot.conflictFiles).toEqual([]);
  });

  it('blocks an unfinished cherry-pick even after its conflicts were resolved', async () => {
    const repo = createRepo();
    commitFile(repo, 'file.txt', 'base\n', 'base');
    runGit(repo, ['checkout', '-b', 'feature']);
    commitFile(repo, 'file.txt', 'picked\n', 'picked');
    const pickedSha = runGit(repo, ['rev-parse', 'HEAD']).trim();
    runGit(repo, ['checkout', 'main']);
    commitFile(repo, 'file.txt', 'main change\n', 'main change');
    runGitIgnoringExit(repo, ['cherry-pick', pickedSha]);
    fs.writeFileSync(path.join(repo, 'file.txt'), 'resolved\n');
    runGit(repo, ['add', 'file.txt']);

    const result = await runQuickPushPreflight(repo);

    expect(result.kind).toBe('blocked');
    expect(result.snapshot.operation).toBe('cherry-pick');
    expect(result.snapshot.conflictFiles).toEqual([]);
  });

  it('blocks an unfinished revert even after its conflicts were resolved', async () => {
    const repo = createRepo();
    commitFile(repo, 'file.txt', 'one\n', 'one');
    commitFile(repo, 'file.txt', 'two\n', 'two');
    const revertedSha = runGit(repo, ['rev-parse', 'HEAD']).trim();
    commitFile(repo, 'file.txt', 'three\n', 'three');
    runGitIgnoringExit(repo, ['revert', '--no-edit', revertedSha]);
    fs.writeFileSync(path.join(repo, 'file.txt'), 'resolved\n');
    runGit(repo, ['add', 'file.txt']);

    const result = await runQuickPushPreflight(repo);

    expect(result.kind).toBe('blocked');
    expect(result.snapshot.operation).toBe('revert');
    expect(result.snapshot.conflictFiles).toEqual([]);
  });

  it('fails closed when the conflict probe itself fails', async () => {
    const { repo } = createRepoWithRemote();
    commitFile(repo, 'README.md', '# test\n', 'init');
    const readOperation = vi.fn(async () => ({ operation: null, headInfo: '' }));
    const readRemotes = vi.fn(async () => ['origin']);
    const readHead = vi.fn(async () => null);

    await expect(runQuickPushPreflight(repo, {
      readConflictFiles: async () => {
        throw new Error('conflict probe unavailable');
      },
      readOperation,
      readRemotes,
      readHead,
    })).rejects.toMatchObject({
      name: 'QuickPushPreflightError',
      code: 'CONFLICT_CHECK_FAILED',
    });

    // Nothing after the conflict probe may run: the round must not continue as
    // if the repository were clean.
    expect(readOperation).not.toHaveBeenCalled();
    expect(readRemotes).not.toHaveBeenCalled();
    expect(readHead).not.toHaveBeenCalled();
  });

  it('maps status failures to STATUS_READ_FAILED', async () => {
    const repo = createRepo();

    await expect(runQuickPushPreflight(repo, {
      readStatus: async () => {
        throw new Error('status unavailable');
      },
    })).rejects.toMatchObject({
      name: 'QuickPushPreflightError',
      code: 'STATUS_READ_FAILED',
    });
  });

  it('does not treat remote read failures as an empty remote list', async () => {
    const { repo } = createRepoWithRemote();
    commitFile(repo, 'README.md', '# test\n', 'init');

    await expect(runQuickPushPreflight(repo, {
      readRemotes: async () => {
        throw new Error('remotes unavailable');
      },
    })).rejects.toMatchObject({
      name: 'QuickPushPreflightError',
      code: 'REMOTE_READ_FAILED',
    });
  });

  it('requires a directory', async () => {
    await expect(runQuickPushPreflight('   ')).rejects.toMatchObject({
      name: 'QuickPushPreflightError',
      code: 'DIRECTORY_REQUIRED',
    });
  });
});
