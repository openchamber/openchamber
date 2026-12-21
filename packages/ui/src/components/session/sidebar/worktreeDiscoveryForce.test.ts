import { describe, expect, test } from 'bun:test';

import type { WorktreeMetadata } from '@/types/worktree';
import { createWorktreeDiscoveryForce, readProjectWorktrees } from './worktreeDiscoveryForce';

describe('createWorktreeDiscoveryForce', () => {
  test('a forced request is used by one run', () => {
    const force = createWorktreeDiscoveryForce();
    force.request(true);
    expect(force.begin().forceAll).toBe(true);
    expect(force.begin().forceAll).toBe(false);
  });

  test('an ordinary request never forces', () => {
    const force = createWorktreeDiscoveryForce();
    force.request(false);
    const run = force.begin();
    expect(run.forceAll).toBe(false);
    expect(run.forces('/repo')).toBe(false);
  });

  test('a run cancelled before it settles hands the force to the next run', () => {
    const force = createWorktreeDiscoveryForce();
    force.request(true);
    expect(force.begin().forceAll).toBe(true);
    force.cancel();
    expect(force.begin().forceAll).toBe(true);
  });

  test('a settled run does not hand the force on', () => {
    const force = createWorktreeDiscoveryForce();
    force.request(true);
    expect(force.begin().forceAll).toBe(true);
    force.settle([]);
    force.cancel();
    expect(force.begin().forceAll).toBe(false);
  });

  test('a newer request survives the end of an older run', () => {
    const force = createWorktreeDiscoveryForce();
    force.request(true);
    expect(force.begin().forceAll).toBe(true);
    force.request(true);
    force.settle([]);
    force.cancel();
    expect(force.begin().forceAll).toBe(true);
  });

  test('a project whose read failed keeps its forced read for the next run only', () => {
    const force = createWorktreeDiscoveryForce();
    force.request(true);
    force.begin();
    force.settle(['/failed']);

    const retry = force.begin();
    expect(retry.forceAll).toBe(false);
    expect(retry.forces('/failed')).toBe(true);
    expect(retry.forces('/ok')).toBe(false);
    force.cancel();
    expect(force.begin().forces('/failed')).toBe(true);
    force.settle([]);
    expect(force.begin().forces('/failed')).toBe(false);
  });
});

const worktree = (path: string): WorktreeMetadata => ({ path, projectDirectory: path.split('/.wt/')[0] ?? path, branch: path, label: path });

describe('readProjectWorktrees', () => {
  test('one project read fails: the other is read, the failed one keeps its rows and appears after the retry', async () => {
    const force = createWorktreeDiscoveryForce();
    const projects = [{ id: 'ok', path: '/ok' }, { id: 'down', path: '/down' }];
    const worktreesByProject = new Map<string, WorktreeMetadata[]>([['/down', [worktree('/down/.wt/old')]]]);
    const reads: Array<{ path: string; force: boolean }> = [];
    let downFails = true;
    let activeTasks = 0;
    let maxActiveTasks = 0;
    const read = (run: ReturnType<typeof force.begin>) => readProjectWorktrees({
      projects,
      run,
      worktreesByProject,
      normalizePath: (path) => path,
      isStale: () => false,
      isGitRepository: async () => true,
      listWorktrees: async (project, options) => {
        reads.push({ path: project.path, force: options.force });
        if (project.path === '/down') {
          if (downFails) throw new Error('offline');
          return [worktree('/down/.wt/old'), worktree('/down/.wt/moved')];
        }
        return [worktree('/ok/.wt/new')];
      },
      runTask: async (task) => {
        activeTasks += 1;
        maxActiveTasks = Math.max(maxActiveTasks, activeTasks);
        try {
          await task();
        } finally {
          activeTasks -= 1;
        }
      },
    });

    force.request(true);
    const failed = await read(force.begin());
    force.settle(failed);
    expect([...failed]).toEqual(['/down']);
    expect(worktreesByProject.get('/ok')?.map((entry) => entry.path)).toEqual(['/ok/.wt/new']);
    expect(worktreesByProject.get('/down')?.map((entry) => entry.path)).toEqual(['/down/.wt/old']);
    expect(maxActiveTasks).toBe(2);

    downFails = false;
    reads.length = 0;
    force.request(false);
    const retried = await read(force.begin());
    force.settle(retried);
    expect(retried.size).toBe(0);
    expect(reads).toEqual([{ path: '/ok', force: false }, { path: '/down', force: true }]);
    expect(worktreesByProject.get('/down')?.map((entry) => entry.path)).toEqual(['/down/.wt/old', '/down/.wt/moved']);
  });
});
