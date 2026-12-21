import { afterAll, beforeAll, beforeEach, describe, expect, test } from 'bun:test';
import { registerRuntimeAPIs } from '@/contexts/runtimeAPIRegistry';
import type { GitAPI, RuntimeAPIs } from '@/lib/api/types';
import { applyNodeMarks, parseNodeMarks } from '@/lib/locations/nodes-store';
import type { Session } from '@/lib/opencode/model';
import { createProjectIdFromPath } from '@/lib/projectId';
import { useDirectoryStore } from '@/stores/useDirectoryStore';
import { useGlobalSessionsStore } from '@/stores/useGlobalSessionsStore';
import { useProjectsStore } from '@/stores/useProjectsStore';
import { useUIStore } from '@/stores/useUIStore';
import { useSessionUIStore } from '@/sync/session-ui-store';

const createdIn: string[] = [];
const gitChecks: string[] = [];

// SAFETY: the create flow calls only the git methods answered below; any other one resolves to its directory.
const fakeGit = new Proxy({}, {
  get: (_target, name) => {
    if (name === 'then') return undefined;
    if (name === 'worktree') return {
      create: async (directory: string, payload: { name?: string; branchName?: string }) => {
        createdIn.push(directory);
        const branch = payload.branchName ?? payload.name ?? 'wt';
        return { head: 'abc', name: branch, branch, path: `${directory}/.oc/worktrees/${branch}` };
      },
    };
    if (name === 'checkIsGitRepository') return async (directory: string) => {
      gitChecks.push(directory);
      return true;
    };
    if (name === 'getGitBranches') return async () => ({ all: [], current: 'main', branches: {} });
    if (name === 'getGitStatus') return async () => ({ current: 'main', tracking: null, ahead: 0, behind: 0, files: [], isClean: true });
    return async (directory: string) => directory;
  },
}) as GitAPI;
const unavailable = (): never => { throw new Error('not used'); };
const apis: RuntimeAPIs = {
  runtime: { platform: 'web', isDesktop: false, isVSCode: false },
  get terminal() { return unavailable(); }, git: fakeGit,
  get files() { return unavailable(); }, get settings() { return unavailable(); },
  get permissions() { return unavailable(); }, get notifications() { return unavailable(); },
  get sourceControl() { return unavailable(); },
};

const { machineProjectInView } = await import('./machineProjectInView');
const { createWorktreeSession } = await import('@/lib/worktreeSessionCreator');
const { openNewWorktreeDialog } = await import('@/lib/paletteCommands');

const ID = 'f0f00f5875a1';
const NOTES = `/nodes/${ID}/home/me/notes`;
const REPO = `/nodes/${ID}/home/me/repo`;
const notes = { id: createProjectIdFromPath(NOTES), path: NOTES };

const reading = (currentDirectory: string, currentSessionId: string | null = null) => {
  useSessionUIStore.setState((state) => ({ currentSessionId, newSessionDraft: { ...state.newSessionDraft, open: false } }));
  useDirectoryStore.setState({ currentDirectory });
};
const drafting = (directoryOverride: string) => {
  useSessionUIStore.setState((state) => ({ newSessionDraft: { ...state.newSessionDraft, open: true, directoryOverride } }));
};
const marks = (reach: 'online' | 'offline') => applyNodeMarks(parseNodeMarks([{
  id: ID, state: 'complete', reach,
  projects: [
    { directory: NOTES, path: '/home/me/notes' },
    { directory: REPO, path: '/home/me/repo', hubProjectDirectory: '/Users/me/repo' },
  ],
}]));
// SAFETY: the resolver reads only the id, directory and OpenCode project of a session.
const session = (id: string, directory: string, projectID = 'oc-notes') => ({ id, directory, projectID, time: { created: 1, updated: 1 } }) as Session;

describe('machineProjectInView', () => {
  beforeEach(() => {
    useProjectsStore.setState({ projects: [{ id: 'repo', path: '/Users/me/repo' }], activeProjectId: 'repo' });
    useUIStore.setState({ worktreesPageProjectId: null, isNewWorktreeDialogOpen: false, newWorktreeDialogProject: null });
    useGlobalSessionsStore.getState().applySnapshot([], []);
    useSessionUIStore.setState((state) => ({ newSessionDraft: { ...state.newSessionDraft, open: false, directoryOverride: null } }));
    createdIn.length = 0;
    gitChecks.length = 0;
    marks('online');
  });

  test("the open session's or draft's machine project, or the registered project of the same repository at the machine's checkout", () => {
    reading(`${NOTES}/src`);
    expect(machineProjectInView()).toEqual(notes);

    reading(REPO);
    expect(machineProjectInView()).toEqual({ id: 'repo', path: REPO });
    reading('/Users/me/repo');
    expect(machineProjectInView()).toBeNull();

    drafting(NOTES);
    expect(machineProjectInView()).toEqual(notes);
  });

  test('a page over the chat hides the project behind it', () => {
    reading(NOTES);
    useUIStore.setState({ worktreesPageProjectId: 'repo' });
    expect(machineProjectInView()).toBeNull();
  });

  test("a session in a worktree the machine does not report belongs to the project of the machine's other sessions", () => {
    const worktree = `/nodes/${ID}/home/me/.wt/notes-fix`;
    useGlobalSessionsStore.getState().applySnapshot([session('in-project', NOTES), session('in-worktree', worktree)], []);
    reading(worktree);
    expect(machineProjectInView()).toEqual(notes);
    drafting(worktree);
    expect(machineProjectInView()).toEqual(notes);
  });

  test("the open session decides between two projects that used the same worktree folder", () => {
    const worktree = `/nodes/${ID}/home/me/.wt/reused`;
    useGlobalSessionsStore.getState().applySnapshot([
      session('other', REPO, 'oc-repo'), session('other-in-worktree', worktree, 'oc-repo'),
      session('in-project', NOTES), session('in-worktree', worktree),
    ], []);
    reading(worktree, 'in-worktree');
    expect(machineProjectInView()).toEqual(notes);
    reading(worktree, 'other-in-worktree');
    expect(machineProjectInView()).toEqual({ id: 'repo', path: REPO });
  });

  test('a machine folder no project resolves for still targets the machine, offline or unknown', () => {
    marks('offline');
    reading(REPO);
    expect(machineProjectInView()?.path).toBe(REPO);

    const elsewhere = '/nodes/0123456789ab/home/me/app';
    reading(elsewhere);
    expect(machineProjectInView()).toEqual({ id: createProjectIdFromPath(elsewhere), path: elsewhere });
  });
});

describe('New worktree from a machine session', () => {
  beforeAll(() => registerRuntimeAPIs(apis));
  afterAll(() => registerRuntimeAPIs(null));
  beforeEach(() => {
    useProjectsStore.setState({ projects: [{ id: 'repo', path: '/Users/me/repo' }], activeProjectId: 'repo' });
    useUIStore.setState({ worktreesPageProjectId: null, isNewWorktreeDialogOpen: false, newWorktreeDialogProject: null });
    useGlobalSessionsStore.getState().applySnapshot([], []);
    useSessionUIStore.getState().closeNewSessionDraft();
    createdIn.length = 0;
    gitChecks.length = 0;
    marks('online');
  });

  test("Quick worktree creates on the open session's machine, grouped under the registered project", async () => {
    reading(REPO);
    await createWorktreeSession(machineProjectInView());
    expect(gitChecks.length > 0 && gitChecks.every((directory) => directory === REPO)).toBe(true);
    expect(createdIn).toEqual([REPO]);
    expect(useSessionUIStore.getState().newSessionDraft.selectedProjectId).toBe('repo');
  });

  test('an offline machine is still the target; this computer gets no worktree', async () => {
    marks('offline');
    reading(REPO);
    await createWorktreeSession(machineProjectInView());
    expect(createdIn.every((directory) => directory === REPO)).toBe(true);
    expect(gitChecks).not.toContain('/Users/me/repo');
  });

  test("the New worktree dialog opens on the machine's checkout", () => {
    reading(REPO);
    openNewWorktreeDialog();
    expect(useUIStore.getState().newWorktreeDialogProject).toEqual({ id: 'repo', path: REPO });
  });

  test('a local session keeps the active project', async () => {
    reading('/Users/me/repo');
    await createWorktreeSession(machineProjectInView());
    expect(createdIn).toEqual(['/Users/me/repo']);
  });
});
