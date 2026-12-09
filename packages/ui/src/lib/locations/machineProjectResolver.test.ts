import { describe, expect, test } from 'bun:test';
import { createMachineWorktreeIndex } from './machineProjectResolver';
import { createSessionOwnershipIndex } from '@/components/session/sidebar/sessions/sessionOwnership';
import type { Session } from '@/lib/opencode/model';
import { applyNodeMarks, machineProjectOfSession, noteMachineWorktrees, parseNodeMarks, useNodesStore } from './nodes-store';

const ID = 'a1b2c3d4e5f6';
const root = (path: string) => `/nodes/${ID}${path}`;
const session = (id: string, directory: string, projectID: string): Session => ({
  id, directory, projectID, title: id, cost: 0,
  tokens: { input: 0, output: 0, reasoning: 0, cache: { read: 0, write: 0 } }, time: { created: 1, updated: 1 },
});

const sidebarAndPanel = (sessions: Session[], worktree: Session, listed: Session[] = [...sessions, worktree], appWorktrees: string[] = [], noted: string[] = []) => {
  const projects = [{ directory: root('/home/me/app'), path: '/home/me/app', name: 'app', worktrees: appWorktrees }, { directory: root('/srv/app-copy'), path: '/srv/app-copy', name: 'app-copy' }];
  applyNodeMarks(parseNodeMarks([{ id: ID, name: 'island', state: 'complete', conflicts: 0, reach: 'online', route: 'ssh', slots: null, projects }]));
  if (noted.length > 0) noteMachineWorktrees(root('/home/me/app'), noted);
  const mark = useNodesStore.getState().nodes.get(ID) ?? null;
  const sidebarProjects = projects.map((project) => ({ id: project.name, normalizedPath: project.directory }));
  const nodeWorks = (mark?.projects ?? []).map((project) => ({ nodeId: ID, directory: project.directory, projectDirectory: project.directory, worktrees: project.worktrees }));
  const owner = createSessionOwnershipIndex(listed, sidebarProjects, new Map(), false, [], [], [], undefined, nodeWorks, [...sessions, worktree]).bySessionId.get(worktree.id);
  useNodesStore.getState().resetForRuntimeSwitch();
  return { sidebar: owner?.projectId ?? null, panel: machineProjectOfSession(mark, worktree, [...sessions, worktree])?.name ?? null };
};

describe('the project of a machine worktree outside every marked folder', () => {
  const worktree = session('wt', root('/home/me/.wt/app-fix'), 'oc-app');

  test('is the one marked project that holds sessions of the same OpenCode project, in the sidebar and the panel alike', () => {
    expect(sidebarAndPanel([session('a', root('/home/me/app'), 'oc-app')], worktree)).toEqual({ sidebar: 'app', panel: 'app' });
  });

  test('is no project when two checkouts of the same repository both hold such sessions, in the sidebar and the panel alike', () => {
    expect(sidebarAndPanel([
      session('a', root('/home/me/app'), 'oc-app'),
      session('b', root('/srv/app-copy/src'), 'oc-app'),
    ], worktree)).toEqual({ sidebar: null, panel: null });
  });

  test("is the checkout the machine lists the worktree under, before any other session ties them, in the sidebar and the panel alike", () => {
    expect(sidebarAndPanel([], worktree, [worktree], [root('/home/me/.wt/app-fix')])).toEqual({ sidebar: 'app', panel: 'app' });
  });

  test('is the checkout a worktree was just made or listed for, before the machine lists it', () => {
    expect(sidebarAndPanel([], worktree, [worktree], [], [root('/home/me/.wt/app-fix')])).toEqual({ sidebar: 'app', panel: 'app' });
    expect(sidebarAndPanel([], worktree, [worktree])).toEqual({ sidebar: null, panel: null });
  });

  test('is the project whose listed worktree holds a session of the same OpenCode project, when the worktree itself is gone', () => {
    const elsewhere = session('b', root('/home/me/.wt/other'), 'oc-app');
    expect(sidebarAndPanel([elsewhere], worktree, [elsewhere, worktree], [root('/home/me/.wt/other')])).toEqual({ sidebar: 'app', panel: 'app' });
  });

  test('reads the same sessions in both places, also when the sidebar lists only some of them', () => {
    expect(sidebarAndPanel([session('a', root('/home/me/app'), 'oc-app')], worktree, [worktree])).toEqual({ sidebar: 'app', panel: 'app' });
  });
});

describe('the checkout a machine worktree belongs to', () => {
  const frontend = root('/repo/frontend');
  const backend = root('/repo/backend');
  const fix = root('/wt/fix');

  test('is unknown while two checkouts of one repository both list it, and the one it was made or picked from once that is known', () => {
    const listed = [{ directory: frontend, worktrees: [fix] }, { directory: backend, worktrees: [fix] }];
    expect(createMachineWorktreeIndex(listed).checkoutOf(`${fix}/backend`)).toBeNull();
    expect(createMachineWorktreeIndex([listed[0], { ...listed[1], chosenWorktrees: [fix] }].reverse()).checkoutOf(`${fix}/backend`)).toBe(backend);
    expect(createMachineWorktreeIndex([{ directory: backend, worktrees: [fix] }]).rootOf(`${fix}/backend/src`)).toBe(fix);
  });

  test('groups sessions in the worktree and in its subfolders as one work of that worktree', () => {
    applyNodeMarks(parseNodeMarks([{ id: ID, name: 'island', state: 'complete', conflicts: 0, reach: 'online', route: 'ssh', slots: null, projects: [{ directory: backend, path: '/repo/backend', name: 'backend', worktrees: [fix] }] }]));
    const mark = useNodesStore.getState().nodes.get(ID);
    useNodesStore.getState().resetForRuntimeSwitch();
    const nodeWorks = (mark?.projects ?? []).map((project) => ({ nodeId: ID, directory: project.directory, projectDirectory: project.directory, worktrees: project.worktrees }));
    const sessions = [session('top', fix, 'oc-repo'), session('sub', `${fix}/backend`, 'oc-repo')];
    const index = createSessionOwnershipIndex(sessions, [{ id: 'backend', normalizedPath: backend }], new Map(), false, [], [], [], undefined, nodeWorks, sessions);
    expect(sessions.map((entry) => index.bySessionId.get(entry.id)?.scopeDirectory)).toEqual([fix, fix]);
  });
});
