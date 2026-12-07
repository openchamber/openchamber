import { beforeEach, describe, expect, test, mock } from 'bun:test';

import type {
  QuickPushAPI,
  QuickPushConflictFileDetail,
  QuickPushPreflightReadySnapshot,
  QuickPushPreflightResult,
} from '@maduoduo/shared/quick-push';
import { useGitConflictStore } from '@maduoduo/ui/stores/useGitConflictStore';
import { useGitQuickPushStore } from '@maduoduo/ui/stores/useGitQuickPushStore';
import { runGitQuickPush } from './controller';

const HEAD = 'a'.repeat(40);
const NEW_HEAD = 'b'.repeat(40);

const ready = (overrides: Partial<QuickPushPreflightReadySnapshot> = {}): QuickPushPreflightResult => ({
  kind: 'ready',
  snapshot: {
    directory: '/repo',
    branch: 'main',
    tracking: null,
    ahead: 0,
    behind: 0,
    unborn: false,
    files: [],
    operation: null,
    headInfo: '',
    conflictFiles: [],
    remotes: ['origin'],
    expectedHead: HEAD,
    ...overrides,
  },
});

const conflictResult = (files: string[]): QuickPushPreflightResult => ({
  kind: 'conflict',
  snapshot: {
    directory: '/repo',
    branch: 'main',
    tracking: null,
    ahead: 0,
    behind: 0,
    unborn: false,
    files: [],
    operation: 'merge',
    headInfo: `MERGE_HEAD: ${NEW_HEAD}`,
    conflictFiles: files,
  },
});

const blockedResult = (): QuickPushPreflightResult => ({
  kind: 'blocked',
  snapshot: {
    directory: '/repo',
    branch: 'main',
    tracking: null,
    ahead: 0,
    behind: 0,
    unborn: false,
    files: [],
    operation: 'rebase',
    headInfo: `REBASE_HEAD: ${NEW_HEAD}`,
    conflictFiles: [],
  },
});

const mergePendingResult = (): QuickPushPreflightResult => ({
  kind: 'merge-pending',
  snapshot: {
    directory: '/repo',
    branch: 'main',
    tracking: null,
    ahead: 0,
    behind: 0,
    unborn: false,
    files: [],
    operation: 'merge',
    headInfo: `MERGE_HEAD: ${NEW_HEAD}`,
    conflictFiles: [],
  },
});

const conflictDetail = (): QuickPushConflictFileDetail => ({
  path: 'conflict.txt',
  isBinary: false,
  resultText: '',
  previewText: '',
  baseText: '',
  oursText: '',
  theirsText: '',
  baseExists: false,
  oursExists: false,
  theirsExists: false,
  hasUnmergedStages: false,
  blocks: [],
});

const createApi = (overrides: Partial<QuickPushAPI> = {}): QuickPushAPI => ({
  preflight: mock(async () => ready()),
  planCommit: mock(async () => ({ files: [], subject: '' })),
  planPushTarget: mock(async () => ({ remote: 'origin', branch: 'main' })),
  commit: mock(async () => ({ commit: NEW_HEAD, branch: 'main', summary: { changes: 1, insertions: 1, deletions: 0 } })),
  sync: mock(async () => ({ kind: 'merged' as const, operationId: 'git_fetch' })),
  publish: mock(async () => ({ state: 'succeeded' as const, operationId: 'git_push' })),
  getConflictState: mock(async () => ({
    operation: 'merge' as const, sourceBranch: 'feature', targetBranch: 'main', headInfo: `MERGE_HEAD: ${NEW_HEAD}`, files: [],
  })),
  getConflictFile: mock(async () => conflictDetail()),
  resolveConflict: mock(async () => {}),
  revertConflict: mock(async () => {}),
  ...overrides,
});

const deps = (api: QuickPushAPI) => ({
  api,
  git: { continueMerge: async () => ({ success: true, conflict: false }) },
  resolveModel: () => ({ providerId: 'provider_one', modelId: 'model_one' }),
});

const taskOf = (sessionId: string) => useGitQuickPushStore.getState().tasks[sessionId];

beforeEach(() => {
  useGitQuickPushStore.setState({ tasks: {}, records: {} });
  useGitConflictStore.setState({ open: false, activeDirectory: null, sessions: {} });
});

describe('quick push controller', () => {
  test('stops on a real conflict before any AI or commit step', async () => {
    const api = createApi({ preflight: async () => conflictResult(['conflict.txt']) });

    const task = await runGitQuickPush({ directory: '/repo', sessionId: 's1' }, deps(api));

    expect(task?.stage).toBe('conflict');
    expect(task?.conflictCount).toBe(1);
    expect(api.planCommit).not.toHaveBeenCalled();
    expect(useGitConflictStore.getState().open).toBe(true);
  });

  test('blocks when an unfinished rebase is in progress', async () => {
    const api = createApi({ preflight: async () => blockedResult() });

    const task = await runGitQuickPush({ directory: '/repo', sessionId: 's1' }, deps(api));

    expect(task?.stage).toBe('blocked');
    expect(task?.statusKey).toBe('gitView.quickPush.status.operationInProgressRebase');
    expect(api.planCommit).not.toHaveBeenCalled();
  });

  test('ends in noop when the plan is empty and there is nothing to push', async () => {
    let call = 0;
    const api = createApi({
      preflight: async () => {
        call += 1;
        return call === 1
          ? ready({ files: [{ path: 'a.ts', index: ' ', workingDir: 'M' }] })
          : ready({ ahead: 0 });
      },
    });

    const task = await runGitQuickPush({ directory: '/repo', sessionId: 's1' }, deps(api));

    expect(task?.stage).toBe('noop');
    expect(task?.steps).toEqual([
      { key: 'check', status: 'done' },
      { key: 'commit', status: 'skipped' },
      { key: 'sync', status: 'skipped' },
      { key: 'push', status: 'skipped' },
    ]);
    expect(api.commit).not.toHaveBeenCalled();
    expect(api.publish).not.toHaveBeenCalled();
  });

  test('commits, syncs and publishes with the post-commit authoritative HEAD', async () => {
    let call = 0;
    const commitInputs: Parameters<QuickPushAPI['commit']>[0][] = [];
    const syncInputs: Parameters<QuickPushAPI['sync']>[0][] = [];
    const publishInputs: Parameters<QuickPushAPI['publish']>[0][] = [];
    const api = createApi({
      preflight: async () => {
        call += 1;
        return call === 1
          ? ready({ tracking: 'origin/main', files: [{ path: 'a.ts', index: ' ', workingDir: 'M' }] })
          : ready({ tracking: 'origin/main', ahead: 1, expectedHead: NEW_HEAD });
      },
      planCommit: async () => ({ files: ['a.ts'], subject: 'feat: a' }),
      commit: async (input) => {
        commitInputs.push(input);
        return { commit: NEW_HEAD, branch: 'main', summary: { changes: 1, insertions: 1, deletions: 0 } };
      },
      sync: async (input) => {
        syncInputs.push(input);
        return { kind: 'merged', operationId: 'git_fetch' };
      },
      publish: async (input) => {
        publishInputs.push(input);
        return { state: 'succeeded', operationId: 'git_push' };
      },
    });

    const task = await runGitQuickPush({ directory: '/repo', sessionId: 's1' }, deps(api));

    expect(task?.stage).toBe('success');
    expect(task?.statusKey).toBe('gitView.quickPush.status.committedAndPushed');
    expect(commitInputs).toHaveLength(1);
    expect(commitInputs[0].directory).toBe('/repo');
    expect(commitInputs[0].subject).toBe('feat: a');
    expect(commitInputs[0].files).toEqual(['a.ts']);
    expect(commitInputs[0].expectedHead).toBe(HEAD);
    expect(syncInputs[0].localBranch).toBe('main');
    expect(syncInputs[0].remoteBranch).toBe('main');
    expect(syncInputs[0].remoteName).toBe('origin');
    expect(publishInputs[0].expectedHead).toBe(NEW_HEAD);
    expect(publishInputs[0].target).toEqual({ remote: 'origin', branch: 'main' });
    expect(task?.steps.map((step) => step.status)).toEqual(['done', 'done', 'done', 'done']);
  });

  test('returns the existing task instead of starting a second round', async () => {
    const existing = {
      id: 's1:1', sessionId: 's1', directory: '/repo', repoUrl: '', branch: 'main',
      stage: 'checking' as const, statusKey: 'gitView.quickPush.status.checking' as const,
      steps: [], conflictCount: 0, error: null, updatedAt: 1,
    };
    useGitQuickPushStore.setState({ tasks: { s1: existing } });
    const api = createApi();

    const task = await runGitQuickPush({ directory: '/repo', sessionId: 's1' }, deps(api));

    expect(task).toBe(existing);
    expect(api.preflight).not.toHaveBeenCalled();
  });

  test('enters reconciling when the planned publish is partial', async () => {
    let call = 0;
    const api = createApi({
      preflight: async () => {
        call += 1;
        return call === 1
          ? ready({ tracking: 'origin/main', files: [{ path: 'a.ts', index: ' ', workingDir: 'M' }] })
          : ready({ tracking: 'origin/main', ahead: 1, expectedHead: NEW_HEAD });
      },
      planCommit: async () => ({ files: ['a.ts'], subject: 'feat: a' }),
      publish: async () => ({ state: 'partial', operationId: 'git_push', error: { code: 'UPSTREAM_FAILED', message: 'upstream' } }),
    });

    const task = await runGitQuickPush({ directory: '/repo', sessionId: 's1' }, deps(api));

    expect(task?.stage).toBe('reconciling');
    expect(task?.statusKey).toBe('gitView.quickPush.status.reconciling');
    expect(task?.error).toBe('upstream');
  });

  test('maps an AI commit-plan failure to the localized action failure', async () => {
    const api = createApi({
      preflight: async () => ready({ files: [{ path: 'a.ts', index: ' ', workingDir: 'M' }] }),
      planCommit: async () => {
        throw Object.assign(new Error('model down'), { code: 'AI_COMMIT_PLAN_FAILED' });
      },
    });

    const task = await runGitQuickPush({ directory: '/repo', sessionId: 's1' }, deps(api));

    expect(task?.stage).toBe('failed');
    expect(task?.errorKey).toBe('gitView.quickPush.error.aiCommitFailed');
    expect(task?.error).toBeNull();
  });

  test('finishes a resolved merge and then rechecks for conflicts', async () => {
    let call = 0;
    const api = createApi({
      preflight: async () => {
        call += 1;
        return call === 1 ? mergePendingResult() : conflictResult(['conflict.txt']);
      },
    });

    const task = await runGitQuickPush({ directory: '/repo', sessionId: 's1' }, deps(api));

    expect(task?.stage).toBe('conflict');
    expect(api.planCommit).not.toHaveBeenCalled();
  });

  test('enters reconciling when the sync fetch result is unknown', async () => {
    let call = 0;
    const api = createApi({
      preflight: async () => {
        call += 1;
        return ready({ tracking: 'origin/main' });
      },
      sync: async () => ({ kind: 'reconcile', state: 'outcome-unknown', operationId: 'git_fetch' }),
    });

    const task = await runGitQuickPush({ directory: '/repo', sessionId: 's1' }, deps(api));

    expect(task?.stage).toBe('reconciling');
    expect(taskOf('s1')?.stage).toBe('reconciling');
    expect(api.publish).not.toHaveBeenCalled();
  });
});
