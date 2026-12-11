import { beforeEach, describe, expect, mock, test } from 'bun:test';
import type { CreateWorktreeArgs, ProjectRef } from '@/lib/worktrees/worktreeManager';

interface MockBranchTracking {
  main?: string;
}

const project: ProjectRef = { id: 'project-1', path: '/repo' };

let projectRoot = '/repo';
let gitStatus: {
  current: string;
  tracking: string | null;
  ahead: number;
  behind: number;
} | null = null;
let branchTracking: MockBranchTracking = {};
let isGitRepository = true;
let branchesFail = false;
const createdPayloads: CreateWorktreeArgs[] = [];
const statusReads: string[] = [];
// Holds a Git read open, for a switch that lands while it is in flight.
let readGate: ((read: 'root' | 'branches') => Promise<void>) | null = null;

mock.module('@/lib/gitApi', () => ({
  checkIsGitRepository: () => Promise.resolve(isGitRepository),
  getGitStatus: (directory: string) => {
    statusReads.push(directory);
    return gitStatus ? Promise.resolve(gitStatus) : Promise.reject(new Error('no status'));
  },
  getGitBranches: async () => {
    await readGate?.('branches');
    if (branchesFail) throw new Error('branches failed');
    return {
      all: [],
      current: '',
      branches: branchTracking.main
        ? { main: { current: false, name: 'main', commit: 'abc1234', label: '', tracking: branchTracking.main } }
        : {},
    };
  },
}));

mock.module('@/lib/worktrees/worktreeStatus', () => ({
  resolveProjectRoot: async (directory: string) => {
    await readGate?.('root');
    return projectRoot || directory;
  },
  invalidateResolvedProjectRootCache: mock(),
  getRootBranch: () => Promise.resolve(gitStatus?.current || 'HEAD'),
}));

mock.module('@/lib/worktrees/worktreeManager', () => ({
  createWorktree: (_project: ProjectRef, args: CreateWorktreeArgs) => {
    createdPayloads.push(args);
    return Promise.resolve({
      source: 'sdk',
      name: 'wt',
      path: '/repo/.oc/worktrees/wt',
      projectDirectory: '/repo',
      branch: 'wt',
      label: 'wt',
      worktreeRoot: '/repo/.oc/worktrees/wt',
      worktreeStatus: 'ready',
      headState: 'branch',
      worktreeSource: 'created-for-session',
    });
  },
}));

const {
  createWorktreeWithDefaults,
  withWorktreeRemoteStartRef,
  WorktreeRequiresGitRepositoryError,
} = await import('./worktreeCreate');

const baseArgs = (overrides: CreateWorktreeArgs = {}): CreateWorktreeArgs => ({
  preferredName: 'openchamber/feature',
  mode: 'new',
  branchName: 'openchamber/feature',
  worktreeName: 'openchamber/feature',
  ...overrides,
});

describe('withWorktreeRemoteStartRef', () => {
  beforeEach(() => {
    projectRoot = '/repo';
    gitStatus = { current: 'main', tracking: 'origin/main', ahead: 0, behind: 0 };
    branchTracking = {};
    createdPayloads.length = 0;
  });

  test('selects the tracked remote ref for the runtime to fetch', async () => {
    gitStatus = { current: 'main', tracking: 'origin/main', ahead: 0, behind: 15 };

    const args = await withWorktreeRemoteStartRef(project, baseArgs(), () => true);

    expect(args.startRef).toBe('remotes/origin/main');
  });

  test('selects the tracked remote ref when the explicit start ref names the current branch', async () => {
    gitStatus = { current: 'main', tracking: 'origin/main', ahead: 0, behind: 3 };

    const args = await withWorktreeRemoteStartRef(project, baseArgs({ startRef: 'main' }), () => true);

    expect(args.startRef).toBe('remotes/origin/main');
  });

  test('keeps the local base when it has unpublished commits', async () => {
    gitStatus = { current: 'main', tracking: 'origin/main', ahead: 2, behind: 15 };

    const args = baseArgs();
    const resolved = await withWorktreeRemoteStartRef(project, args, () => true);

    expect(resolved).toBe(args);
  });

  test('keeps the local base without upstream tracking', async () => {
    gitStatus = { current: 'main', tracking: null, ahead: 0, behind: 0 };

    const args = baseArgs();
    const resolved = await withWorktreeRemoteStartRef(project, args, () => true);

    expect(resolved).toBe(args);
  });

  test('keeps the requested base when git status is unavailable', async () => {
    gitStatus = null;

    const args = baseArgs();
    const resolved = await withWorktreeRemoteStartRef(project, args, () => true);

    expect(resolved).toBe(args);
  });

  test('keeps an explicit non-root local start ref untouched', async () => {
    gitStatus = { current: 'main', tracking: 'origin/main', ahead: 0, behind: 15 };

    const args = baseArgs({ startRef: 'release/1.2' });
    const resolved = await withWorktreeRemoteStartRef(project, args, () => true);

    expect(resolved).toBe(args);
  });

  test('keeps an explicit remote start ref untouched', async () => {
    const args = baseArgs({ startRef: 'remotes/origin/main' });
    const resolved = await withWorktreeRemoteStartRef(project, args, () => true);

    expect(resolved).toBe(args);
  });

  test('keeps a commit SHA start ref untouched', async () => {
    const sha = 'a1b2c3d4e5f6a7b8c9d0e1f2a3b4c5d6e7f8a9b0';
    const args = baseArgs({ startRef: sha });
    const resolved = await withWorktreeRemoteStartRef(project, args, () => true);

    expect(resolved).toBe(args);
  });

  test('keeps the requested base in existing mode', async () => {
    const args = baseArgs({ mode: 'existing', existingBranch: 'origin/feature' });
    const resolved = await withWorktreeRemoteStartRef(project, args, () => true);

    expect(resolved).toBe(args);
  });

  test('keeps the requested base on a detached root checkout', async () => {
    gitStatus = { current: '', tracking: null, ahead: 0, behind: 0 };

    const args = baseArgs();
    const resolved = await withWorktreeRemoteStartRef(project, args, () => true);

    expect(resolved).toBe(args);
  });
});

describe('createWorktreeWithDefaults remote source integration', () => {
  beforeEach(() => {
    projectRoot = '/repo';
    gitStatus = { current: 'main', tracking: 'origin/main', ahead: 0, behind: 0 };
    branchTracking = { main: 'origin/main' };
    isGitRepository = true;
    branchesFail = false;
    readGate = null;
    createdPayloads.length = 0;
    statusReads.length = 0;
  });

  test('rejects a non-Git project before asking the runtime to create a worktree', async () => {
    isGitRepository = false;

    await expect(createWorktreeWithDefaults(project, baseArgs())).rejects.toThrow(WorktreeRequiresGitRepositoryError);
    expect(createdPayloads).toHaveLength(0);
  });

  test('sets the new branch\'s own upstream when using the tracked remote source', async () => {
    gitStatus = { current: 'main', tracking: 'origin/main', ahead: 0, behind: 15 };

    await createWorktreeWithDefaults(project, baseArgs());

    expect(createdPayloads).toHaveLength(1);
    expect(createdPayloads[0].startRef).toBe('remotes/origin/main');
    expect(createdPayloads[0].setUpstream).toBe(true);
    expect(createdPayloads[0].upstreamRemote).toBe('origin');
    expect(createdPayloads[0].upstreamBranch).toBe('openchamber/feature');
  });

  test('keeps upstream defaults when the start ref is untouched', async () => {
    gitStatus = { current: 'main', tracking: 'origin/main', ahead: 2, behind: 0 };

    await createWorktreeWithDefaults(project, baseArgs());

    expect(createdPayloads).toHaveLength(1);
    expect(createdPayloads[0].startRef).toBe(undefined);
    expect(createdPayloads[0].setUpstream).toBe(true);
    expect(createdPayloads[0].upstreamRemote).toBe('origin');
    expect(createdPayloads[0].upstreamBranch).toBe('openchamber/feature');
  });

  test('passes an explicit remote start ref through with upstream defaults as before', async () => {
    await createWorktreeWithDefaults(project, baseArgs({ startRef: 'remotes/origin/main' }));

    expect(createdPayloads).toHaveLength(1);
    expect(createdPayloads[0].startRef).toBe('remotes/origin/main');
    expect(createdPayloads[0].setUpstream).toBe(true);
    expect(createdPayloads[0].upstreamRemote).toBe('origin');
    expect(createdPayloads[0].upstreamBranch).toBe('openchamber/feature');
  });

  // A creation belongs to the server visit it was started in: when one of its
  // Git reads answers after a switch away and back, it asks the server for
  // nothing more and creates nothing.
  for (const [step, read] of [['the root of its start ref', 'root'], ['a branch list that fails', 'branches']] as const) test(`a creation whose read of ${step} answers after a switch away and back reads no Git status`, async () => {
    const { getRuntimeKey, switchRuntimeEndpoint } = await import('@/lib/runtime-switch');
    const homeKey = getRuntimeKey();
    const originalWindow = Object.getOwnPropertyDescriptor(globalThis, 'window');
    const events = new EventTarget();
    Object.defineProperty(globalThis, 'window', { configurable: true, value: { addEventListener: events.addEventListener.bind(events), removeEventListener: events.removeEventListener.bind(events), dispatchEvent: events.dispatchEvent.bind(events) } });
    branchesFail = read === 'branches';
    let answer: () => void = () => {};
    const answered = new Promise<void>((resolve) => { answer = resolve; });
    let asked: () => void = () => {};
    const asking = new Promise<void>((resolve) => { asked = resolve; });
    readGate = async (current) => {
      if (current !== read) return;
      asked();
      await answered;
    };
    try {
      const creation = createWorktreeWithDefaults(project, read === 'root' ? baseArgs() : baseArgs({ mode: 'existing', existingBranch: 'main' }));
      await asking;
      switchRuntimeEndpoint({ apiBaseUrl: 'http://create-b.test', runtimeKey: 'create-b' });
      switchRuntimeEndpoint({ apiBaseUrl: '', runtimeKey: homeKey });
      answer();
      await expect(creation).rejects.toThrow('Server changed during worktree creation');
      expect({ statusReads, created: createdPayloads }).toEqual({ statusReads: [], created: [] });
    } finally {
      switchRuntimeEndpoint({ apiBaseUrl: '', runtimeKey: homeKey });
      if (originalWindow) Object.defineProperty(globalThis, 'window', originalWindow);
      else Reflect.deleteProperty(globalThis, 'window');
    }
  });
});
