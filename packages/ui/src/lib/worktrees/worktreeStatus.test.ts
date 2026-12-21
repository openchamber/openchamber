import { afterEach, beforeEach, describe, expect, mock, test } from 'bun:test';
import { switchRuntimeEndpoint } from '@/lib/runtime-switch';

// Per-test controllable behaviour plus manual call tracking (the project's
// tsconfig does not load bun-test's mock matcher types, so existing tests track
// calls via plain arrays rather than `toHaveBeenCalled*`).
let resolveRootImpl: (directory: string) => string | Promise<string> = (directory) => directory;
let statusImpl: (directory: string) => { current?: string; isClean?: boolean } = () => ({ current: 'HEAD' });
let checkoutsImpl: () => Array<{ path: string; branch: string }> = () => [];
let defaultBranchesImpl: () => Record<string, string> | undefined = () => undefined;
let submoduleWorkImpl: (directory: string) => { uncommitted: string[]; unpushed: string[] } = () => ({ uncommitted: [], unpushed: [] });

const resolveRootCalls: string[] = [];
const statusCalls: string[] = [];

mock.module('@/lib/gitApi', () => ({
  getGitStatus: (directory: string) => {
    statusCalls.push(directory);
    return Promise.resolve(statusImpl(directory));
  },
  resolveGitPrimaryRoot: (directory: string) => {
    resolveRootCalls.push(directory);
    return Promise.resolve(resolveRootImpl(directory));
  },
  getGitBranches: () => Promise.resolve({ defaultBranches: defaultBranchesImpl() }),
  git: { worktree: { list: () => Promise.resolve(checkoutsImpl()) } },
}));
const realFetch = globalThis.fetch;
const fetchAnswering = (answer: (url: URL) => Response): typeof fetch => Object.assign(
  async (input: Parameters<typeof fetch>[0]) => answer(new URL(input instanceof Request ? input.url : String(input), 'http://server.test')),
  realFetch,
);
const answerSubmoduleWork = fetchAnswering((url) => {
  if (url.pathname !== '/api/git/worktrees/submodule-work') throw new Error(`Unexpected request ${url.pathname}`);
  try {
    return Response.json(submoduleWorkImpl(url.searchParams.get('directory') ?? ''));
  } catch {
    return Response.json({ error: 'git failed' }, { status: 500 });
  }
});

const { canDeleteWorktreeBranch, canDeleteWorktreeWithoutConfirm, checkUncommittedChanges, getRootBranch, invalidateResolvedProjectRootCache } = await import('./worktreeStatus');

describe('worktreeStatus.canDeleteWorktreeBranch', () => {
  const worktree = { path: '/repo-wt', branch: 'main' };

  beforeEach(() => {
    checkoutsImpl = () => [{ path: '/repo', branch: 'dev' }, { path: '/repo-wt', branch: 'main' }];
    defaultBranchesImpl = () => ({ origin: 'trunk' });
  });

  test('offers a branch no other checkout holds and no remote names as default', async () => {
    expect(await canDeleteWorktreeBranch('/repo', worktree)).toBe(true);
  });

  test('never offers a branch another checkout holds', async () => {
    checkoutsImpl = () => [{ path: '/repo', branch: 'main' }, { path: '/repo-wt', branch: 'main' }];
    expect(await canDeleteWorktreeBranch('/repo', worktree)).toBe(false);
  });

  test("never offers a remote's default branch", async () => {
    defaultBranchesImpl = () => ({ origin: 'main' });
    expect(await canDeleteWorktreeBranch('/repo', worktree)).toBe(false);
  });

  test('offers nothing for a detached worktree or a failed read', async () => {
    expect(await canDeleteWorktreeBranch('/repo', { path: '/repo-wt', branch: '' })).toBe(false);
    checkoutsImpl = () => { throw new Error('git failed'); };
    expect(await canDeleteWorktreeBranch('/repo', worktree)).toBe(false);
  });
});

describe('worktreeStatus.canDeleteWorktreeWithoutConfirm', () => {
  test('allows only a clean worktree whose upstream has every commit', () => {
    expect(canDeleteWorktreeWithoutConfirm({ isDirty: false, ahead: 0, behind: 3, upstream: 'origin/feature' })).toBe(true);
  });

  test('allows a clean never-pushed branch whose commits are all on the base branch', () => {
    expect(canDeleteWorktreeWithoutConfirm({ isDirty: false, ahead: 0, upstream: null, aheadBase: 'origin/main' })).toBe(true);
    expect(canDeleteWorktreeWithoutConfirm({ isDirty: false, ahead: 1, upstream: null, aheadBase: 'origin/main' })).toBe(false);
    expect(canDeleteWorktreeWithoutConfirm({ isDirty: true, ahead: 0, upstream: null, aheadBase: 'origin/main' })).toBe(false);
  });

  test('keeps the dialog when something could be lost or is unknown', () => {
    expect(canDeleteWorktreeWithoutConfirm({ isDirty: true, ahead: 0, upstream: 'origin/feature' })).toBe(false);
    expect(canDeleteWorktreeWithoutConfirm({ isDirty: false, ahead: 2, upstream: 'origin/feature' })).toBe(false);
    expect(canDeleteWorktreeWithoutConfirm({ isDirty: false, ahead: 0, upstream: null })).toBe(false);
    expect(canDeleteWorktreeWithoutConfirm({ isDirty: false, upstream: 'origin/feature' })).toBe(false);
    expect(canDeleteWorktreeWithoutConfirm(undefined)).toBe(false);
  });
});

describe('worktreeStatus.checkUncommittedChanges', () => {
  beforeEach(() => {
    statusImpl = () => ({ isClean: true });
    submoduleWorkImpl = () => ({ uncommitted: [], unpushed: [] });
    globalThis.fetch = answerSubmoduleWork;
  });
  afterEach(() => {
    globalThis.fetch = realFetch;
  });

  test('reports work inside submodules that the worktree status reads as clean', async () => {
    submoduleWorkImpl = () => ({ uncommitted: [], unpushed: ['vendor/lib'] });
    expect(await checkUncommittedChanges(['/wt-a'])).toMatchObject({ outcome: 'clean', unpushedSubmodules: ['vendor/lib'] });
    submoduleWorkImpl = () => ({ uncommitted: ['vendor/lib'], unpushed: [] });
    expect(await checkUncommittedChanges(['/wt-a'])).toMatchObject({ outcome: 'dirty', unpushedSubmodules: [] });
  });

  test('reports a failed submodule read as failed, never as clean', async () => {
    submoduleWorkImpl = () => { throw new Error('git failed'); };
    expect((await checkUncommittedChanges(['/wt-a'])).outcome).toBe('failed');
  });

  test('reads a server without the submodule check as having nothing to report', async () => {
    globalThis.fetch = fetchAnswering(() => new Response('Not found', { status: 404 }));
    expect(await checkUncommittedChanges(['/wt-a'])).toMatchObject({ outcome: 'clean', unpushedSubmodules: [] });
  });

  test('reports a failed status read as failed, never as clean', async () => {
    statusImpl = (directory) => {
      if (directory === '/wt-b') throw new Error('connection dropped');
      return { isClean: true };
    };
    const check = await checkUncommittedChanges(['/wt-a', '/wt-b']);
    expect(check.outcome).toBe('failed');
    expect(check.statusByPath.get('/wt-a')?.isDirty).toBe(false);
  });

  test('reports dirty when any worktree has uncommitted changes, clean otherwise', async () => {
    statusImpl = (directory) => ({ isClean: directory !== '/wt-b' });
    expect((await checkUncommittedChanges(['/wt-a', '/wt-b'])).outcome).toBe('dirty');
    expect((await checkUncommittedChanges(['/wt-a'])).outcome).toBe('clean');
  });
});

describe('worktreeStatus.getRootBranch', () => {
  beforeEach(() => {
    invalidateResolvedProjectRootCache();
    resolveRootCalls.length = 0;
    statusCalls.length = 0;
    resolveRootImpl = (directory) => directory;
    statusImpl = () => ({ current: 'HEAD' });
  });

  test('a root resolved after an instance round trip never starts a status read', async () => {
    switchRuntimeEndpoint({ apiBaseUrl: 'http://root-a.test', runtimeKey: 'root-a' });
    let release = (_root: string) => {};
    resolveRootImpl = () => new Promise<string>(resolve => { release = resolve; });
    const pending = getRootBranch('/old-worktree');
    switchRuntimeEndpoint({ apiBaseUrl: 'http://root-b.test', runtimeKey: 'root-b' });
    switchRuntimeEndpoint({ apiBaseUrl: 'http://root-a.test', runtimeKey: 'root-a' });
    release('/old-root');
    await expect(pending).rejects.toThrow('Runtime instance changed');
    expect(statusCalls).toEqual([]);
  });

  test('root-branch resolution continues through a same-instance transport change', async () => {
    switchRuntimeEndpoint({ apiBaseUrl: 'http://lan.test', runtimeKey: 'device' });
    let release = (_root: string) => {};
    resolveRootImpl = () => new Promise<string>(resolve => { release = resolve; });
    const pending = getRootBranch('/worktree');
    switchRuntimeEndpoint({ apiBaseUrl: 'http://relay.test', runtimeKey: 'device' });
    release('/root');
    await pending;
    expect(statusCalls).toEqual(['/root']);
  });

  test('derives root from absolute-git-dir and returns its branch', async () => {
    resolveRootImpl = () => '/repo';
    statusImpl = () => ({ current: 'main' });

    expect(await getRootBranch('/repo')).toBe('main');
    expect(statusCalls).toEqual(['/repo']);
  });

  test('caches root resolution across repeated calls', async () => {
    resolveRootImpl = () => '/repo';
    statusImpl = () => ({ current: 'main' });

    await getRootBranch('/repo');
    await getRootBranch('/repo');
    await getRootBranch('/repo');

    expect(resolveRootCalls.length).toBe(1);
  });

  test('dedupes concurrent resolutions of the same directory', async () => {
    resolveRootImpl = () => '/repo';
    statusImpl = () => ({ current: 'main' });

    await Promise.all([getRootBranch('/repo'), getRootBranch('/repo'), getRootBranch('/repo')]);

    expect(resolveRootCalls.length).toBe(1);
  });

  test('invalidation forces re-resolution', async () => {
    resolveRootImpl = () => '/repo';
    statusImpl = () => ({ current: 'main' });

    await getRootBranch('/repo');
    invalidateResolvedProjectRootCache('/repo');
    await getRootBranch('/repo');

    expect(resolveRootCalls.length).toBe(2);
  });

  test('resolves a linked worktree to its primary root and fetches that branch', async () => {
    resolveRootImpl = () => '/repo';
    statusImpl = () => ({ current: 'main' });

    // knownBranch is the *worktree* branch, which must NOT be returned for the root.
    expect(await getRootBranch('/repo-wt', { knownBranch: 'feature/x' })).toBe('main');
    expect(statusCalls).toEqual(['/repo']);
  });

  test('invalidation mid-flight does not let a stale resolve re-seed the cache', async () => {
    let releaseResolve: (result: string) => void = () => {};
    resolveRootImpl = () =>
      new Promise<string>((resolve) => {
        releaseResolve = resolve;
      });
    statusImpl = () => ({ current: 'main' });

    // Start a resolution and leave it in flight.
    const pending = getRootBranch('/repo');
    // A worktree topology change invalidates the cache while the resolve runs.
    invalidateResolvedProjectRootCache();
    // Now let the original resolve settle — it must NOT populate the cache.
    releaseResolve('/repo');
    await pending;

    resolveRootImpl = () => '/repo';
    await getRootBranch('/repo');

    // Second call recomputes because the stale in-flight result was discarded.
    expect(resolveRootCalls.length).toBe(2);
  });

  test('bounds the root cache by evicting the least-recently-used entry past the count cap', async () => {
    resolveRootImpl = (directory) => directory;
    statusImpl = () => ({ current: 'main' });

    for (let i = 0; i < 500; i += 1) {
      await getRootBranch(`/repo-${i}`);
    }
    const afterFill = resolveRootCalls.length;
    expect(afterFill).toBe(500);

    await getRootBranch('/repo-overflow');
    await getRootBranch('/repo-0');
    await getRootBranch('/repo-499');

    // /repo-overflow and evicted /repo-0 re-run; /repo-499 remains cached.
    expect(resolveRootCalls.length).toBe(afterFill + 2);
  });

  test('uses knownBranch fast-path when the directory is its own root', async () => {
    resolveRootImpl = () => '/repo';

    expect(await getRootBranch('/repo', { knownBranch: 'develop' })).toBe('develop');
    // No git status round-trip needed in the fast path.
    expect(statusCalls).toEqual([]);
  });
});
