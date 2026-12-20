import { afterEach, describe, expect, it, vi } from 'vitest';
import { createSessionWorktreeMover } from './worktree-move.js';
import { WORKTREE_CHECKOUT_TIMEOUT_MS, createWorktreeBootstrapWaiter } from './worktree-bootstrap-wait.js';

const createPendingCheckout = () => {
  let status = { status: 'pending', phase: 'directory-created' };
  const finished = Promise.withResolvers();
  const wait = createWorktreeBootstrapWaiter({
    disposeWorktreeInstance: async () => {},
    getWorktreeBootstrapStatus: async () => status,
    waitForActiveWorktreeBootstrap: () => finished.promise,
    bootstrapTimeoutMs: 60_000,
    setupTimeoutMs: 3 * 60_000,
  });
  return {
    wait: (directory) => wait({ directory, bootstrapStore: {} }),
    finish: () => {
      status = { status: 'ready', phase: 'setup-ready' };
      finished.resolve();
    },
  };
};

afterEach(() => vi.useRealTimers());

describe('waiting for a slow worktree checkout', () => {
  it('moves the session into the one worktree it created when the download takes almost five minutes', async () => {
    vi.useFakeTimers();
    const checkout = createPendingCheckout();
    const createWorktree = vi.fn(async () => ({ name: 'task', branch: 'task', path: '/worktrees/task' }));
    const moveSession = vi.fn(async () => {});
    const mover = createSessionWorktreeMover({
      createWorktree,
      moveSession,
      waitForWorktreeReady: checkout.wait,
      resolveStartDirectory: async ({ worktreeRoot }) => ({ directory: worktreeRoot, fallback: null }),
      resolvePrimaryWorktreeRoot: async () => ({ root: '/repo' }),
      getBranches: async () => ({ all: ['main'], defaultBranches: {} }),
    });

    const moved = mover.move({ sessionId: 'ses_1', directory: '/repo', name: 'task' });
    await vi.advanceTimersByTimeAsync(295_000);
    expect(moveSession).not.toHaveBeenCalled();
    checkout.finish();

    await expect(moved).resolves.toMatchObject({ directory: '/worktrees/task' });
    expect(createWorktree).toHaveBeenCalledTimes(1);
    expect(moveSession).toHaveBeenCalledWith('ses_1', '/worktrees/task');
  });

  it('still gives up on a checkout that outlives the transfer deadline', async () => {
    vi.useFakeTimers();
    const waiting = createPendingCheckout().wait('/worktrees/task');
    const outcome = expect(waiting).rejects.toThrow('Timed out waiting for the worktree bootstrap');
    await vi.advanceTimersByTimeAsync(60_000 + WORKTREE_CHECKOUT_TIMEOUT_MS + 1_000);
    await outcome;
  });
});
