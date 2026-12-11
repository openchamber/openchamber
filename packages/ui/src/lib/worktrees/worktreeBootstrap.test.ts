import { beforeEach, describe, expect, jest, mock, setSystemTime, test } from 'bun:test';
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

// Under fake timers: runs `count` sleeps of a background watcher, each followed
// by the promise work it starts.
const turns = async (count: number, ms: number): Promise<void> => {
  for (let turn = 0; turn < count; turn += 1) {
    jest.advanceTimersByTime(ms);
    for (let step = 0; step < 10; step += 1) await Promise.resolve();
  }
};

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

  // A wait for the checkout or its setup belongs to the server visit it
  // started in. When a poll answers after a switch, also one away and back, its
  // answer is not kept, no further poll is sent and the wait ends as cancelled.
  // Back on the first server a new wait polls on its own instead of joining the
  // old one; the other server knows nothing of the worktree and waits for none.
  for (const [phase, wait] of [['the checkout', waitForWorktreeGitReady], ['setup', waitForWorktreeBootstrap]] as const) for (const route of ['to another server', 'away and back'] as const) {
    test(`a poll for ${phase} that answers after a switch ${route} is not kept and sends no further poll`, async () => {
      const { getRuntimeKey, switchRuntimeEndpoint } = await import('@/lib/runtime-switch');
      const homeKey = getRuntimeKey();
      const statusResolvers: Array<(status: GitWorktreeBootstrapStatus) => void> = [];
      getBootstrapStatus = () => new Promise((resolve) => { statusResolvers.push(resolve); });
      markWorktreeBootstrapPending('/repo-wt');
      const before = getWorktreeBootstrapState('/repo-wt');
      const waiting = wait('/repo-wt').then(() => 'ready', (error: Error) => error.message);
      await waitFor(() => statusResolvers.length === 1);
      switchRuntimeEndpoint({ apiBaseUrl: 'https://other.test', runtimeKey: 'server:other', clientToken: null });
      if (route === 'away and back') switchRuntimeEndpoint({ apiBaseUrl: '', runtimeKey: homeKey, clientToken: null });
      try {
        const next = wait('/repo-wt');
        if (route === 'away and back') await waitFor(() => statusResolvers.length === 2);
        statusResolvers[0]({ status: 'pending', phase: 'directory-created', error: null, updatedAt: 2 });
        expect(await waiting).toBe('Worktree bootstrap wait was cancelled');
        expect(getWorktreeBootstrapState('/repo-wt')).toEqual(route === 'away and back' ? before : null);
        statusResolvers[1]?.(bootstrapStatusResult);
        await next;
        expect(bootstrapStatusCalls).toEqual(route === 'away and back' ? ['/repo-wt', '/repo-wt'] : ['/repo-wt']);
      } finally {
        switchRuntimeEndpoint({ apiBaseUrl: '', runtimeKey: homeKey, clientToken: null });
      }
    });

    // The background watcher of a new worktree works for its own server. A poll
    // answered while another server is active, or failed then, stores nothing,
    // calls nothing back, shows no failure and is not repeated there; back on the
    // first server the watcher polls again and reports there. A poll answered
    // after a switch away and back is the first server's answer.
    if (phase === 'setup') for (const outcome of ['answers', 'fails'] as const) test(`a background watcher whose poll ${outcome} after a switch ${route} reports only on its own server`, async () => {
      const { getRuntimeKey, switchRuntimeEndpoint } = await import('@/lib/runtime-switch');
      const homeKey = getRuntimeKey();
      const statusResolvers: Array<() => void> = [];
      const firstAnswer = (resolve: (status: GitWorktreeBootstrapStatus) => void, reject: (error: Error) => void) => (outcome === 'answers'
        ? () => resolve({ status: 'failed', error: 'setup failed on the first server', updatedAt: 2 })
        : () => reject(new Error('the relay closed')));
      getBootstrapStatus = () => new Promise((resolve, reject) => {
        statusResolvers.push(statusResolvers.length > 0 ? () => resolve(bootstrapStatusResult) : firstAnswer(resolve, reject));
      });
      const called: string[] = [];
      if (route === 'to another server') jest.useFakeTimers();
      markWorktreeBootstrapPending('/repo-wt');
      startWorktreeBootstrapWatcher('/repo-wt', { pollIntervalMs: route === 'to another server' ? 10 : 0, onFailed: () => called.push('failed'), onReady: () => called.push('ready') });
      expect(statusResolvers).toHaveLength(1);
      switchRuntimeEndpoint({ apiBaseUrl: 'https://other.test', runtimeKey: 'server:other', clientToken: null });
      if (route === 'away and back') switchRuntimeEndpoint({ apiBaseUrl: '', runtimeKey: homeKey, clientToken: null });
      try {
        statusResolvers[0]();
        if (route === 'to another server') {
          await turns(5, 10);
          expect({ called, toasts: toastErrors.length, polls: bootstrapStatusCalls.length, onOtherServer: getWorktreeBootstrapState('/repo-wt') })
            .toEqual({ called: [], toasts: 0, polls: 1, onOtherServer: null });
          switchRuntimeEndpoint({ apiBaseUrl: '', runtimeKey: homeKey, clientToken: null });
          await turns(1, 10);
          statusResolvers[1]();
          await turns(1, 0);
          expect({ called, toasts: toastErrors.length, onFirstServer: getWorktreeBootstrapState('/repo-wt') }).toEqual({ called: ['ready'], toasts: 0, onFirstServer: bootstrapStatusResult });
        } else {
          await waitFor(() => called.length > 0);
          expect({ called, toasts: toastErrors.length }).toEqual({ called: ['failed'], toasts: 1 });
        }
      } finally {
        jest.useRealTimers();
        switchRuntimeEndpoint({ apiBaseUrl: '', runtimeKey: homeKey, clientToken: null });
      }
    });
  }

  // The checkout deadline runs only while the watcher's server is active: back
  // from a long stay elsewhere, the watcher asks its server before it gives up.
  test('a background watcher back from past the checkout deadline polls its server before it gives up', async () => {
    const { getRuntimeKey, switchRuntimeEndpoint } = await import('@/lib/runtime-switch');
    const homeKey = getRuntimeKey();
    const statusResolvers: Array<(status: GitWorktreeBootstrapStatus) => void> = [];
    getBootstrapStatus = () => new Promise((resolve) => { statusResolvers.push(resolve); });
    const called: string[] = [];
    jest.useFakeTimers();
    try {
      markWorktreeBootstrapPending('/repo-wt');
      startWorktreeBootstrapWatcher('/repo-wt', { checkoutTimeoutMs: 1000, pollIntervalMs: 100, onFailed: () => called.push('failed'), onReady: () => called.push('ready') });
      switchRuntimeEndpoint({ apiBaseUrl: 'https://other.test', runtimeKey: 'server:other', clientToken: null });
      statusResolvers[0]({ status: 'pending', phase: 'directory-created', error: null, updatedAt: 2 });
      await turns(30, 100);
      switchRuntimeEndpoint({ apiBaseUrl: '', runtimeKey: homeKey, clientToken: null });
      await turns(2, 100);
      expect(statusResolvers).toHaveLength(2);
      statusResolvers[1](bootstrapStatusResult);
      await turns(1, 100);
      expect({ called, toasts: toastErrors.length }).toEqual({ called: ['ready'], toasts: 0 });
    } finally {
      jest.useRealTimers();
      switchRuntimeEndpoint({ apiBaseUrl: '', runtimeKey: homeKey, clientToken: null });
    }
  });

  for (const settles of ['on the other server', 'after the return', 'during the sleep'] as const) test(`a background watcher whose switch near the deadline lands ${settles === 'during the sleep' ? 'during its sleep' : `in a poll that settles ${settles}`} polls its server again before it gives up`, async () => {
    const { getRuntimeKey, switchRuntimeEndpoint } = await import('@/lib/runtime-switch');
    const homeKey = getRuntimeKey();
    const statusResolvers: Array<(status: GitWorktreeBootstrapStatus) => void> = [];
    getBootstrapStatus = () => new Promise((resolve) => { statusResolvers.push(resolve); });
    const called: string[] = [];
    jest.useFakeTimers();
    try {
      markWorktreeBootstrapPending('/repo-wt');
      startWorktreeBootstrapWatcher('/repo-wt', { checkoutTimeoutMs: 1000, pollIntervalMs: 100, onFailed: () => called.push('failed'), onReady: () => called.push('ready') });
      jest.advanceTimersByTime(950);
      if (settles === 'during the sleep') {
        statusResolvers[0]({ status: 'pending', phase: 'directory-created', error: null, updatedAt: 2 });
        await turns(1, 0);
      }
      switchRuntimeEndpoint({ apiBaseUrl: 'https://other.test', runtimeKey: 'server:other', clientToken: null });
      if (settles !== 'on the other server') switchRuntimeEndpoint({ apiBaseUrl: '', runtimeKey: homeKey, clientToken: null });
      jest.advanceTimersByTime(100);
      if (settles !== 'during the sleep') {
        statusResolvers[0]({ status: 'pending', phase: 'directory-created', error: null, updatedAt: 2 });
        await turns(1, 0);
      }
      switchRuntimeEndpoint({ apiBaseUrl: '', runtimeKey: homeKey, clientToken: null });
      await turns(2, 100);
      expect(statusResolvers).toHaveLength(2);
      statusResolvers[1](bootstrapStatusResult);
      await turns(1, 0);
      expect({ called, toasts: toastErrors.length }).toEqual({ called: ['ready'], toasts: 0 });
    } finally {
      jest.useRealTimers();
      switchRuntimeEndpoint({ apiBaseUrl: '', runtimeKey: homeKey, clientToken: null });
    }
  });

  // A poll can fail an instant before a switch lands, at any point before the
  // watcher handles the failure. The other server gets no failure, callback or
  // toast; the first server shows the failure, after the return at the latest.
  test('a background watcher whose poll fails just before a switch reports the failure only on its own server', async () => {
    const { getRuntimeKey, switchRuntimeEndpoint } = await import('@/lib/runtime-switch');
    const homeKey = getRuntimeKey();
    jest.useFakeTimers();
    try {
      for (let hops = 0; hops < 8; hops += 1) {
        clearWorktreeBootstrapState('/repo-wt');
        toastErrors.length = 0;
        const rejections: Array<() => void> = [];
        getBootstrapStatus = () => new Promise((_, reject) => { rejections.push(() => reject(new Error('the relay closed'))); });
        const called: string[] = [];
        markWorktreeBootstrapPending('/repo-wt');
        startWorktreeBootstrapWatcher('/repo-wt', { pollIntervalMs: 10, onFailed: () => called.push(getRuntimeKey()) });
        rejections[0]();
        for (let hop = 0; hop < hops; hop += 1) await Promise.resolve();
        const toastsBefore = toastErrors.length;
        switchRuntimeEndpoint({ apiBaseUrl: 'https://other.test', runtimeKey: 'server:other', clientToken: null });
        await turns(3, 10);
        const onOther = { toasts: toastErrors.length - toastsBefore, state: getWorktreeBootstrapState('/repo-wt') };
        switchRuntimeEndpoint({ apiBaseUrl: '', runtimeKey: homeKey, clientToken: null });
        await turns(2, 10);
        rejections[1]?.();
        await turns(1, 0);
        expect({ hops, onOther, called, toasts: toastErrors.length, onFirst: getWorktreeBootstrapState('/repo-wt')?.status })
          .toEqual({ hops, onOther: { toasts: 0, state: null }, called: [homeKey], toasts: 1, onFirst: 'failed' });
      }
    } finally {
      jest.useRealTimers();
      switchRuntimeEndpoint({ apiBaseUrl: '', runtimeKey: homeKey, clientToken: null });
    }
  });

  // A failure the watcher's poll finds, a failed request or a failed checkout
  // the server reports, ends the waits for that checkout too: a wait's later
  // reply cannot put the checkout back to pending, and the reported failure
  // keeps its details.
  for (const [failure, ends, kept] of [
    ['fails', 'Worktree bootstrap wait was cancelled', { error: 'the relay closed' }],
    ['reports a failed checkout', 'the submodule could not be fetched', { errorCode: 'SUBMODULE_SOURCE_LOCAL' }],
  ] as const) test(`a background watcher whose poll ${failure} ends a checkout wait still out`, async () => {
    const answers: Array<{ resolve: (status: GitWorktreeBootstrapStatus) => void; reject: (error: Error) => void }> = [];
    getBootstrapStatus = () => new Promise((resolve, reject) => { answers.push({ resolve, reject }); });
    markWorktreeBootstrapPending('/repo-wt');
    startWorktreeBootstrapWatcher('/repo-wt', { pollIntervalMs: 0 });
    const waiting = waitForWorktreeGitReady('/repo-wt').then(() => 'ready', (error: Error) => error.message);
    await waitFor(() => answers.length === 2);
    if (failure === 'fails') answers[0].reject(new Error('the relay closed'));
    else answers[0].resolve({ status: 'failed', error: 'the submodule could not be fetched', errorCode: 'SUBMODULE_SOURCE_LOCAL', updatedAt: 2 });
    await waitFor(() => getWorktreeBootstrapState('/repo-wt')?.status === 'failed');
    answers[1].resolve({ status: 'pending', phase: 'git-ready', error: null, updatedAt: 3 });
    expect(await waiting).toBe(ends);
    expect(getWorktreeBootstrapState('/repo-wt')).toMatchObject({ status: 'failed', ...kept });
  });

  // The same failure reaches a checkout wait that is asleep between its polls:
  // waking past its deadline, it ends with the reported error, not a timeout,
  // and the checkout keeps the reported details. A failure reported once Git
  // has populated the checkout lets a wait for the checkout finish without
  // asking the server again.
  for (const [failure, phase, ends] of [
    ['a failed checkout', undefined, 'the submodule could not be fetched'],
    ['a failure after the checkout is populated', 'git-ready', 'ready'],
  ] as const) test(`a background watcher whose poll reports ${failure} settles a checkout wait asleep past its deadline`, async () => {
    const answers: Array<(status: GitWorktreeBootstrapStatus) => void> = [];
    getBootstrapStatus = () => new Promise((resolve) => { answers.push(resolve); });
    const reported: GitWorktreeBootstrapStatus = { status: 'failed', phase, error: 'the submodule could not be fetched', errorCode: 'SUBMODULE_SOURCE_LOCAL', updatedAt: 3 };
    jest.useFakeTimers();
    try {
      markWorktreeBootstrapPending('/repo-wt');
      startWorktreeBootstrapWatcher('/repo-wt', { pollIntervalMs: 60 * 60 * 1000 });
      const waiting = waitForWorktreeGitReady('/repo-wt').then(() => 'ready', (error: Error) => error.message);
      await turns(1, 0);
      expect(answers).toHaveLength(2);
      answers[1]({ status: 'pending', phase: 'directory-created', error: null, updatedAt: 2 });
      await turns(1, 0);
      answers[0](reported);
      await turns(1, 0);
      setSystemTime(Date.now() + 6 * 60 * 1000);
      await turns(1, 300);
      expect(answers).toHaveLength(2);
      expect(await waiting).toBe(ends);
      expect(getWorktreeBootstrapState('/repo-wt')).toMatchObject({ status: 'failed', errorCode: 'SUBMODULE_SOURCE_LOCAL' });
    } finally {
      setSystemTime();
      jest.useRealTimers();
    }
  });

  test('a failed-setup check whose visit has passed asks no server', async () => {
    const { getRuntimeKey, switchRuntimeEndpoint } = await import('@/lib/runtime-switch');
    const homeKey = getRuntimeKey();
    switchRuntimeEndpoint({ apiBaseUrl: 'https://other.test', runtimeKey: 'server:other', clientToken: null });
    try {
      expect(await adoptFailedWorktreeBootstrap('/repo-wt', () => false)).toBe(false);
      expect({ polls: bootstrapStatusCalls, toasts: toastErrors }).toEqual({ polls: [], toasts: [] });
    } finally {
      switchRuntimeEndpoint({ apiBaseUrl: '', runtimeKey: homeKey, clientToken: null });
    }
  });

  test('another server does not see the bootstrap state of the first one, which keeps it', async () => {
    const { getRuntimeKey, switchRuntimeEndpoint } = await import('@/lib/runtime-switch');
    const homeKey = getRuntimeKey();
    const failed: GitWorktreeBootstrapStatus = { status: 'failed', error: 'checkout failed', updatedAt: 2 };
    setWorktreeBootstrapState('/repo-wt', failed);
    switchRuntimeEndpoint({ apiBaseUrl: 'https://other.test', runtimeKey: 'server:other', clientToken: null });
    try {
      expect(getWorktreeBootstrapState('/repo-wt')).toBeNull();
      await waitForWorktreeBootstrap('/repo-wt');
      switchRuntimeEndpoint({ apiBaseUrl: '', runtimeKey: homeKey, clientToken: null });
      expect(getWorktreeBootstrapState('/repo-wt')).toEqual(failed);
      expect(bootstrapStatusCalls).toEqual([]);
    } finally {
      switchRuntimeEndpoint({ apiBaseUrl: '', runtimeKey: homeKey, clientToken: null });
    }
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
