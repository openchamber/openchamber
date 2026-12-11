import { describe, expect, test } from 'bun:test';
import { captureRuntimeInstance, getRuntimeKey, switchRuntimeEndpoint } from '@/lib/runtime-switch';
import {
  resolveCreatedWorktreeStartDirectory,
  resolveStartDirectory,
  type CreatedWorktreeStartDeps,
  type WorktreeStartDirectoryDeps,
} from './worktreeStartDirectory';

const project = { id: 'p', path: '/repo/ai' };

const deps = (overrides: Partial<WorktreeStartDirectoryDeps> = {}): WorktreeStartDirectoryDeps & { waited: string[]; checked: string[] } => {
  const waited: string[] = [];
  const checked: string[] = [];
  return {
    waited,
    checked,
    readProjectFolder: async () => 'ai',
    waitForCheckout: async (root) => { waited.push(root); },
    directoryInsideCheckout: async (directory) => { checked.push(directory); return true; },
    ...overrides,
  };
};

describe('resolveStartDirectory', () => {
  test('starts in the worktree root without waiting when the project is the repository root', async () => {
    const d = deps({ readProjectFolder: async () => '' });
    expect(await resolveStartDirectory(project, '/wt/feat', d)).toEqual({ directory: '/wt/feat', fallback: null });
    expect(d.waited).toEqual([]);
    expect(d.checked).toEqual([]);
  });

  test('waits for the checkout, then starts in the project folder when it exists inside it', async () => {
    const d = deps();
    expect(await resolveStartDirectory(project, '/wt/feat/', d)).toEqual({ directory: '/wt/feat/ai', fallback: null });
    expect(d.waited).toEqual(['/wt/feat']);
    expect(d.checked).toEqual(['/wt/feat/ai']);
  });

  test('keeps a nested project folder as is', async () => {
    const d = deps({ readProjectFolder: async () => 'packages/app' });
    expect((await resolveStartDirectory(project, '/wt/feat', d)).directory).toBe('/wt/feat/packages/app');
  });

  test('falls back to the root and says the folder is missing', async () => {
    const d = deps({ directoryInsideCheckout: async () => false });
    expect(await resolveStartDirectory(project, '/wt/feat', d)).toEqual({ directory: '/wt/feat', fallback: 'missing', folder: 'ai' });
  });

  test('falls back to the root and says it could not verify when the check fails', async () => {
    const d = deps({ directoryInsideCheckout: async () => { throw new Error('no runtime support'); } });
    expect(await resolveStartDirectory(project, '/wt/feat', d)).toEqual({ directory: '/wt/feat', fallback: 'unverified', folder: 'ai' });
  });

  test('a folder git cannot report is a named fallback, not "at the root"', async () => {
    const d = deps({ readProjectFolder: async () => { throw new Error('HTTP 500'); } });
    expect(await resolveStartDirectory(project, '/wt/feat', d)).toEqual({ directory: '/wt/feat', fallback: 'unknown', folder: null });
    expect(d.waited).toEqual([]);
  });

  test('a checkout that failed to populate rejects instead of starting anywhere', async () => {
    const d = deps({ waitForCheckout: async () => { throw new Error('Worktree bootstrap failed'); } });
    await expect(resolveStartDirectory(project, '/wt/feat', d)).rejects.toThrow('Worktree bootstrap failed');
  });
});

describe('resolveCreatedWorktreeStartDirectory', () => {
  const created = { path: '/wt/feat', projectDirectory: '/repo', branch: 'feat', label: 'feat' };
  const cleanup = (overrides: Partial<CreatedWorktreeStartDeps> = {}) => {
    const removed: string[] = [];
    const d: CreatedWorktreeStartDeps = {
      resolve: async (_project, root) => `${root}/ai`,
      loadRemove: async () => async (_project, worktree) => { removed.push(worktree.path); },
      ...overrides,
    };
    return { d, removed };
  };

  test('answers the start folder and keeps the worktree', async () => {
    const { d, removed } = cleanup();
    expect(await resolveCreatedWorktreeStartDirectory(project, created, () => true, d)).toBe('/wt/feat/ai');
    expect(removed).toEqual([]);
  });

  test('removes the worktree whose checkout never populated and rethrows', async () => {
    const { d, removed } = cleanup({ resolve: async () => { throw new Error('checkout failed'); } });
    await expect(resolveCreatedWorktreeStartDirectory(project, created, () => true, d)).rejects.toThrow('checkout failed');
    expect(removed).toEqual(['/wt/feat']);
  });

  test('a failed removal does not hide the original error', async () => {
    const { d } = cleanup({
      resolve: async () => { throw new Error('checkout failed'); },
      loadRemove: async () => async () => { throw new Error('worktree is locked'); },
    });
    const originalWarn = console.warn;
    console.warn = () => {};
    try {
      await expect(resolveCreatedWorktreeStartDirectory(project, created, () => true, d)).rejects.toThrow('checkout failed');
    } finally {
      console.warn = originalWarn;
    }
  });
});

// The folder read and its checks belong to the server visit they started in.
// After a switch to another server, also one back to the same server, the
// lookup stops at the checkout root wherever it is: it checks nothing more,
// names no fallback for a warning, and a checkout it waited on is not removed.
describe('a start folder lookup across a server switch', () => {
  const held = () => {
    let release: () => void = () => {};
    let reach: () => void = () => {};
    const reached = new Promise<void>((resolve) => { reach = resolve; });
    const promise = new Promise<void>((resolve) => { release = resolve; });
    return { promise, release, reached, wait: () => { reach(); return promise; } };
  };
  const switchAway = (route: 'to another server' | 'away and back') => {
    const homeKey = getRuntimeKey();
    switchRuntimeEndpoint({ apiBaseUrl: 'https://other.test', runtimeKey: 'server:other', clientToken: null });
    if (route === 'away and back') switchRuntimeEndpoint({ apiBaseUrl: '', runtimeKey: homeKey, clientToken: null });
    return () => switchRuntimeEndpoint({ apiBaseUrl: '', runtimeKey: homeKey, clientToken: null });
  };

  for (const route of ['to another server', 'away and back'] as const) {
    for (const step of ['the project folder read', 'the checkout wait', 'the folder check'] as const) {
      test(`stops at the checkout root when ${step} answers after a switch ${route}`, async () => {
        const answer = held();
        const d = deps({
          readProjectFolder: async () => {
            if (step === 'the project folder read') await answer.wait();
            return 'ai';
          },
          waitForCheckout: async (root) => {
            d.waited.push(root);
            if (step === 'the checkout wait') await answer.wait();
          },
          directoryInsideCheckout: async (directory) => {
            d.checked.push(directory);
            if (step === 'the folder check') await answer.wait();
            return false;
          },
        });
        const resolving = resolveStartDirectory(project, '/wt/feat', d);
        await answer.reached;
        const restore = switchAway(route);
        try {
          answer.release();
          expect({ resolved: await resolving, waited: d.waited, checked: d.checked }).toEqual({
            resolved: { directory: '/wt/feat', fallback: null },
            waited: step === 'the project folder read' ? [] : ['/wt/feat'],
            checked: step === 'the folder check' ? ['/wt/feat/ai'] : [],
          });
        } finally {
          restore();
        }
      });
    }

    test(`keeps the checkout whose wait was cancelled by a switch ${route}`, async () => {
      const removed: string[] = [];
      const isCurrentVisit = captureRuntimeInstance();
      const restore = switchAway(route);
      try {
        await expect(resolveCreatedWorktreeStartDirectory(project, { path: '/wt/feat', projectDirectory: '/repo', branch: 'feat', label: 'feat' }, isCurrentVisit, {
          resolve: async () => { throw new Error('Worktree bootstrap wait was cancelled'); },
          loadRemove: async () => async (_project, worktree) => { removed.push(worktree.path); },
        })).rejects.toThrow('Worktree bootstrap wait was cancelled');
        expect(removed).toEqual([]);
      } finally {
        restore();
      }
    });

    test(`keeps the checkout that did not populate when a switch ${route} lands while its removal loads`, async () => {
      const removed: string[] = [];
      const isCurrentVisit = captureRuntimeInstance();
      let restore = () => {};
      try {
        await expect(resolveCreatedWorktreeStartDirectory(project, { path: '/wt/feat', projectDirectory: '/repo', branch: 'feat', label: 'feat' }, isCurrentVisit, {
          resolve: async () => { throw new Error('checkout failed'); },
          loadRemove: async () => {
            restore = switchAway(route);
            return async (_project, worktree) => { removed.push(worktree.path); };
          },
        })).rejects.toThrow('checkout failed');
        expect(removed).toEqual([]);
      } finally {
        restore();
      }
    });
  }
});
