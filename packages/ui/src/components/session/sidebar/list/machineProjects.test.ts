import { expect, test } from 'bun:test';
import { parseNodeMarks } from '@/lib/locations/nodes-store';
import { createProjectIdFromPath } from '@/lib/projectId';
import { hiddenSidebarMachineIds, hiddenSidebarMachineServerIds, isSidebarMachineDirectoryShown, remoteSessionsWithoutHiddenMachines, visibleSidebarMachineNodes } from './sidebarMachineVisibility';
import { machineCheckoutScopesOf, machineWorksOf, unmatchedMachineProjects } from './machineProjects';

const ID = 'a1b2c3d4e5f6';
const OTHER = 'b2c3d4e5f6a1';

test("a project's folder scopes on other machines are the checkouts the sidebar files under it", () => {
  const marks = parseNodeMarks([{
    id: ID, name: 'island', state: 'complete', conflicts: 0, reach: 'online', route: 'ssh', slots: null,
    projects: [
      { directory: `/nodes/${ID}/srv/app`, path: '/srv/app', name: 'app', hubProjectDirectory: '/Users/me/app-closed', hubProjectDirectories: ['/Users/me/app'] },
      { directory: `/nodes/${ID}/srv/tool`, path: '/srv/tool', name: 'tool', hubProjectDirectory: '/Users/me/tool' },
    ],
  }]) ?? [];
  const nodes = new Map(marks.map((mark) => [mark.id, mark]));
  expect(machineCheckoutScopesOf(nodes, ['/Users/me/app', '/Users/me/tool'], '/Users/me/app')).toEqual([`/nodes/${ID}/srv/app`]);
  expect(machineCheckoutScopesOf(nodes, ['/Users/me/tool'], '/Users/me/app')).toEqual([]);

  const hidden = machineWorksOf(nodes, new Set(['/Users/me/app']), false);
  expect(hidden.worksByProject.size).toBe(0);
  expect(hidden.ownership).toEqual([]);
  expect(hidden.hiddenFolderScopes.get('/Users/me/app')).toEqual([{ scopeKey: `/nodes/${ID}/srv/app`, directory: `/nodes/${ID}/srv/app` }]);
  expect(hidden.hiddenFolderScopes.has('/Users/me/tool')).toBe(false);

  const oneHidden = machineWorksOf(nodes, new Set(['/Users/me/app']), true, new Set([ID]));
  expect(oneHidden.worksByProject.size).toBe(0);
  expect(oneHidden.ownership).toEqual([]);
  expect(oneHidden.hiddenFolderScopes.get('/Users/me/app')).toEqual([{ scopeKey: `/nodes/${ID}/srv/app`, directory: `/nodes/${ID}/srv/app` }]);
});

test("a machine's project that this computer does not have is listed as its own, until this computer gets the repository", () => {
  const listed = (reach: 'online' | 'unreachable', hubRoots: string[], hiddenMachineIds?: ReadonlySet<string>) => {
    const marks = parseNodeMarks([{
      id: ID, name: 'island', state: 'complete', conflicts: 0, reach, route: 'ssh', slots: null,
      projects: [
        { directory: `/nodes/${ID}/srv/app`, path: '/srv/app', name: 'app', hubProjectDirectory: '/Users/me/app' },
        { directory: `/nodes/${ID}/srv/notes`, path: '/srv/notes', name: '' },
      ],
    }]) ?? [];
    return unmatchedMachineProjects(new Map(marks.map((mark) => [mark.id, mark])), new Set(hubRoots), hiddenMachineIds);
  };
  const entry = (path: string, label: string, online: boolean) => ({ id: createProjectIdFromPath(path), path, label, online });

  expect(listed('online', [])).toEqual([
    entry(`/nodes/${ID}/srv/app`, 'app', true),
    entry(`/nodes/${ID}/srv/notes`, 'notes', true),
  ]);
  expect(listed('online', ['/Users/me/app'])).toEqual([entry(`/nodes/${ID}/srv/notes`, 'notes', true)]);
  expect(listed('online', ['/Users/me/app'], new Set([ID]))).toEqual([]);
  expect(listed('unreachable', ['/Users/me/app'])).toEqual([entry(`/nodes/${ID}/srv/notes`, 'notes', false)]);
});

test('machines turned off in the sidebar are hidden from projects, sessions and the machine list', () => {
  const nodes = new Map(parseNodeMarks([
    { id: ID, name: 'island', serverId: 'srv-island', state: 'complete', reach: 'online', showInSidebar: false, projects: [] },
    { id: OTHER, name: 'studio', serverId: 'srv-studio', state: 'complete', reach: 'online', projects: [] },
  ])!.map((mark) => [mark.id, mark]));

  expect([...hiddenSidebarMachineIds(nodes)]).toEqual([ID]);
  expect([...hiddenSidebarMachineServerIds(nodes, new Set([ID]))]).toEqual(['srv-island']);
  expect([...visibleSidebarMachineNodes(nodes, true, new Set([ID])).keys()]).toEqual([OTHER]);
  expect([...visibleSidebarMachineNodes(nodes, false, new Set([ID])).keys()]).toEqual([]);
  expect([...visibleSidebarMachineNodes(nodes, true, new Set()).keys()]).toEqual([ID, OTHER]);
  expect(isSidebarMachineDirectoryShown(`/nodes/${ID}/srv/app`, true, new Set([ID]))).toBe(false);
  expect(isSidebarMachineDirectoryShown(`/nodes/${OTHER}/srv/app`, true, new Set([ID]))).toBe(true);
  expect(isSidebarMachineDirectoryShown(`/nodes/${ID}/srv/app`, false, new Set([ID]))).toBe(false);
  expect(isSidebarMachineDirectoryShown('/Users/me/app', true, new Set([ID]))).toBe(true);
});

test('account-synced remote sessions of a hidden machine stay out of the sidebar while the others remain', () => {
  const remoteSessions = new Map([['/Users/me/app', new Map([
    ['hidden-pin', { id: 'hidden-pin', title: 'Hidden pin', machineName: 'island', serverId: 'srv-island', pin: { at: 2, list: null } }],
    ['visible-pin', { id: 'visible-pin', title: 'Visible pin', machineName: 'studio', serverId: 'srv-studio', pin: { at: 1, list: null } }],
  ])]]);
  expect([...remoteSessionsWithoutHiddenMachines(remoteSessions, new Set(['srv-island']))?.get('/Users/me/app')?.keys() ?? []]).toEqual(['visible-pin']);
  expect(remoteSessionsWithoutHiddenMachines(remoteSessions, new Set())?.get('/Users/me/app')?.size).toBe(2);
  expect(remoteSessionsWithoutHiddenMachines(undefined, new Set(['srv-island']))).toBeUndefined();
});
