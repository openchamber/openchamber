import { describe, expect, test } from 'bun:test';
import type { Session } from '@/lib/opencode/model';
import { captureRuntimeInstance, getRuntimeKey, switchRuntimeEndpoint } from '@/lib/runtime-switch';
import { relocateRestoredSessionIfDirectoryMissing } from './relocateRestoredSession';

const WORKTREE = '/worktrees/feature';
const PROJECT = '/projects/app';

const session = (id: string, overrides: Partial<Session> = {}): Session => ({
  id,
  projectID: 'app',
  title: id,
  directory: WORKTREE,
  cost: 0,
  tokens: { input: 0, output: 0, reasoning: 0, cache: { read: 0, write: 0 } },
  time: { created: 1, updated: 1 },
  ...overrides,
});

const setup = (options: {
  sessions: Session[];
  availability: Record<string, 'available' | 'missing' | 'unknown'>;
  projectRoot?: string | null;
  failMove?: boolean;
  archived?: boolean;
  onRead?: () => void;
  onMove?: () => void;
  onRestore?: () => void;
}) => {
  const moves: Array<{ id: string; from: string; to: string }> = [];
  const reads: string[] = [];
  const byId = new Map(options.sessions.map((entry) => [entry.id, entry]));
  return {
    moves,
    reads,
    deps: {
      getSession: (id: string) => byId.get(id),
      getActiveSessions: () => options.sessions,
      getDirectoryAvailability: async (directory: string) => {
        reads.push(directory);
        options.onRead?.();
        return options.availability[directory] ?? 'unknown';
      },
      resolveProjectRoot: () => (options.projectRoot === undefined ? PROJECT : options.projectRoot),
      moveSession: async (moved: Session, from: string, to: string) => {
        if (options.failMove) throw new Error('move rejected');
        moves.push({ id: moved.id, from, to });
        options.onMove?.();
        return to;
      },
      restoreArchivedWorktree: async () => {
        options.onRestore?.();
        return options.archived === true;
      },
    },
  };
};

describe('relocateRestoredSessionIfDirectoryMissing', () => {
  // A relocation belongs to the server visit it started in: when its folder
  // check, its archive restore attempt or one of its moves answers after a
  // switch away and back, it reads and moves nothing more and reports nothing.
  for (const step of ['folder check', 'archive restore attempt', 'first move'] as const) test(`a relocation whose ${step} answers after a switch away and back reads and moves nothing more`, async () => {
    const homeKey = getRuntimeKey();
    let switched = false;
    const switchAwayAndBack = () => {
      if (switched) return;
      switched = true;
      switchRuntimeEndpoint({ apiBaseUrl: 'http://relocate-b.test', runtimeKey: 'relocate-b' });
      switchRuntimeEndpoint({ apiBaseUrl: '', runtimeKey: homeKey });
    };
    const { deps, moves, reads } = setup({
      sessions: [session('root'), session('child', { parentID: 'root' })],
      availability: { [WORKTREE]: 'missing', [PROJECT]: 'available' },
      onRead: step === 'folder check' ? switchAwayAndBack : undefined,
      onRestore: step === 'archive restore attempt' ? switchAwayAndBack : undefined,
      onMove: step === 'first move' ? switchAwayAndBack : undefined,
    });

    expect(await relocateRestoredSessionIfDirectoryMissing('root', captureRuntimeInstance(), deps)).toEqual({ outcome: 'kept' });
    expect({ reads: reads.length, moves }).toEqual(step === 'first move'
      ? { reads: 3, moves: [{ id: 'child', from: WORKTREE, to: PROJECT }] }
      : { reads: 1, moves: [] });
  });

  test('a session whose folder still exists stays where it is', async () => {
    const { deps, moves } = setup({ sessions: [session('root')], availability: { [WORKTREE]: 'available', [PROJECT]: 'available' } });

    expect(await relocateRestoredSessionIfDirectoryMissing('root', captureRuntimeInstance(), deps)).toEqual({ outcome: 'kept' });
    expect(moves).toEqual([]);
  });

  test('an unknown answer is not proof the folder is gone', async () => {
    const { deps, moves } = setup({ sessions: [session('root')], availability: { [PROJECT]: 'available' } });

    expect(await relocateRestoredSessionIfDirectoryMissing('root', captureRuntimeInstance(), deps)).toEqual({ outcome: 'kept' });
    expect(moves).toEqual([]);
  });

  test('moves the session and its subsessions in that folder to the project root, deepest first', async () => {
    const sessions = [
      session('root'),
      session('child', { parentID: 'root' }),
      session('grandchild', { parentID: 'child' }),
      session('elsewhere', { parentID: 'root', directory: '/other' }),
    ];
    const { deps, moves } = setup({ sessions, availability: { [WORKTREE]: 'missing', [PROJECT]: 'available' } });

    expect(await relocateRestoredSessionIfDirectoryMissing('root', captureRuntimeInstance(), deps)).toEqual({ outcome: 'moved', projectRoot: PROJECT });
    expect(moves).toEqual([
      { id: 'grandchild', from: WORKTREE, to: PROJECT },
      { id: 'child', from: WORKTREE, to: PROJECT },
      { id: 'root', from: WORKTREE, to: PROJECT },
    ]);
  });

  test('without a known, existing project root nothing moves', async () => {
    const noProject = setup({ sessions: [session('root')], availability: { [WORKTREE]: 'missing' }, projectRoot: null });
    expect(await relocateRestoredSessionIfDirectoryMissing('root', captureRuntimeInstance(), noProject.deps)).toEqual({ outcome: 'kept' });

    const goneProject = setup({ sessions: [session('root')], availability: { [WORKTREE]: 'missing', [PROJECT]: 'missing' } });
    expect(await relocateRestoredSessionIfDirectoryMissing('root', captureRuntimeInstance(), goneProject.deps)).toEqual({ outcome: 'kept' });
    expect([...noProject.moves, ...goneProject.moves]).toEqual([]);
  });

  test('a rejected move is reported, not swallowed', async () => {
    const { deps } = setup({ sessions: [session('root')], availability: { [WORKTREE]: 'missing', [PROJECT]: 'available' }, failMove: true });

    const result = await relocateRestoredSessionIfDirectoryMissing('root', captureRuntimeInstance(), deps);
    expect(result.outcome).toBe('failed');
  });

  test('keeps a subsession whose worktree another restore brought back meanwhile', async () => {
    const { deps, moves } = setup({ sessions: [session('root')], availability: { [PROJECT]: 'available' } });
    let restoredByAnother = false;
    deps.getDirectoryAvailability = async (directory: string) => (directory === WORKTREE && !restoredByAnother ? 'missing' : 'available');
    // No archive left for it: the restore that ran first closed it.
    deps.restoreArchivedWorktree = async () => {
      restoredByAnother = true;
      return false;
    };
    expect(await relocateRestoredSessionIfDirectoryMissing('root', captureRuntimeInstance(), deps)).toEqual({ outcome: 'kept' });
    expect(moves).toEqual([]);
  });

  test('restores the archived worktree of a session archived with it, instead of moving it', async () => {
    const { deps, moves } = setup({ sessions: [session('root')], availability: { [WORKTREE]: 'missing', [PROJECT]: 'available' }, archived: true });
    expect(await relocateRestoredSessionIfDirectoryMissing('root', captureRuntimeInstance(), deps)).toEqual({ outcome: 'worktreeRestored' });
    expect(moves).toEqual([]);
  });
});
