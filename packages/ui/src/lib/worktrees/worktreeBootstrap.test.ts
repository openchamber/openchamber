import { beforeEach, describe, expect, jest, mock, test } from 'bun:test';
import type { GitWorktreeBootstrapStatus } from '@/lib/api/types';

const bootstrapStatusCalls: string[] = [];
let bootstrapStatusResult: GitWorktreeBootstrapStatus = {
  status: 'ready',
  error: null,
  updatedAt: 1,
};
let getBootstrapStatus = (): Promise<GitWorktreeBootstrapStatus> => Promise.resolve(bootstrapStatusResult);
const toastErrors: Array<{ title: string; description?: string }> = [];

mock.module('@/components/ui', () => ({
  toast: {
    error: (title: string, options?: { description?: string }) => {
      toastErrors.push({ title, description: options?.description });
    },
  },
}));

mock.module('@/lib/i18n', () => ({
  formatMessage: (_dictionary: Record<string, string>, key: string) => key,
  useI18nStore: {
    getState: () => ({ dictionary: {} }),
  },
}));

mock.module('@/contexts/runtimeAPIRegistry', () => ({
  getRegisteredRuntimeAPIs: () => ({
    git: {
      worktree: {
        bootstrapStatus: (directory: string) => {
          bootstrapStatusCalls.push(directory);
          return getBootstrapStatus();
        },
      },
    },
  }),
}));

mock.module('@/lib/gitApiHttp', () => ({
  getGitWorktreeBootstrapStatus: (directory: string) => {
    bootstrapStatusCalls.push(directory);
    return getBootstrapStatus();
  },
}));

const {
  adoptFailedWorktreeBootstrap,
  clearWorktreeBootstrapState,
  getWorktreeBootstrapState,
  markWorktreeBootstrapPending,
  setWorktreeBootstrapState,
  startWorktreeBootstrapWatcher,
  subscribeWorktreeBootstrapState,
  waitForWorktreeBootstrap,
  waitForWorktreeGitReady,
} = await import('./worktreeBootstrap');

const waitFor = async (predicate: () => boolean): Promise<void> => {
  for (let attempt = 0; attempt < 20; attempt += 1) {
    if (predicate()) return;
    await new Promise((resolve) => setTimeout(resolve, 0));
  }
  throw new Error('Timed out waiting for condition');
};

describe('worktreeBootstrap.waitForWorktreeBootstrap', () => {
  beforeEach(() => {
    bootstrapStatusCalls.length = 0;
    toastErrors.length = 0;
    bootstrapStatusResult = { status: 'ready', error: null, updatedAt: 1 };
    getBootstrapStatus = () => Promise.resolve(bootstrapStatusResult);
    clearWorktreeBootstrapState('/repo');
    clearWorktreeBootstrapState('/repo-wt');
  });

  test('does not poll directories that were not marked pending', async () => {
    await waitForWorktreeBootstrap('/repo');

    expect(bootstrapStatusCalls).toEqual([]);
  });

  test('polls when the directory was explicitly marked pending', async () => {
    markWorktreeBootstrapPending('/repo-wt');

    await waitForWorktreeBootstrap('/repo-wt');

    expect(bootstrapStatusCalls).toEqual(['/repo-wt']);
  });

  test('git-ready wait does not wait for setup-ready', async () => {
    setWorktreeBootstrapState('/repo-wt', {
      status: 'pending',
      phase: 'git-ready',
      error: null,
      updatedAt: 1,
    });

    await waitForWorktreeGitReady('/repo-wt');

    expect(bootstrapStatusCalls).toEqual([]);
  });

  test('git-ready wait remains compatible with ready responses that omit phase', async () => {
    markWorktreeBootstrapPending('/repo-wt');

    await waitForWorktreeGitReady('/repo-wt');

    expect(bootstrapStatusCalls).toEqual(['/repo-wt']);
    expect(getWorktreeBootstrapState('/repo-wt')).toEqual(bootstrapStatusResult);
  });

  test('dedupes concurrent waiters for the same phase', async () => {
    let resolveStatus!: (status: GitWorktreeBootstrapStatus) => void;
    getBootstrapStatus = () => new Promise((resolve) => {
      resolveStatus = resolve;
    });
    markWorktreeBootstrapPending('/repo-wt');

    const first = waitForWorktreeGitReady('/repo-wt');
    const second = waitForWorktreeGitReady('/repo-wt');
    await waitFor(() => bootstrapStatusCalls.length === 1);
    resolveStatus({ status: 'pending', phase: 'git-ready', error: null, updatedAt: 2 });

    await Promise.all([first, second]);
    expect(bootstrapStatusCalls).toEqual(['/repo-wt']);
  });

  test('does not let a cleared waiter restore stale state or remove a replacement waiter', async () => {
    const statusResolvers: Array<(status: GitWorktreeBootstrapStatus) => void> = [];
    getBootstrapStatus = () => new Promise((resolve) => {
      statusResolvers.push(resolve);
    });
    markWorktreeBootstrapPending('/repo-wt');

    const staleWaiter = waitForWorktreeGitReady('/repo-wt');
    await waitFor(() => statusResolvers.length === 1);
    clearWorktreeBootstrapState('/repo-wt');
    markWorktreeBootstrapPending('/repo-wt');
    const replacementWaiter = waitForWorktreeGitReady('/repo-wt');
    await waitFor(() => statusResolvers.length === 2);

    statusResolvers[0]({ status: 'pending', phase: 'git-ready', error: null, updatedAt: 2 });
    await expect(staleWaiter).rejects.toThrow('cancelled');
    expect(getWorktreeBootstrapState('/repo-wt')?.phase).toBe('directory-created');

    statusResolvers[1]({ status: 'pending', phase: 'git-ready', error: null, updatedAt: 3 });
    await replacementWaiter;
    expect(getWorktreeBootstrapState('/repo-wt')?.phase).toBe('git-ready');
    expect(bootstrapStatusCalls).toEqual(['/repo-wt', '/repo-wt']);
  });

  test('does not regress a newer phase when concurrent polls resolve out of order', async () => {
    jest.useFakeTimers();
    try {
      const statusResolvers: Array<(status: GitWorktreeBootstrapStatus) => void> = [];
      getBootstrapStatus = () => new Promise((resolve) => {
        statusResolvers.push(resolve);
      });
      markWorktreeBootstrapPending('/repo-wt');

      startWorktreeBootstrapWatcher('/repo-wt', { pollIntervalMs: 1000 });
      expect(statusResolvers).toHaveLength(1);
      const gitReadyWaiter = waitForWorktreeGitReady('/repo-wt');
      expect(statusResolvers).toHaveLength(2);

      statusResolvers[1]({ status: 'pending', phase: 'git-ready', error: null, updatedAt: 3 });
      await gitReadyWaiter;
      statusResolvers[0]({ status: 'pending', phase: 'directory-created', error: null, updatedAt: 2 });
      // Drain the status wrapper and the background poll before reading state.
      for (let step = 0; step < 10; step += 1) await Promise.resolve();

      expect(getWorktreeBootstrapState('/repo-wt')?.phase).toBe('git-ready');
    } finally {
      clearWorktreeBootstrapState('/repo-wt');
      jest.useRealTimers();
    }
  });

  test('full bootstrap wait continues through git-ready until setup-ready', async () => {
    setWorktreeBootstrapState('/repo-wt', {
      status: 'pending',
      phase: 'git-ready',
      error: null,
      updatedAt: 1,
    });
    bootstrapStatusResult = {
      status: 'ready',
      phase: 'setup-ready',
      error: null,
      updatedAt: 2,
    };

    await waitForWorktreeBootstrap('/repo-wt');

    expect(bootstrapStatusCalls).toEqual(['/repo-wt']);
  });

  test('background watcher polls pending worktrees without blocking', async () => {
    markWorktreeBootstrapPending('/repo-wt');
    const readyStatuses: Array<{ status: 'pending' | 'ready' | 'failed'; error: string | null; updatedAt: number }> = [];

    startWorktreeBootstrapWatcher('/repo-wt', {
      pollIntervalMs: 0,
      onReady: (status) => readyStatuses.push(status),
    });

    await waitFor(() => readyStatuses.length === 1);
    expect(bootstrapStatusCalls).toEqual(['/repo-wt']);
    expect(readyStatuses.map((status) => status.status)).toEqual(['ready']);
    expect(toastErrors).toEqual([]);
  });

  test('background watcher shows a toast when bootstrap fails', async () => {
    bootstrapStatusResult = { status: 'failed', error: 'setup failed', updatedAt: 2 };
    markWorktreeBootstrapPending('/repo-wt');

    startWorktreeBootstrapWatcher('/repo-wt', { pollIntervalMs: 0 });

    await waitFor(() => toastErrors.length === 1);
    expect(toastErrors).toEqual([{ title: 'worktree.bootstrap.toast.failed', description: 'setup failed' }]);
  });

  // The server rolled back the checkout before the first poll and still reports
  // that attempt's failure: the watcher and the waiter end failed, never ready.
  test('a creation that failed before the first poll fails the watcher and the waiter', async () => {
    const rolledBack: GitWorktreeBootstrapStatus = {
      status: 'failed',
      phase: 'directory-created',
      error: 'Worktree creation failed. Inspect the checkout and repair it before use.',
      errorCode: 'UNKNOWN',
      updatedAt: 2,
    };
    bootstrapStatusResult = rolledBack;
    markWorktreeBootstrapPending('/repo-wt');
    const failedStatuses: GitWorktreeBootstrapStatus[] = [];
    const readyStatuses: GitWorktreeBootstrapStatus[] = [];

    const waiter = waitForWorktreeBootstrap('/repo-wt');
    startWorktreeBootstrapWatcher('/repo-wt', {
      pollIntervalMs: 0,
      onFailed: (status) => failedStatuses.push(status),
      onReady: (status) => readyStatuses.push(status),
    });

    await expect(waiter).rejects.toThrow(rolledBack.error ?? '');
    await waitFor(() => failedStatuses.length === 1);
    expect(failedStatuses).toEqual([rolledBack]);
    expect(readyStatuses).toEqual([]);
    expect(getWorktreeBootstrapState('/repo-wt')).toEqual(rolledBack);
    expect(toastErrors).toEqual([{ title: 'worktree.bootstrap.toast.failed', description: rolledBack.error ?? '' }]);
    await expect(waitForWorktreeGitReady('/repo-wt')).rejects.toThrow(rolledBack.error ?? '');
  });

  for (const [code, status, description] of [
    ['GIT_LFS_CLIENT_MISSING', 'client-missing', 'worktree.bootstrap.toast.lfsClientMissing'],
    ['CHECKOUT_TOO_LARGE', 'invalid', 'worktree.bootstrap.toast.repositoryTooManyFiles'],
  ] as const) test(`background watcher uses actionable copy for a structured ${code} hydration failure`, async () => {
    bootstrapStatusResult = {
      status: 'failed', error: 'generic server text', errorCode: code, updatedAt: 2,
      hydration: {
        status, submodules: [],
        lfs: [{ path: '.', status, error: { code, message: 'generic server text' } }],
      },
    };
    markWorktreeBootstrapPending('/repo-wt');

    startWorktreeBootstrapWatcher('/repo-wt', { pollIntervalMs: 0 });

    await waitFor(() => toastErrors.length === 1);
    expect(getWorktreeBootstrapState('/repo-wt')).toEqual(bootstrapStatusResult);
    expect(toastErrors).toEqual([{ title: 'worktree.bootstrap.toast.failed', description }]);
  });

  test('background watcher names a branch name conflict in the UI language, not the server sentence', async () => {
    bootstrapStatusResult = {
      status: 'failed', phase: 'directory-created', error: 'server sentence',
      errorCode: 'BRANCH_NAME_CONFLICT', updatedAt: 2,
    };
    markWorktreeBootstrapPending('/repo-wt');

    startWorktreeBootstrapWatcher('/repo-wt', { pollIntervalMs: 0 });

    await waitFor(() => toastErrors.length === 1);
    expect(toastErrors).toEqual([{
      title: 'worktree.bootstrap.toast.failed',
      description: 'worktree.bootstrap.toast.branchNameConflict',
    }]);
  });

  test('background watcher marks failed and toasts when the checkout times out', async () => {
    bootstrapStatusResult = { status: 'pending', error: null, updatedAt: 2 };
    markWorktreeBootstrapPending('/repo-wt');
    const failedStatuses: Array<{ status: 'pending' | 'ready' | 'failed'; error: string | null; updatedAt: number }> = [];

    startWorktreeBootstrapWatcher('/repo-wt', {
      checkoutTimeoutMs: 0,
      pollIntervalMs: 0,
      onFailed: (status) => failedStatuses.push(status),
    });

    await waitFor(() => toastErrors.length === 1);
    expect(getWorktreeBootstrapState('/repo-wt')?.status).toBe('failed');
    expect(failedStatuses.map((status) => status.status)).toEqual(['failed']);
    expect(toastErrors).toEqual([{
      title: 'worktree.bootstrap.toast.failed',
      description: 'worktree.bootstrap.toast.timeoutDescription',
    }]);
  });

  test('background watcher keeps waiting for setup commands past the checkout deadline', async () => {
    const setupRunning: GitWorktreeBootstrapStatus = { status: 'pending', phase: 'git-ready', error: null, updatedAt: 2 };
    const responses: GitWorktreeBootstrapStatus[] = [
      setupRunning,
      setupRunning,
      { status: 'ready', phase: 'setup-ready', error: null, updatedAt: 3 },
    ];
    getBootstrapStatus = () => Promise.resolve(responses.shift() ?? setupRunning);
    setWorktreeBootstrapState('/repo-wt', setupRunning);
    const readyStatuses: GitWorktreeBootstrapStatus[] = [];

    startWorktreeBootstrapWatcher('/repo-wt', {
      checkoutTimeoutMs: 0,
      pollIntervalMs: 0,
      onReady: (status) => readyStatuses.push(status),
    });

    await waitFor(() => readyStatuses.length === 1);
    expect(bootstrapStatusCalls).toEqual(['/repo-wt', '/repo-wt', '/repo-wt']);
    expect(getWorktreeBootstrapState('/repo-wt')?.status).toBe('ready');
    expect(toastErrors).toEqual([]);
  });

  test('background watcher is deduped per directory', async () => {
    bootstrapStatusResult = { status: 'pending', error: null, updatedAt: 2 };
    markWorktreeBootstrapPending('/repo-wt');

    startWorktreeBootstrapWatcher('/repo-wt', { pollIntervalMs: 1000 });
    startWorktreeBootstrapWatcher('/repo-wt', { pollIntervalMs: 1000 });

    await waitFor(() => bootstrapStatusCalls.length === 1);
    expect(bootstrapStatusCalls).toEqual(['/repo-wt']);
    clearWorktreeBootstrapState('/repo-wt');
  });

  test('re-checks fresh server status when a cached failure has recovered on the server', async () => {
    setWorktreeBootstrapState('/repo-wt', {
      status: 'failed',
      phase: 'directory-created',
      error: 'Worktree files could not be downloaded from the partial-clone source',
      errorCode: 'TRANSPORT_FAILED',
      updatedAt: 1,
    });
    bootstrapStatusResult = {
      status: 'ready',
      phase: 'setup-ready',
      error: null,
      updatedAt: 2,
    };

    await waitForWorktreeBootstrap('/repo-wt');

    expect(bootstrapStatusCalls).toEqual(['/repo-wt']);
    expect(getWorktreeBootstrapState('/repo-wt')).toEqual(bootstrapStatusResult);
  });

  test('adoptFailedWorktreeBootstrap re-checks a cached failure and clears it once the server reports ready', async () => {
    setWorktreeBootstrapState('/repo-wt', {
      status: 'failed',
      phase: 'directory-created',
      error: 'Worktree files could not be downloaded from the partial-clone source',
      errorCode: 'TRANSPORT_FAILED',
      updatedAt: 1,
    });
    bootstrapStatusResult = {
      status: 'ready',
      phase: 'setup-ready',
      error: null,
      updatedAt: 2,
    };

    const stillFailed = await adoptFailedWorktreeBootstrap('/repo-wt', () => true);

    expect(stillFailed).toBe(false);
    expect(bootstrapStatusCalls).toEqual(['/repo-wt']);
    expect(getWorktreeBootstrapState('/repo-wt')).toEqual(bootstrapStatusResult);
    expect(toastErrors).toEqual([]);
  });

  test('adoptFailedWorktreeBootstrap keeps a cached failure without duplicating toasts when the server still reports failed', async () => {
    const failed: GitWorktreeBootstrapStatus = {
      status: 'failed',
      phase: 'directory-created',
      error: 'Worktree files could not be downloaded from the partial-clone source',
      errorCode: 'TRANSPORT_FAILED',
      updatedAt: 1,
    };
    setWorktreeBootstrapState('/repo-wt', failed);
    bootstrapStatusResult = failed;

    const stillFailed = await adoptFailedWorktreeBootstrap('/repo-wt', () => true);

    expect(stillFailed).toBe(true);
    expect(bootstrapStatusCalls).toEqual(['/repo-wt']);
    expect(toastErrors).toEqual([]);
  });

  test('first-time adoption after reload tracks lifecycle version so subsequent server recovery clears failure and resolves waits', async () => {
    const failed: GitWorktreeBootstrapStatus = {
      status: 'failed',
      phase: 'directory-created',
      error: 'Worktree files could not be downloaded from the partial-clone source',
      errorCode: 'TRANSPORT_FAILED',
      updatedAt: 1,
    };
    const ready: GitWorktreeBootstrapStatus = {
      status: 'ready',
      phase: 'setup-ready',
      error: null,
      updatedAt: 2,
    };

    // Simulate reload: no prior state or lifecycle version in memory.
    bootstrapStatusResult = failed;
    expect(await adoptFailedWorktreeBootstrap('/repo-wt', () => true)).toBe(true);
    expect(getWorktreeBootstrapState('/repo-wt')).toEqual(failed);

    // Server recovers the worktree; waitForWorktreeBootstrap must resolve (not throw cancelled)
    // and adoptFailedWorktreeBootstrap must clear the cached failure.
    bootstrapStatusResult = ready;
    await waitForWorktreeBootstrap('/repo-wt');
    expect(getWorktreeBootstrapState('/repo-wt')).toEqual(ready);

    // Also test direct second adoptFailedWorktreeBootstrap after reload adoption -> server ready.
    clearWorktreeBootstrapState('/repo-wt');
    bootstrapStatusResult = failed;
    expect(await adoptFailedWorktreeBootstrap('/repo-wt', () => true)).toBe(true);
    bootstrapStatusResult = ready;
    expect(await adoptFailedWorktreeBootstrap('/repo-wt', () => true)).toBe(false);
    expect(getWorktreeBootstrapState('/repo-wt')).toEqual(ready);
  });

  test('a slow failed answer cannot replace the ready state a faster request already stored', async () => {
    const failed: GitWorktreeBootstrapStatus = { status: 'failed', phase: 'directory-created', error: 'Download failed', updatedAt: 1 };
    const ready: GitWorktreeBootstrapStatus = { status: 'ready', phase: 'setup-ready', error: null, updatedAt: 2 };
    setWorktreeBootstrapState('/repo-wt', failed);
    let answerSlowly: (status: GitWorktreeBootstrapStatus) => void = () => {};
    getBootstrapStatus = () => new Promise((resolve) => { answerSlowly = resolve; });
    const slow = waitForWorktreeBootstrap('/repo-wt');
    getBootstrapStatus = () => Promise.resolve(ready);
    await waitForWorktreeBootstrap('/repo-wt');

    answerSlowly(failed);
    await slow;

    expect(getWorktreeBootstrapState('/repo-wt')).toEqual(ready);
  });
});

describe('worktreeBootstrap subscription', () => {
  beforeEach(() => {
    clearWorktreeBootstrapState('/repo-wt');
  });

  test('notifies subscribers as a directory enters and leaves bootstrap', () => {
    const pendingSnapshots: boolean[] = [];
    const unsubscribe = subscribeWorktreeBootstrapState(() => {
      pendingSnapshots.push(getWorktreeBootstrapState('/repo-wt')?.status === 'pending');
    });

    try {
      markWorktreeBootstrapPending('/repo-wt');
      setWorktreeBootstrapState('/repo-wt', { status: 'ready', error: null, updatedAt: 2 });
      clearWorktreeBootstrapState('/repo-wt');
    } finally {
      unsubscribe();
    }

    expect(pendingSnapshots).toEqual([true, false, false]);
  });

  test('stops notifying after unsubscribe', () => {
    let notifications = 0;
    const unsubscribe = subscribeWorktreeBootstrapState(() => {
      notifications += 1;
    });

    markWorktreeBootstrapPending('/repo-wt');
    unsubscribe();
    clearWorktreeBootstrapState('/repo-wt');

    expect(notifications).toBe(1);
  });
});
