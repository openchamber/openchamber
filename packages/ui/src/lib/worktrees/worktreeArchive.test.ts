import { beforeEach, describe, expect, mock, test } from 'bun:test';
import { Window } from 'happy-dom';
import type { Session } from '@/lib/opencode/model';
import type { WorktreeMetadata } from '@/types/worktree';
import { GitWorktreeRequestError, type GitWorktreeArchive } from '@/lib/api/types';

const archivedSessionIds: string[][] = [];
const restoredSessionIds: string[][] = [];
const worktreeArchives: Array<{ sessionIds: string[] }> = [];
const teardowns: Array<{ projectDirectory: string; directory: string; teardownCommand: string }> = [];
let runTeardown: () => Promise<void> = async () => undefined;
const teardownAsks: Array<boolean | undefined> = [];
let resolveTeardown: () => Promise<string | undefined> = async () => undefined;
let canArchive = false;
let restoreArchive: () => Promise<{ id: string; conflicts: boolean }> = async () => ({ id: 'a1', conflicts: false });
let listArchives: () => Promise<GitWorktreeArchive[]> = async () => [];
const removedWorktrees: string[] = [];
const movedSessions: string[] = [];
let archiveListReads = 0;
let statusReads = 0;
let removal: () => Promise<void> = async () => undefined;
let setupLookup: () => Promise<string[] | null> = async () => [];
let createCheckout: () => Promise<WorktreeMetadata> = async () => restoredWorktree;
let checkoutsCreated = 0;
let restoreRequests = 0;
let statusFiles: Array<{ path: string; index: string; working_dir: string }> = [];

type ProjectRef = { id: string; path: string };

mock.module('@/lib/worktrees/worktreeManager', () => ({
  resolveWorktreeTeardownCommand: (_project: ProjectRef, _worktree: WorktreeMetadata, options?: { ask?: boolean }) => {
    teardownAsks.push(options?.ask);
    return resolveTeardown();
  },
  archiveProjectWorktree: async (_project: ProjectRef, _worktree: WorktreeMetadata, input: { sessionIds: string[] }) => {
    worktreeArchives.push({ sessionIds: input.sessionIds });
    return { id: 'a1' };
  },
  createWorktree: () => {
    checkoutsCreated += 1;
    return createCheckout();
  },
  listProjectWorktrees: async () => [],
  removeProjectWorktree: async (_project: ProjectRef, removed: WorktreeMetadata) => {
    removedWorktrees.push(removed.path);
    await removal();
  },
}));

const actualSessionActions = await import('@/sync/session-actions');
mock.module('@/sync/session-actions', () => ({
  ...actualSessionActions,
  archiveSessions: async (ids: string[]) => {
    archivedSessionIds.push(ids);
    return { archivedIds: ids, failedIds: [] };
  },
  unarchiveSessions: async (ids: string[]) => {
    restoredSessionIds.push(ids);
    return { failedIds: [] };
  },
  moveSessionToDirectory: async (moved: Session, _from: string, to: string) => {
    movedSessions.push(moved.id);
    return to;
  },
}));

mock.module('@/lib/gitApi', () => ({
  canArchiveWorktrees: () => canArchive,
  getGitStatus: async () => {
    statusReads += 1;
    return { files: statusFiles };
  },
  git: {
    worktree: {
      listArchives: () => {
        archiveListReads += 1;
        return listArchives();
      },
      restoreArchive: () => {
        restoreRequests += 1;
        return restoreArchive();
      },
      teardown: async (projectDirectory: string, payload: { directory: string; teardownCommand: string }) => {
        teardowns.push({ projectDirectory, ...payload });
        await runTeardown();
        return true;
      },
    },
  },
}));
mock.module('@/lib/sharedTrustConfirmation', () => ({ resolveWorktreeSetupCommandsOrCancel: () => setupLookup() }));

// The module subscribes to runtime switches at import, which needs a window.
const dom = new Window({ url: 'http://instance-a.test' });
for (const [name, value] of Object.entries({ window: dom, CustomEvent: dom.CustomEvent })) {
  Object.defineProperty(globalThis, name, { configurable: true, writable: true, value });
}

const { archiveWorktreeWork, restoreArchivedWorktree, takeRestoredWorktree } = await import('./worktreeArchive');
const { captureRuntimeInstance, getRuntimeKey, switchRuntimeEndpoint } = await import('@/lib/runtime-switch');
const { useGlobalSessionsStore } = await import('@/stores/useGlobalSessionsStore');

const project = { id: 'project', path: '/repo' };
const worktree: WorktreeMetadata = { path: '/repo-feature', branch: 'feature', projectDirectory: '/repo', label: 'feature' };
const restoredWorktree: WorktreeMetadata = { path: '/worktrees/notes', branch: 'notes', projectDirectory: '/repo', label: 'notes' };
const archive: GitWorktreeArchive = {
  id: 'a1',
  ref: 'refs/openchamber/archive/a1',
  commit: 'c1',
  head: 'h1',
  path: '/worktrees/notes',
  branch: 'notes',
  branchExists: true,
  title: '',
  archivedAt: 1,
  sessionIds: [],
};
const session: Session = {
  id: 'ses_1',
  projectID: 'project',
  directory: '/repo-feature',
  title: 'Feature',
  cost: 0,
  tokens: { input: 0, output: 0, reasoning: 0, cache: { read: 0, write: 0 } },
  time: { created: 1, updated: 1 },
};

describe('archiveWorktreeWork teardown', () => {
  beforeEach(() => {
    archivedSessionIds.length = 0;
    restoredSessionIds.length = 0;
    worktreeArchives.length = 0;
    teardownAsks.length = 0;
    teardowns.length = 0;
    runTeardown = async () => undefined;
  });

  test('a pass nobody started leaves the sessions alone when the shared teardown is not trusted', async () => {
    resolveTeardown = () => Promise.reject(new Error('The repository\'s teardown commands are not trusted yet'));

    await expect(archiveWorktreeWork({ project, worktree, sessions: [session], askForTrust: false })).rejects.toThrow('not trusted yet');

    expect(teardownAsks).toEqual([false]);
    expect(archivedSessionIds).toEqual([]);
    expect(restoredSessionIds).toEqual([]);
    expect(worktreeArchives).toEqual([]);
  });

  test('a failing teardown archives and restores nothing', async () => {
    resolveTeardown = async () => 'docker compose down';
    runTeardown = () => Promise.reject(new Error('stack still running'));

    await expect(archiveWorktreeWork({ project, worktree, sessions: [session], askForTrust: false })).rejects.toThrow('stack still running');

    expect(archivedSessionIds).toEqual([]);
    expect(restoredSessionIds).toEqual([]);
    expect(worktreeArchives).toEqual([]);
  });

  test('Done runs the teardown before any session is archived, then archives the worktree', async () => {
    const order: string[] = [];
    resolveTeardown = async () => 'docker compose down';
    runTeardown = async () => {
      order.push(`teardown, ${archivedSessionIds.length} sessions archived`);
    };

    await archiveWorktreeWork({ project, worktree, sessions: [session] });

    expect(order).toEqual(['teardown, 0 sessions archived']);
    expect(teardownAsks).toEqual([undefined]);
    expect(teardowns).toEqual([{ projectDirectory: '/repo', directory: '/repo-feature', teardownCommand: 'docker compose down' }]);
    expect(archivedSessionIds).toEqual([['ses_1']]);
    expect(worktreeArchives).toEqual([{ sessionIds: ['ses_1'] }]);
  });

  test('nothing to tear down archives without a teardown request', async () => {
    resolveTeardown = async () => undefined;

    await archiveWorktreeWork({ project, worktree, sessions: [session] });

    expect(teardowns).toEqual([]);
    expect(worktreeArchives).toEqual([{ sessionIds: ['ses_1'] }]);
  });
});

describe('restoreArchivedWorktree after a failed restore request', () => {
  beforeEach(() => {
    canArchive = true;
    removedWorktrees.length = 0;
    statusFiles = [];
  });

  test('a lost reply after the server consumed the archive keeps the restored worktree', async () => {
    restoreArchive = () => Promise.reject(new TypeError('Failed to fetch'));
    listArchives = async () => [];

    const result = await restoreArchivedWorktree({ project, archive, isCurrent: () => true });

    expect(result).toMatchObject({ outcome: 'restored', worktree: restoredWorktree, conflicts: false });
    expect(removedWorktrees).toEqual([]);
  });

  test('a lost reply still reports the conflicts the server left in the restored worktree', async () => {
    restoreArchive = () => Promise.reject(new TypeError('Failed to fetch'));
    listArchives = async () => [];
    statusFiles = [{ path: 'README.md', index: 'U', working_dir: 'U' }];

    expect(await restoreArchivedWorktree({ project, archive, isCurrent: () => true })).toMatchObject({ outcome: 'restored', conflicts: true });
  });

  const cases: Array<[string, () => Promise<GitWorktreeArchive[]>]> = [
    ['the archive is still listed', async () => [archive]],
    ['the archives cannot be read', () => Promise.reject(new TypeError('Failed to fetch'))],
  ];
  for (const [when, list] of cases) {
    test(`a lost reply keeps the worktree and reports the failure when ${when}`, async () => {
      restoreArchive = () => Promise.reject(new TypeError('Failed to fetch'));
      listArchives = list;

      await expect(restoreArchivedWorktree({ project, archive, isCurrent: () => true })).rejects.toThrow('Failed to fetch');

      expect(removedWorktrees).toEqual([]);
    });
  }

  const refusals: Array<[string, GitWorktreeRequestError]> = [
    ['could not apply the archive', new GitWorktreeRequestError('WORKTREE_ARCHIVE_NOT_APPLIED', 'The archive is kept.', 409)],
    ['no longer has the archive', new GitWorktreeRequestError('WORKTREE_ARCHIVE_NOT_FOUND', 'Worktree archive not found', 404)],
  ];
  for (const [when, refusal] of refusals) {
    test(`a server that ${when} gets the new checkout removed`, async () => {
      restoreArchive = () => Promise.reject(refusal);
      listArchives = async () => [archive];

      await expect(restoreArchivedWorktree({ project, archive, isCurrent: () => true })).rejects.toThrow(refusal.message);

      expect(removedWorktrees).toEqual(['/worktrees/notes']);
    });
  }
});

// A restore belongs to the server visit it was started in: when its request
// answers after a switch away and back, it moves and restores no session,
// removes no checkout and reads no list again.
describe('restoreArchivedWorktree across a server switch', () => {
  beforeEach(() => {
    canArchive = true;
    removedWorktrees.length = 0;
    movedSessions.length = 0;
    restoredSessionIds.length = 0;
    archiveListReads = 0;
    statusReads = 0;
    removal = async () => undefined;
    setupLookup = async () => [];
    createCheckout = async () => restoredWorktree;
  });
  // A step of the restore held until `release`; `asking` settles once it was sent.
  const held = () => {
    let release: () => void = () => {};
    const released = new Promise<void>((resolve) => { release = resolve; });
    let asked: () => void = () => {};
    const asking = new Promise<void>((resolve) => { asked = resolve; });
    return { release, asking, hold: async () => { asked(); await released; } };
  };
  const switchAwayAndBack = () => {
    const homeKey = getRuntimeKey();
    switchRuntimeEndpoint({ apiBaseUrl: 'http://archive-b.test', runtimeKey: 'archive-b' });
    switchRuntimeEndpoint({ apiBaseUrl: '', runtimeKey: homeKey });
  };

  // A step that passed its own last check can still settle right before a
  // switch lands: the restore checks its visit again before the next request.
  for (const step of ['setup lookup', 'checkout creation'] as const) test(`a restore whose ${step} settles just before a switch away and back sends nothing more`, async () => {
    const settleBeforeSwitch = <T,>(value: T) => async () => {
      queueMicrotask(switchAwayAndBack);
      return value;
    };
    if (step === 'setup lookup') setupLookup = settleBeforeSwitch([]);
    else createCheckout = settleBeforeSwitch(restoredWorktree);
    const before = { checkouts: checkoutsCreated, restores: restoreRequests };

    expect(await restoreArchivedWorktree({ project, archive: { ...archive, id: `a-order-${step}` }, isCurrent: captureRuntimeInstance() })).toEqual({ outcome: 'cancelled' });
    expect({ checkouts: checkoutsCreated - before.checkouts, restores: restoreRequests - before.restores })
      .toEqual({ checkouts: step === 'setup lookup' ? 0 : 1, restores: 0 });
  });

  // A re-read that confirms the restore went through still marks the restored
  // worktree for its own server, so that server's merged cleanup leaves it alone.
  for (const step of ['checkout removal', 'archive re-read'] as const) test(`a failed restore whose ${step} answers after a switch away and back reads nothing more`, async () => {
    takeRestoredWorktree(restoredWorktree.path);
    const gate = held();
    if (step === 'checkout removal') {
      restoreArchive = () => Promise.reject(new GitWorktreeRequestError('WORKTREE_ARCHIVE_NOT_APPLIED', 'The archive is kept.', 409));
      removal = gate.hold;
    } else {
      restoreArchive = () => Promise.reject(new TypeError('Failed to fetch'));
      listArchives = async () => { await gate.hold(); return []; };
    }
    const restoring = restoreArchivedWorktree({ project, archive: { ...archive, id: `a-${step}` }, isCurrent: captureRuntimeInstance() });
    await gate.asking;
    const listReads = archiveListReads;
    switchAwayAndBack();
    gate.release();
    expect(await restoring).toEqual({ outcome: 'cancelled' });
    expect({ listReads: archiveListReads, statusReads, marked: takeRestoredWorktree(restoredWorktree.path) }).toEqual({ listReads, statusReads: 0, marked: step === 'archive re-read' });
  });

  test('a restore asked again after a switch away and back runs on its own, not joining the earlier one', async () => {
    const gate = held();
    let requests = 0;
    restoreArchive = async () => {
      requests += 1;
      if (requests === 1) await gate.hold();
      return { id: 'a-join', conflicts: false };
    };
    const joined = { ...archive, id: 'a-join' };
    const first = restoreArchivedWorktree({ project, archive: joined, isCurrent: captureRuntimeInstance() });
    await gate.asking;
    switchAwayAndBack();
    const second = restoreArchivedWorktree({ project, archive: joined, isCurrent: captureRuntimeInstance() });
    gate.release();
    expect({ first: await first, second: (await second).outcome, requests }).toEqual({ first: { outcome: 'cancelled' }, second: 'restored', requests: 2 });
  });

  test('a restore that answers after a switch marks the restored worktree only for its own server', async () => {
    const homeKey = getRuntimeKey();
    takeRestoredWorktree(restoredWorktree.path);
    const gate = held();
    restoreArchive = async () => {
      await gate.hold();
      return { id: 'a-marker', conflicts: false };
    };
    const restoring = restoreArchivedWorktree({ project, archive: { ...archive, id: 'a-marker' }, isCurrent: captureRuntimeInstance() });
    await gate.asking;
    switchRuntimeEndpoint({ apiBaseUrl: 'http://archive-b.test', runtimeKey: 'archive-b' });
    try {
      gate.release();
      expect(await restoring).toEqual({ outcome: 'cancelled' });
      expect(takeRestoredWorktree(restoredWorktree.path)).toBe(false);
    } finally {
      switchRuntimeEndpoint({ apiBaseUrl: '', runtimeKey: homeKey });
    }
    expect(takeRestoredWorktree(restoredWorktree.path)).toBe(true);
  });

  for (const answer of ['restores the archive', 'is refused'] as const) test(`a restore whose request ${answer} after a switch away and back does nothing more`, async () => {
    const archivedSession: Session = { ...session, id: 'ses_archived', directory: '/worktrees/notes-old', time: { created: 1, updated: 1, archived: 2 } };
    useGlobalSessionsStore.setState({ entityById: new Map([[archivedSession.id, archivedSession]]) });
    const gate = held();
    restoreArchive = async () => {
      await gate.hold();
      if (answer === 'is refused') throw new GitWorktreeRequestError('WORKTREE_ARCHIVE_NOT_APPLIED', 'The archive is kept.', 409);
      return { id: 'a1', conflicts: false };
    };
    const restoring = restoreArchivedWorktree({ project, archive: { ...archive, id: `a-${answer}`, path: '/worktrees/notes-old', sessionIds: [archivedSession.id] }, isCurrent: captureRuntimeInstance() });
    await gate.asking;
    switchAwayAndBack();
    gate.release();
    expect(await restoring).toEqual({ outcome: 'cancelled' });
    expect({ moved: movedSessions, restored: restoredSessionIds, removed: removedWorktrees, listReads: archiveListReads }).toEqual({ moved: [], restored: [], removed: [], listReads: 0 });
  });
});
