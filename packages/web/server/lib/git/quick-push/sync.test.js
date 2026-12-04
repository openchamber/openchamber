import { execFileSync } from 'node:child_process';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { afterAll, afterEach, beforeAll, describe, expect, it, vi } from 'vitest';

import { runQuickPushSync } from './sync.js';

const tempDirs = [];

const createTempDir = () => {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'openchamber-quick-push-sync-'));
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

const commitFile = (repo, file, content, message) => {
  fs.writeFileSync(path.join(repo, file), content);
  runGit(repo, ['add', file]);
  runGit(repo, ['commit', '-m', message]);
};

const authority = {
  repositoryId: 'repo_one',
  bindingRevision: 3,
  configRevision: 'config_revision_one',
  remote: {
    name: 'origin',
    endpoint: {
      displayUrl: 'https://example.com/owner/repository.git',
      fingerprint: 'endpoint_fingerprint_one',
    },
  },
  transportMode: 'system',
};

const input = {
  directory: '/repository',
  localBranch: 'main',
  remoteBranch: 'feature',
  authority,
};

afterEach(() => {
  for (const dir of tempDirs.splice(0)) {
    fs.rmSync(dir, { recursive: true, force: true });
  }
});

const emptyGlobalGitConfig = path.join(
  fs.mkdtempSync(path.join(os.tmpdir(), 'openchamber-quick-push-sync-config-')),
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

describe('quick push planned sync', () => {
  it('plans an authoritative full-ref fetch and merges the fetched tracking ref', async () => {
    let capturedRequest;
    const plan = vi.fn(async (request) => {
      capturedRequest = request;
      return { operationId: 'git_fetch_one' };
    });
    const execute = vi.fn(async () => ({ state: 'succeeded' }));
    const mergeRef = vi.fn(async () => ({ success: true, exitCode: 0, message: '' }));

    const result = await runQuickPushSync(input, {
      plan,
      execute,
      mergeRef,
      readConflictFiles: vi.fn(async () => []),
      readOperation: vi.fn(async () => ({ operation: null, headInfo: '', refSha: '' })),
    });

    expect(capturedRequest).toEqual({
      operation: 'fetch',
      fetchScope: 'ref',
      directory: '/repository',
      repositoryId: 'repo_one',
      bindingRevision: 3,
      configRevision: 'config_revision_one',
      remote: {
        name: 'origin',
        endpoint: {
          displayUrl: 'https://example.com/owner/repository.git',
          fingerprint: 'endpoint_fingerprint_one',
        },
      },
      sourceRef: 'refs/heads/feature',
      destinationRef: 'refs/remotes/origin/feature',
      transportMode: 'system',
    });
    expect(mergeRef).toHaveBeenCalledWith('/repository', 'refs/remotes/origin/feature');
    expect(result).toEqual({ kind: 'merged', operationId: 'git_fetch_one' });
  });

  it('does not merge when the planned fetch is partial or outcome-unknown', async () => {
    const mergeRef = vi.fn(async () => ({ success: true, exitCode: 0, message: '' }));

    const partial = await runQuickPushSync(input, {
      plan: vi.fn(async () => ({ operationId: 'git_fetch_one' })),
      execute: vi.fn(async () => ({ state: 'partial', error: { code: 'FETCH_PARTIAL', message: 'partial' } })),
      mergeRef,
    });
    expect(partial).toMatchObject({ kind: 'reconcile', state: 'partial', operationId: 'git_fetch_one' });

    const unknown = await runQuickPushSync(input, {
      plan: vi.fn(async () => ({ operationId: 'git_fetch_two' })),
      execute: vi.fn(async () => ({ state: 'outcome-unknown' })),
      mergeRef,
    });
    expect(unknown).toMatchObject({ kind: 'reconcile', state: 'outcome-unknown', operationId: 'git_fetch_two' });
    expect(mergeRef).not.toHaveBeenCalled();
  });

  it('stops before merging when the fetch failed', async () => {
    const mergeRef = vi.fn(async () => ({ success: true, exitCode: 0, message: '' }));

    const result = await runQuickPushSync(input, {
      plan: vi.fn(async () => ({ operationId: 'git_fetch_one' })),
      execute: vi.fn(async () => ({ state: 'failed', error: { code: 'FETCH_FAILED', message: 'network down' } })),
      mergeRef,
    });

    expect(result).toEqual({ kind: 'failed', operationId: 'git_fetch_one', message: 'network down' });
    expect(mergeRef).not.toHaveBeenCalled();
  });

  it('maps planning and execution failures to sync errors', async () => {
    await expect(runQuickPushSync(input, {
      plan: vi.fn(async () => {
        throw new Error('planner unavailable');
      }),
      execute: vi.fn(async () => ({ state: 'succeeded' })),
    })).rejects.toMatchObject({
      name: 'QuickPushSyncError',
      code: 'PLAN_FAILED',
    });

    await expect(runQuickPushSync(input, {
      plan: vi.fn(async () => ({ operationId: 'git_fetch_one' })),
      execute: vi.fn(async () => {
        throw new Error('executor unavailable');
      }),
    })).rejects.toMatchObject({
      code: 'EXECUTE_FAILED',
    });
  });

  it('reports a real merge conflict from the fetched tracking ref', async () => {
    const repo = createRepo();
    commitFile(repo, 'conflict.txt', 'base\n', 'base');
    runGit(repo, ['checkout', '-b', 'feature']);
    commitFile(repo, 'conflict.txt', 'theirs\n', 'theirs');
    const featureSha = runGit(repo, ['rev-parse', 'HEAD']).trim();
    runGit(repo, ['checkout', 'main']);
    commitFile(repo, 'conflict.txt', 'ours\n', 'ours');
    runGit(repo, ['update-ref', 'refs/remotes/origin/feature', featureSha]);

    const result = await runQuickPushSync({ ...input, directory: repo }, {
      plan: vi.fn(async () => ({ operationId: 'git_fetch_one' })),
      execute: vi.fn(async () => ({ state: 'succeeded' })),
    });

    expect(result).toMatchObject({
      kind: 'conflict',
      operationId: 'git_fetch_one',
      conflictFiles: ['conflict.txt'],
    });
    expect(result.headInfo).toMatch(/^MERGE_HEAD: /);
  });

  it('merges a fetched tracking ref that has no conflicts', async () => {
    const repo = createRepo();
    commitFile(repo, 'README.md', '# base\n', 'base');
    runGit(repo, ['checkout', '-b', 'feature']);
    commitFile(repo, 'feature.txt', 'feature\n', 'feature');
    const featureSha = runGit(repo, ['rev-parse', 'HEAD']).trim();
    runGit(repo, ['checkout', 'main']);
    commitFile(repo, 'main.txt', 'main\n', 'main');
    runGit(repo, ['update-ref', 'refs/remotes/origin/feature', featureSha]);

    const result = await runQuickPushSync({ ...input, directory: repo }, {
      plan: vi.fn(async () => ({ operationId: 'git_fetch_one' })),
      execute: vi.fn(async () => ({ state: 'succeeded' })),
    });

    expect(result).toEqual({ kind: 'merged', operationId: 'git_fetch_one' });
  });

  it('fails closed when conflicts cannot be checked after a failed merge', async () => {
    await expect(runQuickPushSync(input, {
      plan: vi.fn(async () => ({ operationId: 'git_fetch_one' })),
      execute: vi.fn(async () => ({ state: 'succeeded' })),
      mergeRef: vi.fn(async () => ({ success: false, exitCode: 1, message: 'merge failed' })),
      readConflictFiles: vi.fn(async () => {
        throw new Error('conflict probe unavailable');
      }),
    })).rejects.toMatchObject({
      code: 'CONFLICT_CHECK_FAILED',
    });
  });

  it('reports a merge failure without conflicts as a failed round', async () => {
    const result = await runQuickPushSync(input, {
      plan: vi.fn(async () => ({ operationId: 'git_fetch_one' })),
      execute: vi.fn(async () => ({ state: 'succeeded' })),
      mergeRef: vi.fn(async () => ({ success: false, exitCode: 128, message: 'fatal: unrelated histories' })),
      readConflictFiles: vi.fn(async () => []),
    });

    expect(result).toEqual({
      kind: 'failed',
      operationId: 'git_fetch_one',
      message: 'fatal: unrelated histories',
    });
  });
});
