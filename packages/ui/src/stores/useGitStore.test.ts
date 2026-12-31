import { beforeEach, describe, expect, mock, spyOn, test } from 'bun:test';
import type { GitStatus } from '@/lib/api/types';
import { useGitStore } from './useGitStore';
import { selectNestedRepos, selectNestedReposCompleteness } from './nestedRepoDiscovery';
import type { GitDirectoriesListing } from '@/lib/gitDirectories';
import { getRuntimeKey } from '@/lib/runtime-switch';
import { getDeferredSafeStorage, getSafeStorage } from '@/stores/utils/safeStorage';
import { notifyGitStatusInvalidated } from '@/lib/gitStatusInvalidation';
import { GitRepositoryUnreadableError } from '@/lib/gitRepositoryUnreadable';
import { clearWorktreeBootstrapState, markWorktreeBootstrapPending } from '@/lib/worktrees/worktreeBootstrap';

// The real transport has no server in tests and fails as a generic error.
// Tests that exercise other failure modes swap this implementation; the
// default keeps every pre-existing expectation (generic failure → null).
const listGitDirectoriesControl: { impl: (root: string) => Promise<GitDirectoriesListing> } = {
  impl: async () => {
    throw new Error('network unavailable');
  },
};
class TestGitDirectoriesUnsupportedError extends Error {}
mock.module('@/lib/gitDirectories', () => ({
  GitDirectoriesUnsupportedError: TestGitDirectoriesUnsupportedError,
  listGitDirectories: (root: string) => listGitDirectoriesControl.impl(root),
}));

type Deferred<T> = {
  promise: Promise<T>;
  resolve: (value: T) => void;
  reject: (error: unknown) => void;
};

type GitAPI = Parameters<ReturnType<typeof useGitStore.getState>['fetchStatus']>[1];
type DirectoryGitState = NonNullable<ReturnType<ReturnType<typeof useGitStore.getState>['getDirectoryState']>>;

const createDeferred = <T>(): Deferred<T> => {
  let resolve!: (value: T) => void;
  let reject!: (error: unknown) => void;
  const promise = new Promise<T>((res, rej) => {
    resolve = res;
    reject = rej;
  });
  return { promise, resolve, reject };
};

const createStatus = (diffStats?: GitStatus['diffStats'], files: GitStatus['files'] = []): GitStatus => ({
  current: 'main',
  tracking: null,
  ahead: 0,
  behind: 0,
  files,
  isClean: files.length === 0,
  diffStats,
});

const createDirectoryState = (status: GitStatus): DirectoryGitState => ({
  isGitRepo: true,
  repoUnreadable: null,
  status,
  linesOwed: false,
  branches: null,
  log: null,
  identity: null,
  diffCache: new Map(),
  indexRevision: 0,
  lastRepoCheckAt: Date.now(),
  lastStatusFetch: 0,
  lastStatusChange: 0,
  lastLogFetch: 0,
  lastBranchesFetch: 0,
  lastIdentityFetch: 0,
  logMaxCount: 25,
  askedRemoteOnlyBranches: [],
  isLoadingStatus: false,
  isLoadingLog: false,
  isLoadingBranches: false,
  isLoadingIdentity: false,
});

const setDirectoryStatus = (status: GitStatus) => {
  useGitStore.setState({
    directories: new Map([['/repo', createDirectoryState(status)]]),
    activeDirectory: '/repo',
  });
};

const createGitApi = (getGitStatus: GitAPI['getGitStatus']): GitAPI => ({
  checkIsGitRepository: async () => true,
  getGitStatus,
  getGitBranches: async () => ({ all: [], current: 'main', branches: {} }),
  getGitLog: async () => ({ all: [], latest: null, total: 0 }),
  getCurrentGitIdentity: async () => null,
  getGitFileDiff: async (_directory, options) => ({ original: '', modified: '', path: options.path, submodule: null }),
});

describe('useGitStore', () => {
  beforeEach(() => {
    clearWorktreeBootstrapState('/repo');
    useGitStore.getState().resetForRuntimeSwitch(getRuntimeKey());
  });

  test('a light read keeps what only a full read knows about a branch without upstream', async () => {
    const full: GitStatus = { ...createStatus({ staged: {}, working: {} }), current: 'feature', ahead: 4, aheadBase: 'origin/main' };
    const light = (current: string): GitStatus => ({ ...createStatus(), current, ahead: 0, aheadBase: null });
    let answer = full;
    const git = createGitApi(async () => answer);
    const read = async (options?: { mode: 'light' }) => {
      await useGitStore.getState().fetchStatus('/repo', git, { force: true, ...options });
      return useGitStore.getState().getDirectoryState('/repo')?.status;
    };

    const fromFull = await read();
    expect(fromFull).toMatchObject({ ahead: 4, aheadBase: 'origin/main' });

    // The same branch, read light: the server reports no commits ahead because
    // it did not count them.
    answer = light('feature');
    expect(await read({ mode: 'light' })).toBe(fromFull);

    // Another branch: the count belonged to `feature`.
    answer = light('other');
    expect(await read({ mode: 'light' })).toMatchObject({ current: 'other', ahead: 0, aheadBase: null });

    // A branch with an upstream is counted in a light read too.
    answer = full;
    await read();
    answer = { ...light('feature'), tracking: 'origin/feature', ahead: 1 };
    expect(await read({ mode: 'light' })).toMatchObject({ tracking: 'origin/feature', ahead: 1, aheadBase: null });

    // A detached HEAD is called `HEAD` at every commit, so its count is never kept.
    answer = { ...full, current: 'HEAD', ahead: 2 };
    await read();
    answer = light('HEAD');
    expect(await read({ mode: 'light' })).toMatchObject({ current: 'HEAD', ahead: 0, aheadBase: null });
  });

  test('a full read that carries no line counts still updates a branch without upstream', async () => {
    const uncounted = (ahead: number): GitStatus => ({ ...createStatus(), current: 'feature', ahead, aheadBase: 'origin/main' });
    let answer = uncounted(4);
    const git = createGitApi(async () => answer);
    const read = async () => {
      await useGitStore.getState().fetchStatus('/repo', git, { force: true });
      return useGitStore.getState().getDirectoryState('/repo');
    };

    expect((await read())?.status).toMatchObject({ ahead: 4 });
    answer = uncounted(5);
    expect(await read()).toMatchObject({ status: { ahead: 5 }, linesOwed: false });
  });

  test('the first line counts of a repository read light before are no change to its files, and later counts are', async () => {
    const files: GitStatus['files'] = [{ path: 'src/a.ts', index: ' ', working_dir: 'M' }];
    const counted = (insertions: number): GitStatus => createStatus({ staged: {}, working: { 'src/a.ts': { insertions, deletions: 0 } } }, files);
    let answer = createStatus(undefined, files);
    const git = createGitApi(async () => answer);
    const read = async (options?: { mode: 'light' }) => {
      await useGitStore.getState().fetchStatus('/repo', git, { force: true, ...options });
      return useGitStore.getState().getDirectoryState('/repo');
    };
    const cached = () => useGitStore.getState().getDiff('/repo', 'src/a.ts') !== null;

    expect(await read({ mode: 'light' })).toMatchObject({ linesOwed: true });
    useGitStore.getState().setDiff('/repo', 'src/a.ts', { original: 'a\n', modified: 'b\n', submodule: null });
    const before = useGitStore.getState().getDirectoryState('/repo')?.lastStatusChange;

    answer = counted(1);
    const first = await read();
    expect(first).toMatchObject({ linesOwed: false, status: { diffStats: { working: { 'src/a.ts': { insertions: 1 } } } } });
    expect(first?.lastStatusChange).toBe(before);
    expect(cached()).toBe(true);

    answer = counted(2);
    await read();
    expect(cached()).toBe(false);
  });

  test('recheckRepository re-probes a directory whose non-repository answer is still fresh', async () => {
    let isRepository = false;
    const git: GitAPI = {
      ...createGitApi(async () => createStatus()),
      checkIsGitRepository: async () => isRepository,
    };
    await useGitStore.getState().fetchStatus('/repo', git);
    expect(useGitStore.getState().getDirectoryState('/repo')?.isGitRepo).toBe(false);

    isRepository = true;
    // An ordinary refresh trusts the cached answer for the stale window.
    await useGitStore.getState().fetchStatus('/repo', git);
    expect(useGitStore.getState().getDirectoryState('/repo')?.isGitRepo).toBe(false);

    expect(await useGitStore.getState().recheckRepository('/repo', git)).toBe(true);
    expect(useGitStore.getState().getDirectoryState('/repo')?.status?.current).toBe('main');
  });

  test('recheckRepository reports a directory that is still not a repository', async () => {
    const git: GitAPI = { ...createGitApi(async () => createStatus()), checkIsGitRepository: async () => false };
    expect(await useGitStore.getState().recheckRepository('/repo', git)).toBe(false);
    expect(useGitStore.getState().getDirectoryState('/repo')?.isGitRepo).toBe(false);
  });

  test("keeps Git's message for a directory Git could not read, and clears it once Git answers", async () => {
    const message = "fatal: detected dubious ownership in repository at '/repo'";
    let unreadable = true;
    const git: GitAPI = {
      ...createGitApi(async () => createStatus()),
      checkIsGitRepository: async () => {
        if (unreadable) throw new GitRepositoryUnreadableError(message);
        return true;
      },
    };
    await useGitStore.getState().fetchStatus('/repo', git);
    expect(useGitStore.getState().getDirectoryState('/repo')).toMatchObject({ isGitRepo: null, repoUnreadable: message, isLoadingStatus: false });

    unreadable = false;
    expect(await useGitStore.getState().recheckRepository('/repo', git)).toBe(true);
    expect(useGitStore.getState().getDirectoryState('/repo')).toMatchObject({ isGitRepo: true, repoUnreadable: null });
  });

  test('says Git could not read a repository known from a cache that has no status yet', async () => {
    useGitStore.setState({
      directories: new Map([['/repo', { ...createDirectoryState(createStatus()), status: null }]]),
      activeDirectory: '/repo',
    });
    const git = createGitApi(async () => {
      throw new GitRepositoryUnreadableError('fatal: detected dubious ownership');
    });
    await useGitStore.getState().fetchStatus('/repo', git, { force: true });
    expect(useGitStore.getState().getDirectoryState('/repo')).toMatchObject({ isGitRepo: null, repoUnreadable: 'fatal: detected dubious ownership' });
  });

  test('keeps a repository on screen through one read Git could not answer', async () => {
    setDirectoryStatus(createStatus());
    const git = createGitApi(async () => {
      throw new GitRepositoryUnreadableError('Git did not answer within 30 seconds.');
    });
    await useGitStore.getState().fetchStatus('/repo', git, { force: true });
    expect(useGitStore.getState().getDirectoryState('/repo')).toMatchObject({ isGitRepo: true, repoUnreadable: null, status: { current: 'main' } });

    // The next read in a row says what Git said instead of showing stale files.
    await useGitStore.getState().fetchStatus('/repo', git, { force: true });
    expect(useGitStore.getState().getDirectoryState('/repo')).toMatchObject({
      isGitRepo: null, repoUnreadable: 'Git did not answer within 30 seconds.', status: null,
    });
  });

  test('keeps timed-out diff requests inside the concurrency limit until they settle', async () => {
    const paths = ['one.ts', 'two.ts', 'three.ts', 'four.ts'];
    setDirectoryStatus(createStatus({ staged: {}, working: {} }, paths.map((path) => ({ path, index: ' ', working_dir: 'M' }))));
    const pending: Array<{ path: string; request: Deferred<Awaited<ReturnType<NonNullable<GitAPI['getGitFileDiff']>>>> }> = [];
    const git = createGitApi(async () => createStatus());
    git.getGitFileDiff = (_directory, { path }) => {
      const request = createDeferred<Awaited<ReturnType<NonNullable<GitAPI['getGitFileDiff']>>>>();
      pending.push({ path, request });
      return request.promise;
    };

    const prefetch = useGitStore.getState().prefetchDiffs('/repo', git, paths);
    try {
      expect(pending.length).toBe(2);
      // Exercise the real 15-second prefetch deadline. Expiring the UI wait
      // does not settle the injected transport or stop its server-side work.
      await new Promise((resolve) => setTimeout(resolve, 15_100));
      expect(pending.length).toBe(2);
      await useGitStore.getState().prefetchDiffs('/repo', git, paths);
      expect(pending.length).toBe(2);
      expect(useGitStore.getState().getDirectoryState('/repo')?.diffCache.size).toBe(0);
    } finally {
      for (const { path, request } of pending) request.resolve({ path, original: 'before', modified: 'after', submodule: null });
      await prefetch;
    }
    // Late responses were discarded, but their real completion frees capacity.
    expect(useGitStore.getState().getDirectoryState('/repo')?.diffCache.size).toBe(0);
    git.getGitFileDiff = async (_directory, { path }) => ({ path, original: 'fresh', modified: 'fresh', submodule: null });
    await useGitStore.getState().prefetchDiffs('/repo', git, paths);
    expect(useGitStore.getState().getDirectoryState('/repo')?.diffCache.size).toBe(4);
  }, 40_000);

  test('limits overlapping diff batches per directory and retains capacity across a cache reset', async () => {
    const paths = ['one.ts', 'two.ts', 'three.ts'];
    const status = createStatus({ staged: {}, working: {} }, paths.map((path) => ({ path, index: ' ', working_dir: 'M' })));
    const directories = ['/repo-a', '/repo-b', '/repo-c'];
    const populate = () => useGitStore.setState({
      directories: new Map(directories.map((directory) => [directory, createDirectoryState(status)])),
    });
    populate();
    const request = createDeferred<Awaited<ReturnType<NonNullable<GitAPI['getGitFileDiff']>>>>();
    const calls: string[] = [];
    const git = createGitApi(async () => status);
    git.getGitFileDiff = (directory) => {
      calls.push(directory);
      return request.promise;
    };
    const batches = directories.flatMap((directory) => paths.map((path) => (
      useGitStore.getState().prefetchDiffs(directory, git, [path])
    )));
    try {
      expect(calls.length).toBe(6);
      for (const directory of directories) expect(calls.filter((value) => value === directory).length).toBe(2);
      useGitStore.getState().resetForRuntimeSwitch(getRuntimeKey());
      populate();
      await Promise.all(directories.map((directory) => useGitStore.getState().prefetchDiffs(directory, git, paths)));
      expect(calls.length).toBe(6);
    } finally {
      request.resolve({ path: 'one.ts', original: '', modified: '', submodule: null });
      await Promise.all(batches);
    }
    for (const directory of directories) expect(useGitStore.getState().getDirectoryState(directory)?.diffCache.size).toBe(0);
  });

  test('repeated status refreshes for three directories share their outstanding requests', async () => {
    const status = createStatus();
    const directories = ['/status-a', '/status-b', '/status-c'];
    useGitStore.setState({ directories: new Map(directories.map((directory) => [directory, createDirectoryState(status)])) });
    const request = createDeferred<GitStatus>();
    let calls = 0;
    const git = createGitApi(async () => {
      calls += 1;
      return request.promise;
    });
    const refreshes = Array.from({ length: 20 }, () => directories.map((directory) => (
      useGitStore.getState().fetchStatus(directory, git, { silent: true })
    ))).flat();
    try {
      expect(calls).toBe(3);
    } finally {
      request.resolve(status);
      await Promise.all(refreshes);
    }
  });

  test('a duplicate diff demand does not discard the first batch or leave failure slots occupied', async () => {
    const paths = ['one.ts', 'two.ts', 'three.ts'];
    setDirectoryStatus(createStatus({ staged: {}, working: {} }, paths.map((path) => ({ path, index: ' ', working_dir: 'M' }))));
    const request = createDeferred<Awaited<ReturnType<NonNullable<GitAPI['getGitFileDiff']>>>>();
    const git = createGitApi(async () => createStatus());
    let calls = 0;
    git.getGitFileDiff = async (_directory, { path }) => {
      calls += 1;
      if (path === 'one.ts') return request.promise;
      if (path === 'two.ts') throw new Error('failed read');
      return { path, original: '', modified: 'fresh', submodule: null };
    };
    const first = useGitStore.getState().prefetchDiffs('/repo', git, paths);
    await useGitStore.getState().prefetchDiffs('/repo', git, paths);
    request.resolve({ path: 'one.ts', original: '', modified: 'fresh', submodule: null });
    await first;
    expect(calls).toBe(3);
    const cache = useGitStore.getState().getDirectoryState('/repo')?.diffCache;
    expect(cache?.has('one.ts')).toBe(true);
    expect(cache?.has('two.ts')).toBe(false);
    expect(cache?.has('three.ts')).toBe(true);
  });

  test('does not reuse an in-flight light status request for full status', async () => {
    setDirectoryStatus(createStatus());
    const requests: Deferred<GitStatus>[] = [];
    const statusCalls: Array<{ directory: string; options?: { mode?: 'light' } }> = [];
    const git = createGitApi((directory, options) => {
      statusCalls.push({ directory, options });
      const request = createDeferred<GitStatus>();
      requests.push(request);
      return request.promise;
    });

    const lightPromise = useGitStore.getState().fetchStatus('/repo', git, { mode: 'light', silent: true });
    const fullPromise = useGitStore.getState().fetchStatus('/repo', git, { silent: true });
    await Promise.resolve();

    expect(statusCalls).toEqual([
      { directory: '/repo', options: { mode: 'light' } },
      { directory: '/repo', options: undefined },
    ]);

    requests[1].resolve(createStatus({ staged: {}, working: { 'src/index.ts': { insertions: 1, deletions: 0 } } }));
    await fullPromise;
    requests[0].resolve(createStatus());
    await lightPromise;

    expect(useGitStore.getState().getDirectoryState('/repo')?.status?.diffStats).toEqual({
      staged: {},
      working: { 'src/index.ts': { insertions: 1, deletions: 0 } },
    });
  });

  test('reuses an in-flight full status request for light status', async () => {
    setDirectoryStatus(createStatus());
    const requests: Deferred<GitStatus>[] = [];
    const statusCalls: Array<{ directory: string; options?: { mode?: 'light' } }> = [];
    const git = createGitApi((directory, options) => {
      statusCalls.push({ directory, options });
      const request = createDeferred<GitStatus>();
      requests.push(request);
      return request.promise;
    });

    const fullPromise = useGitStore.getState().fetchStatus('/repo', git, { silent: true });
    const lightPromise = useGitStore.getState().fetchStatus('/repo', git, { mode: 'light', silent: true });
    await Promise.resolve();

    expect(statusCalls).toEqual([{ directory: '/repo', options: undefined }]);

    requests[0].resolve(createStatus({ staged: {}, working: { 'src/index.ts': { insertions: 1, deletions: 0 } } }));
    const [fullResult, lightResult] = await Promise.all([fullPromise, lightPromise]);
    expect(lightResult).toBe(fullResult);
  });

  test('deduplicates concurrent status requests when no mutation occurs', async () => {
    setDirectoryStatus(createStatus());
    let statusCalls = 0;
    const request = createDeferred<GitStatus>();
    const git = createGitApi(() => {
      statusCalls += 1;
      return request.promise;
    });

    const first = useGitStore.getState().fetchStatus('/repo', git, { silent: true });
    const second = useGitStore.getState().fetchStatus('/repo', git, { silent: true });
    await Promise.resolve();

    expect(statusCalls).toBe(1);

    request.resolve(createStatus());
    await Promise.all([first, second]);
    expect(statusCalls).toBe(1);
  });

  test('a refresh after a mutation does not join the pre-mutation in-flight status request', async () => {
    setDirectoryStatus(createStatus());
    const requests: Deferred<GitStatus>[] = [];
    let statusCalls = 0;
    const git = createGitApi(() => {
      statusCalls += 1;
      const request = createDeferred<GitStatus>();
      requests.push(request);
      return request.promise;
    });

    const preMutation = useGitStore.getState().fetchStatus('/repo', git, { silent: true });
    await Promise.resolve();
    expect(statusCalls).toBe(1);

    // A successful git mutation invalidates the adapter status cache, which
    // notifies the store that the in-flight request predates the mutation.
    notifyGitStatusInvalidated('/repo');

    const postMutation = useGitStore.getState().fetchStatus('/repo', git, { silent: true });
    await Promise.resolve();
    expect(statusCalls).toBe(2);

    requests[1].resolve({ ...createStatus(), current: 'feature' });
    await postMutation;
    expect(useGitStore.getState().getDirectoryState('/repo')?.status?.current).toBe('feature');

    // The late pre-mutation response cannot overwrite the newer authoritative one.
    requests[0].resolve(createStatus());
    await preMutation;
    expect(useGitStore.getState().getDirectoryState('/repo')?.status?.current).toBe('feature');
  });

  test('the newest visible status read ends the loading state when it settles, also when a silent read outdates its answer', async () => {
    setDirectoryStatus(createStatus());
    const requests: Deferred<GitStatus>[] = [];
    const git = createGitApi(() => {
      const request = createDeferred<GitStatus>();
      requests.push(request);
      return request.promise;
    });
    const directory = () => useGitStore.getState().getDirectoryState('/repo');

    const older = useGitStore.getState().fetchStatus('/repo', git, { force: true });
    const newer = useGitStore.getState().fetchStatus('/repo', git, { force: true });
    const silent = useGitStore.getState().fetchStatus('/repo', git, { silent: true, throwOnError: true, force: true });
    await Promise.resolve();
    expect(requests).toHaveLength(3);
    expect(directory()?.isLoadingStatus).toBe(true);

    // An older visible read leaves the loading state of the newer one alone.
    requests[0].resolve(createStatus());
    await older;
    expect(directory()?.isLoadingStatus).toBe(true);

    // A silent read publishes its answer but never takes the loading state.
    requests[2].resolve({ ...createStatus(), current: 'feature' });
    await silent;
    expect(directory()?.status?.current).toBe('feature');
    expect(directory()?.isLoadingStatus).toBe(true);

    requests[1].resolve(createStatus());
    await newer;
    expect(directory()?.status?.current).toBe('feature');
    expect(directory()?.isLoadingStatus).toBe(false);
  });

  test('a silent read that finds no repository leaves the loading state to the visible read still out', async () => {
    useGitStore.setState({ directories: new Map([['/repo', { ...createDirectoryState(createStatus()), isGitRepo: null }]]), activeDirectory: '/repo' });
    const probes: Deferred<boolean>[] = [];
    const git: GitAPI = { ...createGitApi(async () => createStatus()), checkIsGitRepository: () => {
      const probe = createDeferred<boolean>();
      probes.push(probe);
      return probe.promise;
    } };
    const directory = () => useGitStore.getState().getDirectoryState('/repo');

    const visible = useGitStore.getState().fetchStatus('/repo', git, { force: true });
    const silent = useGitStore.getState().fetchStatus('/repo', git, { silent: true, force: true });
    probes[1].resolve(false);
    await silent;
    expect(directory()).toMatchObject({ isGitRepo: false, isLoadingStatus: true });

    probes[0].resolve(false);
    await visible;
    expect(directory()).toMatchObject({ isGitRepo: false, isLoadingStatus: false });
  });

  test('fetchAll({ force: true }) forces a fresh status fetch past the in-flight dedup', async () => {
    setDirectoryStatus(createStatus());
    const requests: Deferred<GitStatus>[] = [];
    let statusCalls = 0;
    const statusOptions: Array<{ mode?: 'light'; fresh?: boolean } | undefined> = [];
    const git = createGitApi((_directory, options) => {
      statusCalls += 1;
      statusOptions.push(options);
      const request = createDeferred<GitStatus>();
      requests.push(request);
      return request.promise;
    });

    const inFlight = useGitStore.getState().fetchStatus('/repo', git, { silent: true });
    await Promise.resolve();
    expect(statusCalls).toBe(1);

    const all = useGitStore.getState().fetchAll('/repo', git, { force: true });
    await Promise.resolve();
    expect(statusCalls).toBe(2);
    expect(statusOptions).toEqual([undefined, { fresh: true }]);

    requests[1].resolve({ ...createStatus(), current: 'feature' });
    requests[0].resolve(createStatus());
    await Promise.allSettled([inFlight, all]);

    expect(useGitStore.getState().getDirectoryState('/repo')?.status?.current).toBe('feature');
  });

  test('does not request status while worktree bootstrap is pending', async () => {
    setDirectoryStatus(createStatus());
    let statusCalls = 0;
    const git = createGitApi(async () => {
      statusCalls += 1;
      return createStatus(undefined, [{ path: 'bootstrap.ts', index: 'D', working_dir: ' ' }]);
    });

    markWorktreeBootstrapPending('/repo');
    const changed = await useGitStore.getState().fetchStatus('/repo', git, { force: true });

    expect(changed).toBe(false);
    expect(statusCalls).toBe(0);
    expect(useGitStore.getState().getDirectoryState('/repo')?.status?.files).toEqual([]);
  });

  test('does not publish a status response after bootstrap becomes pending', async () => {
    setDirectoryStatus(createStatus());
    const request = createDeferred<GitStatus>();
    const git = createGitApi(() => request.promise);

    const loading = useGitStore.getState().fetchStatus('/repo', git, { silent: true });
    await Promise.resolve();
    markWorktreeBootstrapPending('/repo');
    request.resolve(createStatus(undefined, [{ path: 'bootstrap.ts', index: 'D', working_dir: ' ' }]));

    expect(await loading).toBe(false);
    expect(useGitStore.getState().getDirectoryState('/repo')?.status?.files).toEqual([]);
  });

  test('can propagate a forced status failure to a reconciliation owner', async () => {
    setDirectoryStatus(createStatus());
    const git = createGitApi(async () => {
      throw new Error('offline');
    });
    const originalConsoleError = console.error;
    console.error = () => undefined;

    try {
      await expect(useGitStore.getState().fetchStatus('/repo', git, {
        force: true,
        silent: true,
        throwOnError: true,
      })).rejects.toThrow('offline');
      expect(useGitStore.getState().getDirectoryState('/repo')?.status?.files).toEqual([]);
    } finally {
      console.error = originalConsoleError;
    }
  });

  for (const starter of ['asked for errors', 'did not']) test(`a failed status read two callers share rejects only in the one that asked for errors, when the caller that started it ${starter}`, async () => {
    setDirectoryStatus(createStatus());
    const request = createDeferred<GitStatus>();
    let statusCalls = 0;
    const git = createGitApi(() => {
      statusCalls += 1;
      return request.promise;
    });
    const logged = spyOn(console, 'error').mockImplementation(() => undefined);
    try {
      const asks = {
        strict: () => useGitStore.getState().fetchStatus('/repo', git, { silent: true, throwOnError: true }),
        background: () => useGitStore.getState().ensureAll('/repo', git),
      };
      const order = starter === 'asked for errors' ? (['strict', 'background'] as const) : (['background', 'strict'] as const);
      const settled = Promise.allSettled(order.map((name) => asks[name]()));
      request.reject(new Error('offline'));
      const results = new Map((await settled).map((result, index) => [order[index], result.status]));

      expect(statusCalls).toBe(1);
      expect(results.get('strict')).toBe('rejected');
      expect(results.get('background')).toBe('fulfilled');
    } finally {
      logged.mockRestore();
    }
  });

  test('shows the first answer of a directory although files changed while Git worked, then the newer one', async () => {
    const requests: Deferred<GitStatus>[] = [];
    const git = {
      ...createGitApi(() => {
        const request = createDeferred<GitStatus>();
        requests.push(request);
        return request.promise;
      }),
      checkIsGitRepository: async () => true,
    };
    const shown = () => useGitStore.getState().getDirectoryState('/busy');
    const untilAsked = async (count: number) => {
      for (let turn = 0; turn < 20 && requests.length < count; turn += 1) await Promise.resolve();
      expect(requests).toHaveLength(count);
    };

    const first = useGitStore.getState().fetchStatus('/busy', git, { silent: true });
    await untilAsked(1);
    notifyGitStatusInvalidated('/busy', undefined, 'files');
    const second = useGitStore.getState().fetchStatus('/busy', git, { silent: true });
    await untilAsked(2);

    requests[0].resolve({ ...createStatus(), current: 'first' });
    await first;
    expect(shown()?.status?.current).toBe('first');
    expect(shown()?.lastStatusFetch).toBe(0);

    requests[1].resolve({ ...createStatus(), current: 'second' });
    await second;
    expect(shown()?.status?.current).toBe('second');
    expect(shown()?.lastStatusFetch).toBeGreaterThan(0);
  });

  test('never shows a first answer older than a finished git action, also when files changed after it', async () => {
    const actions: Array<[string, (directory: string) => void]> = [
      ['a git command or a branch switch', (directory) => notifyGitStatusInvalidated(directory)],
      ['files, then a git command, then files', (directory) => {
        for (const change of ['files', 'git-action', 'files'] as const) notifyGitStatusInvalidated(directory, undefined, change);
      }],
    ];
    for (const [name, act] of actions) {
      const directory = `/acted/${name}`;
      const requests: Deferred<GitStatus>[] = [];
      const git = {
        ...createGitApi(() => {
          const request = createDeferred<GitStatus>();
          requests.push(request);
          return request.promise;
        }),
        checkIsGitRepository: async () => true,
      };
      const untilAsked = async (count: number) => {
        for (let turn = 0; turn < 20 && requests.length < count; turn += 1) await Promise.resolve();
        expect(requests).toHaveLength(count);
      };
      const older = useGitStore.getState().fetchStatus(directory, git, { silent: true });
      await untilAsked(1);
      act(directory);
      const newer = useGitStore.getState().fetchStatus(directory, git, { silent: true });
      await untilAsked(2);
      notifyGitStatusInvalidated(directory, undefined, 'files');

      requests[0].resolve({ ...createStatus(), current: 'before' });
      await older;
      expect(useGitStore.getState().getDirectoryState(directory)?.status ?? null).toBeNull();

      requests[1].resolve({ ...createStatus(), current: 'after' });
      await newer;
      expect(useGitStore.getState().getDirectoryState(directory)?.status?.current).toBe('after');
    }
  });

  test('an outdated first answer does not bring back a directory that is no repository any more', async () => {
    const request = createDeferred<GitStatus>();
    let isRepository = true;
    const git = { ...createGitApi(() => request.promise), checkIsGitRepository: async () => isRepository };
    const older = useGitStore.getState().fetchStatus('/gone', git, { silent: true });
    for (let turn = 0; turn < 20; turn += 1) await Promise.resolve();
    isRepository = false;
    await useGitStore.getState().recheckRepository('/gone', git);
    request.resolve(createStatus());
    await older;
    expect(useGitStore.getState().getDirectoryState('/gone')?.isGitRepo).toBe(false);
    expect(useGitStore.getState().getDirectoryState('/gone')?.status).toBe(null);
  });

  test('does not let an older status fetch undo an optimistic mutation', async () => {
    const initial = createStatus(undefined, [{ path: 'src/index.ts', index: ' ', working_dir: 'M' }]);
    setDirectoryStatus(initial);
    const request = createDeferred<GitStatus>();
    const git = createGitApi(() => request.promise);

    const loading = useGitStore.getState().fetchStatus('/repo', git, { silent: true });
    useGitStore.getState().moveStatusPathsOptimistically('/repo', ['src/index.ts'], 'stage');
    request.resolve(initial);
    await loading;

    expect(useGitStore.getState().getDirectoryState('/repo')?.status?.files).toEqual([
      { path: 'src/index.ts', index: 'M', working_dir: ' ' },
    ]);
  });

  test('rejects an old runtime completion after reset', async () => {
    setDirectoryStatus(createStatus());
    const request = createDeferred<GitStatus>();
    const git = createGitApi(() => request.promise);
    const loading = useGitStore.getState().fetchStatus('/repo', git, { silent: true });

    useGitStore.getState().resetForRuntimeSwitch('runtime-b');
    request.resolve(createStatus(undefined, [{ path: 'stale.ts', index: 'M', working_dir: ' ' }]));
    await loading;

    expect(useGitStore.getState().runtimeKey).toBe('runtime-b');
    expect(useGitStore.getState().getDirectoryState('/repo')?.status ?? null).toBe(null);
  });

  test('rejects direct diff commits captured for another runtime', () => {
    useGitStore.getState().setDiff('/repo', 'stale.ts', { original: 'a', modified: 'b', submodule: null }, 'runtime-a');
    expect(useGitStore.getState().getDiff('/repo', 'stale.ts')).toBe(null);
  });

  test('clears cached file contents when a git refresh hint invalidates diffs', () => {
    setDirectoryStatus(createStatus(
      { staged: {}, working: { 'src/index.ts': { insertions: 1, deletions: 1 } } },
      [{ path: 'src/index.ts', index: ' ', working_dir: 'M' }],
    ));
    useGitStore.getState().setDiff('/repo', 'src/index.ts', { original: 'old', modified: 'stale', submodule: null });

    useGitStore.getState().clearDiffCache('/repo');

    expect(useGitStore.getState().getDiff('/repo', 'src/index.ts')).toBe(null);
  });

  test('invalidates only the requested cached file contents', () => {
    setDirectoryStatus(createStatus(undefined, [
      { path: 'src/first.ts', index: ' ', working_dir: 'M' },
      { path: 'src/second.ts', index: ' ', working_dir: 'M' },
    ]));
    useGitStore.getState().setDiff('/repo', 'src/first.ts', { original: 'a', modified: 'b', submodule: null });
    useGitStore.getState().setDiff('/repo', 'src/second.ts', { original: 'c', modified: 'd', submodule: null });

    useGitStore.getState().clearDiffCache('/repo', ['src/first.ts']);

    expect(useGitStore.getState().getDiff('/repo', 'src/first.ts')).toBe(null);
    expect(useGitStore.getState().getDiff('/repo', 'src/second.ts')?.modified).toBe('d');
  });

  test('measures eviction from stored byte sizes instead of re-encoding cached diffs', () => {
    setDirectoryStatus(createStatus());
    const encode = spyOn(TextEncoder.prototype, 'encode');
    try {
      for (let index = 0; index < 30; index += 1) {
        useGitStore.getState().setDiff('/repo', `src/file-${index}.ts`, {
          original: 'a'.repeat(64),
          modified: 'b'.repeat(64),
          submodule: null,
        });
      }

      const encodesBeforeLimitPush = encode.mock.calls.length;
      useGitStore.getState().setDiff('/repo', 'src/file-30.ts', {
        original: 'c'.repeat(64),
        modified: 'd'.repeat(64),
        submodule: null,
      });

      // Two encodes measure the inserted diff's original and modified sides;
      // the eviction scans over the full cache must read the sizes stored at
      // insertion instead of encoding every cached entry again.
      expect(encode.mock.calls.length - encodesBeforeLimitPush).toBe(2);

      const cache = useGitStore.getState().getDirectoryState('/repo')?.diffCache;
      expect(cache?.size).toBe(30);
      expect(cache?.has('src/file-0.ts')).toBe(false);
      expect(cache?.has('src/file-30.ts')).toBe(true);
    } finally {
      encode.mockRestore();
    }
  });

  test('keeps the newest branch request when completions are reversed', async () => {
    const requests = [createDeferred<Awaited<ReturnType<GitAPI['getGitBranches']>>>(), createDeferred<Awaited<ReturnType<GitAPI['getGitBranches']>>>()];
    let index = 0;
    const git = {
      ...createGitApi(async () => createStatus()),
      getGitBranches: () => requests[index++].promise,
    };
    const first = useGitStore.getState().fetchBranches('/repo', git);
    const second = useGitStore.getState().fetchBranches('/repo', git);

    requests[1].resolve({ all: ['new'], current: 'new', branches: {} });
    await second;
    requests[0].resolve({ all: ['old'], current: 'old', branches: {} });
    await first;

    expect(useGitStore.getState().getDirectoryState('/repo')?.branches?.current).toBe('new');
  });

  test('persists local branches per directory and seeds them back after a reload', async () => {
    const runtime = getRuntimeKey();
    const storage = getDeferredSafeStorage();
    storage.setItem('oc.gitBranchCache.v2', JSON.stringify({ version: 2, legacyClaimed: true, runtimes: {} }));
    const detail = { current: false, name: '', commit: '', label: '' };
    const answers = new Map([
      ['/repo', ['main', 'feature', 'remotes/origin/main', 'remotes/origin/feature']],
      ['/other', ['trunk', 'remotes/origin/trunk']],
    ]);
    const git = {
      ...createGitApi(async () => createStatus()),
      getGitBranches: async (directory: string) => {
        const all = answers.get(directory) ?? [];
        return {
          all,
          current: all[0] ?? '',
          branches: Object.fromEntries(all.map((name) => [name, detail])),
          defaultBranches: { origin: 'main' },
        };
      },
    };

    await useGitStore.getState().fetchBranches('/repo', git);
    // The store keeps the live answer, remotes included.
    expect(useGitStore.getState().getDirectoryState('/repo')?.branches?.all).toContain('remotes/origin/main');
    const repoEntryKey = `oc.gitBranchCache.v3:${JSON.stringify([runtime, '/repo'])}`;
    const repoEntry = storage.getItem(repoEntryKey);

    // A write for another directory leaves the first directory's entry untouched.
    await useGitStore.getState().fetchBranches('/other', git);
    expect(storage.getItem(repoEntryKey)).toBe(repoEntry);
    expect(storage.getItem('oc.gitBranchCache.v2')).toBeNull();

    useGitStore.getState().resetForRuntimeSwitch(runtime);
    const seeded = useGitStore.getState().getDirectoryState('/repo');
    expect(seeded?.isGitRepo).toBe(true);
    expect(seeded?.lastBranchesFetch).toBe(0);
    expect(seeded?.branches?.all).toEqual(['main', 'feature']);
    expect(Object.keys(seeded?.branches?.branches ?? {})).toEqual(['main', 'feature']);
    expect(seeded?.branches?.current).toBe('main');
    expect(seeded?.branches?.defaultBranches).toEqual({ origin: 'main' });
    expect(useGitStore.getState().getDirectoryState('/other')?.branches?.all).toEqual(['trunk']);

    // An entry whose index write never persisted is removed on the next seed.
    const orphanKey = `oc.gitBranchCache.v3:${JSON.stringify([runtime, '/orphan'])}`;
    // Written durably, past the deferred layer, as a flushed entry would be.
    getSafeStorage().setItem(orphanKey, JSON.stringify({ all: ['main'], current: 'main', branches: {} }));
    useGitStore.getState().resetForRuntimeSwitch(runtime);
    expect(storage.getItem(orphanKey)).toBeNull();
    expect(useGitStore.getState().getDirectoryState('/orphan')).toBeNull();
    expect(storage.getItem(repoEntryKey)).toBe(repoEntry);
  });

  test('asks the remotes only for an explicit live request, and a later local refresh keeps what they reported', async () => {
    const asked: Array<string | undefined> = [];
    const git = {
      ...createGitApi(async () => createStatus()),
      getGitBranches: async (_directory: string, options?: { remote?: 'local' | 'live' }) => {
        asked.push(options?.remote);
        const detail = { current: false, name: '', commit: '', label: '' };
        const local = ['main', 'remotes/origin/main'];
        return {
          all: options?.remote === 'live' ? [...local, 'remotes/origin/teammate'] : local,
          current: 'main',
          branches: { main: detail, 'remotes/origin/main': detail },
        };
      },
    };

    await useGitStore.getState().fetchBranches('/repo', git);
    expect(useGitStore.getState().getDirectoryState('/repo')?.branches?.all).not.toContain('remotes/origin/teammate');

    await useGitStore.getState().fetchBranches('/repo', git, { remote: 'live' });
    await useGitStore.getState().fetchBranches('/repo', git);

    expect(asked).toEqual(['local', 'live', 'local']);
    expect(useGitStore.getState().getDirectoryState('/repo')?.branches?.all).toContain('remotes/origin/teammate');
  });

  test('a live answer outrun by a local refresh still adds what the remotes reported', async () => {
    const live = createDeferred<Awaited<ReturnType<GitAPI['getGitBranches']>>>();
    const git = {
      ...createGitApi(async () => createStatus()),
      getGitBranches: async (_directory: string, options?: { remote?: 'local' | 'live' }) => (
        options?.remote === 'live' ? live.promise : { all: ['main', 'created-meanwhile'], current: 'main', branches: {} }
      ),
    };

    const request = useGitStore.getState().fetchBranches('/repo', git, { remote: 'live' });
    await useGitStore.getState().fetchBranches('/repo', git);
    live.resolve({ all: ['main', 'remotes/origin/teammate'], current: 'main', branches: {} });
    await request;

    expect(useGitStore.getState().getDirectoryState('/repo')?.branches?.all).toEqual(['main', 'created-meanwhile', 'remotes/origin/teammate']);
    await useGitStore.getState().fetchBranches('/repo', git);
    expect(useGitStore.getState().getDirectoryState('/repo')?.branches?.all).toContain('remotes/origin/teammate');
  });

  test('reports a live request only while it runs', async () => {
    const live = createDeferred<Awaited<ReturnType<GitAPI['getGitBranches']>>>();
    const git = { ...createGitApi(async () => createStatus()), getGitBranches: () => live.promise };

    const request = useGitStore.getState().fetchBranches('/repo', git, { remote: 'live' });
    expect(useGitStore.getState().isAskingRemotes('/repo')).toBe(true);
    live.resolve({ all: ['main'], current: 'main', branches: {} });
    await request;

    expect(useGitStore.getState().isAskingRemotes('/repo')).toBe(false);
  });

  test('optimistically stages the named file, not its twin without the trailing space, and preserves untouched file references', () => {
    const target = { path: 'note ', index: ' ', working_dir: 'M' };
    const untouched = { path: 'note', index: ' ', working_dir: 'M' };
    const initialStatus = createStatus(undefined, [target, untouched]);
    setDirectoryStatus(initialStatus);

    const previousStatus = useGitStore.getState().moveStatusPathsOptimistically('/repo', ['note '], 'stage');
    const status = useGitStore.getState().getDirectoryState('/repo')?.status;
    const state = useGitStore.getState().getDirectoryState('/repo');

    expect(previousStatus).toBe(initialStatus);
    expect(status?.files).toEqual([
      { path: 'note ', index: 'M', working_dir: ' ' },
      untouched,
    ]);
    expect(status?.files[1]).toBe(untouched);
    expect(state?.indexRevision).toBe(1);
  });

  test('optimistically stages untracked files as added files', () => {
    setDirectoryStatus(createStatus(undefined, [
      { path: 'new-file.ts', index: '?', working_dir: '?' },
    ]));

    useGitStore.getState().moveStatusPathsOptimistically('/repo', ['new-file.ts'], 'stage');
    const status = useGitStore.getState().getDirectoryState('/repo')?.status;

    expect(status?.files).toEqual([
      { path: 'new-file.ts', index: 'A', working_dir: ' ' },
    ]);
  });

  test('optimistically unstages staged files', () => {
    setDirectoryStatus(createStatus(undefined, [
      { path: 'src/index.ts', index: 'M', working_dir: ' ' },
    ]));

    useGitStore.getState().moveStatusPathsOptimistically('/repo', ['src/index.ts'], 'unstage');
    const status = useGitStore.getState().getDirectoryState('/repo')?.status;

    expect(status?.files).toEqual([
      { path: 'src/index.ts', index: ' ', working_dir: 'M' },
    ]);
  });

  test('optimistically unstages staged added files back to untracked files', () => {
    setDirectoryStatus(createStatus(undefined, [
      { path: 'new-file.ts', index: 'A', working_dir: ' ' },
    ]));

    useGitStore.getState().moveStatusPathsOptimistically('/repo', ['new-file.ts'], 'unstage');
    const status = useGitStore.getState().getDirectoryState('/repo')?.status;

    expect(status?.files).toEqual([
      { path: 'new-file.ts', index: ' ', working_dir: '?' },
    ]);
  });

  test('keeps conflicted files unchanged during optimistic moves', () => {
    const conflicted = { path: 'conflict.ts', index: 'U', working_dir: 'U' };
    setDirectoryStatus(createStatus(undefined, [conflicted]));

    useGitStore.getState().moveStatusPathsOptimistically('/repo', ['conflict.ts'], 'stage');
    const status = useGitStore.getState().getDirectoryState('/repo')?.status;

    expect(status?.files).toEqual([conflicted]);
    expect(status?.files[0]).toBe(conflicted);
  });

  test('moves diff stats into the staged scope during optimistic staging', () => {
    setDirectoryStatus(createStatus(
      { staged: {}, working: { 'src/index.ts': { insertions: 2, deletions: 1 } } },
      [{ path: 'src/index.ts', index: ' ', working_dir: 'M' }],
    ));

    useGitStore.getState().moveStatusPathsOptimistically('/repo', ['src/index.ts'], 'stage');
    const status = useGitStore.getState().getDirectoryState('/repo')?.status;

    expect(status?.diffStats).toEqual({
      staged: { 'src/index.ts': { insertions: 2, deletions: 1 } },
      working: {},
    });
  });

  test('moves diff stats into the working scope during optimistic unstaging', () => {
    setDirectoryStatus(createStatus(
      { staged: { 'src/index.ts': { insertions: 2, deletions: 1 } }, working: {} },
      [{ path: 'src/index.ts', index: 'M', working_dir: ' ' }],
    ));

    useGitStore.getState().moveStatusPathsOptimistically('/repo', ['src/index.ts'], 'unstage');
    const status = useGitStore.getState().getDirectoryState('/repo')?.status;

    expect(status?.diffStats).toEqual({
      staged: {},
      working: { 'src/index.ts': { insertions: 2, deletions: 1 } },
    });
  });

  test('merges both scopes when optimistically staging a partially staged file', () => {
    setDirectoryStatus(createStatus(
      {
        staged: { 'src/index.ts': { insertions: 2, deletions: 1 } },
        working: { 'src/index.ts': { insertions: 3, deletions: 2 } },
      },
      [{ path: 'src/index.ts', index: 'M', working_dir: 'M' }],
    ));

    useGitStore.getState().moveStatusPathsOptimistically('/repo', ['src/index.ts'], 'stage');
    const status = useGitStore.getState().getDirectoryState('/repo')?.status;

    expect(status?.diffStats).toEqual({
      staged: { 'src/index.ts': { insertions: 5, deletions: 3 } },
      working: {},
    });
  });

  test('merges both scopes when optimistically unstaging a partially staged file', () => {
    setDirectoryStatus(createStatus(
      {
        staged: { 'src/index.ts': { insertions: 2, deletions: 1 } },
        working: { 'src/index.ts': { insertions: 3, deletions: 2 } },
      },
      [{ path: 'src/index.ts', index: 'M', working_dir: 'M' }],
    ));

    useGitStore.getState().moveStatusPathsOptimistically('/repo', ['src/index.ts'], 'unstage');
    const status = useGitStore.getState().getDirectoryState('/repo')?.status;

    expect(status?.diffStats).toEqual({
      staged: {},
      working: { 'src/index.ts': { insertions: 5, deletions: 3 } },
    });
  });

  test('preserves the diff stats reference when a moved path has no stats', () => {
    const diffStats = { staged: {}, working: { 'other.ts': { insertions: 1, deletions: 1 } } };
    setDirectoryStatus(createStatus(diffStats, [
      { path: 'src/index.ts', index: ' ', working_dir: 'M' },
      { path: 'other.ts', index: ' ', working_dir: 'M' },
    ]));

    useGitStore.getState().moveStatusPathsOptimistically('/repo', ['src/index.ts'], 'stage');
    const status = useGitStore.getState().getDirectoryState('/repo')?.status;

    expect(status?.diffStats).toBe(diffStats);
  });

  test('does nothing when optimistic move has no matching path', () => {
    const initialStatus = createStatus(undefined, [
      { path: 'src/index.ts', index: ' ', working_dir: 'M' },
    ]);
    setDirectoryStatus(initialStatus);

    const previousStatus = useGitStore.getState().moveStatusPathsOptimistically('/repo', ['missing.ts'], 'stage');

    expect(previousStatus).toBe(initialStatus);
    expect(useGitStore.getState().getDirectoryState('/repo')?.status).toBe(initialStatus);
    expect(useGitStore.getState().getDirectoryState('/repo')?.indexRevision).toBe(0);
  });

  test('does nothing without status for optimistic moves', () => {
    useGitStore.setState({
      directories: new Map([['/repo', { ...createDirectoryState(createStatus()), status: null }]]),
      activeDirectory: '/repo',
    });

    const previousStatus = useGitStore.getState().moveStatusPathsOptimistically('/repo', ['src/index.ts'], 'stage');

    expect(previousStatus).toBeNull();
    expect(useGitStore.getState().getDirectoryState('/repo')?.status).toBeNull();
  });

  test('removes entries that become clean during optimistic moves', () => {
    setDirectoryStatus(createStatus(undefined, [
      { path: 'clean.ts', index: ' ', working_dir: ' ' },
    ]));

    useGitStore.getState().moveStatusPathsOptimistically('/repo', ['clean.ts'], 'stage');
    const status = useGitStore.getState().getDirectoryState('/repo')?.status;

    expect(status?.files).toEqual([]);
    expect(status?.isClean).toBe(true);
  });

  test('restores previous status for optimistic rollback', () => {
    const initialStatus = createStatus(undefined, [
      { path: 'src/index.ts', index: ' ', working_dir: 'M' },
    ]);
    setDirectoryStatus(initialStatus);

    const previousStatus = useGitStore.getState().moveStatusPathsOptimistically('/repo', ['src/index.ts'], 'stage');
    useGitStore.getState().restoreStatus('/repo', previousStatus);

    expect(useGitStore.getState().getDirectoryState('/repo')?.status).toBe(initialStatus);
  });
});

describe('useGitStore nested repository discovery', () => {
  beforeEach(() => {
    listGitDirectoriesControl.impl = async () => {
      throw new Error('network unavailable');
    };
    useGitStore.getState().resetForRuntimeSwitch(getRuntimeKey());
  });

  test('selects a nested repo per root and persists the selection', () => {
    useGitStore.getState().selectNestedRepo('/root-a', '/root-a/repo-one');

    expect(useGitStore.getState().nestedRepoSelection.get('/root-a')).toBe('/root-a/repo-one');

    // Re-seeding from storage (as a page refresh would) restores the pick.
    useGitStore.getState().resetForRuntimeSwitch(getRuntimeKey());
    expect(useGitStore.getState().nestedRepoSelection.get('/root-a')).toBe('/root-a/repo-one');
  });

  test('legacy selections cannot become explicit picks after upgrade', () => {
    const runtime = getRuntimeKey();
    const storage = getDeferredSafeStorage();
    storage.setItem('oc.gitNestedRepoSelection.v1', JSON.stringify({
      version: 1,
      runtimes: { [runtime]: { updatedAt: Date.now(), roots: { '/legacy': '/legacy/child' } } },
    }));
    useGitStore.getState().resetForRuntimeSwitch(runtime);
    expect(useGitStore.getState().nestedRepoSelection.has('/legacy')).toBe(false);
    useGitStore.getState().selectNestedRepo('/explicit-new', '/explicit-new/child');
    useGitStore.getState().resetForRuntimeSwitch(runtime);
    expect(useGitStore.getState().nestedRepoSelection.get('/explicit-new')).toBe('/explicit-new/child');
    expect(useGitStore.getState().nestedRepoSelection.has('/legacy')).toBe(false);
  });

  test('keeps selections isolated per root', () => {
    useGitStore.getState().selectNestedRepo('/root-a', '/root-a/one');
    useGitStore.getState().selectNestedRepo('/root-b', '/root-b/two');

    expect(useGitStore.getState().nestedRepoSelection.get('/root-a')).toBe('/root-a/one');
    expect(useGitStore.getState().nestedRepoSelection.get('/root-b')).toBe('/root-b/two');
  });

  test('persisting another root never saves automatic selections', () => {
    const store = useGitStore.getState();
    store.selectNestedRepo('/automatic', '/automatic/child', { persist: false });
    store.selectNestedRepo('/explicit', '/explicit/child');
    store.resetForRuntimeSwitch(getRuntimeKey());
    expect(useGitStore.getState().nestedRepoSelection.has('/automatic')).toBe(false);
    expect(useGitStore.getState().nestedRepoSelection.get('/explicit')).toBe('/explicit/child');
  });

  test('clearing another root never saves automatic selections', () => {
    const store = useGitStore.getState();
    store.selectNestedRepo('/cleared', '/cleared/child');
    store.selectNestedRepo('/automatic-clear', '/automatic-clear/child', { persist: false });
    store.clearNestedRepoSelection('/cleared');
    store.resetForRuntimeSwitch(getRuntimeKey());
    expect(useGitStore.getState().nestedRepoSelection.has('/automatic-clear')).toBe(false);
    expect(useGitStore.getState().nestedRepoSelection.has('/cleared')).toBe(false);
  });

  test('clears only the given root selection', () => {
    useGitStore.getState().selectNestedRepo('/root-a', '/root-a/one');
    useGitStore.getState().selectNestedRepo('/root-b', '/root-b/two');

    useGitStore.getState().clearNestedRepoSelection('/root-a');

    expect(useGitStore.getState().nestedRepoSelection.has('/root-a')).toBe(false);
    expect(useGitStore.getState().nestedRepoSelection.get('/root-b')).toBe('/root-b/two');
  });

  test('remembers a stale-cleared repository so auto-select can skip it', () => {
    useGitStore.getState().selectNestedRepo('/root-a', '/root-a/one');
    useGitStore.getState().selectNestedRepo('/root-b', '/root-b/two');

    useGitStore.getState().clearNestedRepoSelection('/root-a');
    useGitStore.getState().clearNestedRepoSelection('/root-b');
    useGitStore.getState().clearNestedRepoSelection('/root-b');

    const clearedA = useGitStore.getState().staleClearedSelections.get('/root-a');
    const clearedB = useGitStore.getState().staleClearedSelections.get('/root-b');
    expect(clearedA).toEqual(new Set(['/root-a/one']));
    // Repeated clears of the same path stay a set, not an ever-growing list.
    expect(clearedB).toEqual(new Set(['/root-b/two']));
  });

  test('runtime switch clears stale-cleared memory with the rest', () => {
    useGitStore.getState().selectNestedRepo('/root-a', '/root-a/one');
    useGitStore.getState().clearNestedRepoSelection('/root-a');

    useGitStore.getState().resetForRuntimeSwitch('runtime-b');

    expect(useGitStore.getState().staleClearedSelections.size).toBe(0);
  });

  test('runtime switch does not leak selections or discovery across runtimes', () => {
    useGitStore.getState().selectNestedRepo('/root-a', '/root-a/one');
    useGitStore.setState({ nestedReposByRoot: new Map([['/root-a', { repositories: ['/root-a/one'], completeness: 'complete' as const, entries: new Map() }]]) });

    useGitStore.getState().resetForRuntimeSwitch('runtime-b');

    expect(useGitStore.getState().nestedRepoSelection.size).toBe(0);
    expect(useGitStore.getState().nestedReposByRoot.size).toBe(0);
  });

  test('discards an in-flight discovery result when the runtime switches', async () => {
    // The old runtime answers with a list after the switch: neither the list
    // nor its completeness may land in the new runtime's state.
    const answer = createDeferred<GitDirectoriesListing>();
    listGitDirectoriesControl.impl = () => answer.promise;
    const stale = useGitStore.getState().ensureNestedRepos('/root-a');
    useGitStore.getState().resetForRuntimeSwitch('runtime-b');
    answer.resolve({ repositories: ['/root-a/one'], completeness: 'incomplete', entries: new Map() });
    await stale;

    // The old runtime's late completion must not repopulate the cleared map.
    expect(useGitStore.getState().nestedReposByRoot.has('/root-a')).toBe(false);
    listGitDirectoriesControl.impl = async () => {
      throw new Error('network unavailable');
    };

    // Discovery started under the new runtime still commits normally.
    await useGitStore.getState().ensureNestedRepos('/root-a');
    expect(useGitStore.getState().nestedReposByRoot.get('/root-a')).toBeNull();
  });

  test('marks discovery failure as a failed marker, not an empty success', async () => {
    await useGitStore.getState().ensureNestedRepos('/root-a');

    expect(useGitStore.getState().nestedReposByRoot.get('/root-a')).toBeNull();
  });

  test('marks a 501 runtime as unsupported instead of failed', async () => {
    listGitDirectoriesControl.impl = async () => {
      throw new TestGitDirectoriesUnsupportedError();
    };

    await useGitStore.getState().ensureNestedRepos('/root-a');

    expect(useGitStore.getState().nestedReposByRoot.get('/root-a')).toBe('unsupported');
  });

  test('stores the list together with whether the walk was complete', async () => {
    for (const completeness of ['complete', 'incomplete', 'unknown'] as const) {
      listGitDirectoriesControl.impl = async () => ({ repositories: ['/root-a/one'], completeness, entries: new Map() });
      await useGitStore.getState().ensureNestedRepos('/root-a', { force: true });

      const state = useGitStore.getState();
      expect(selectNestedRepos(state, '/root-a')).toEqual(['/root-a/one']);
      expect(selectNestedReposCompleteness(state, '/root-a')).toBe(completeness);
    }
  });

  test('a failed or unsupported discovery has no completeness', async () => {
    await useGitStore.getState().ensureNestedRepos('/root-a');
    listGitDirectoriesControl.impl = async () => {
      throw new TestGitDirectoriesUnsupportedError();
    };
    await useGitStore.getState().ensureNestedRepos('/root-b');

    const state = useGitStore.getState();
    expect(selectNestedRepos(state, '/root-a')).toBeNull();
    expect(selectNestedRepos(state, '/root-b')).toBe('unsupported');
    for (const root of ['/root-a', '/root-b', '/never-asked']) {
      expect(selectNestedReposCompleteness(state, root)).toBeNull();
    }
  });

  test('a forced refresh that fails keeps the previous list and its completeness', async () => {
    const previous = { repositories: ['/root-a/one'], completeness: 'incomplete' as const, entries: new Map() };
    listGitDirectoriesControl.impl = async () => previous;
    await useGitStore.getState().ensureNestedRepos('/root-a');

    for (const failure of [new Error('network unavailable'), new TestGitDirectoriesUnsupportedError()]) {
      listGitDirectoriesControl.impl = async () => {
        throw failure;
      };
      await useGitStore.getState().ensureNestedRepos('/root-a', { force: true });

      const state = useGitStore.getState();
      expect(selectNestedRepos(state, '/root-a')).toEqual(previous.repositories);
      expect(selectNestedReposCompleteness(state, '/root-a')).toBe('incomplete');
    }
  });

  test('dedupes concurrent discovery runs for the same root', async () => {
    const first = useGitStore.getState().ensureNestedRepos('/root-a');
    const second = useGitStore.getState().ensureNestedRepos('/root-a');
    await Promise.all([first, second]);

    expect(useGitStore.getState().nestedReposByRoot.get('/root-a')).toBeNull();
  });
});
