import { expect, test } from 'bun:test';
import { parseNodeMarks } from '@/lib/locations/nodes-store';
import { createProjectIdFromPath } from '@/lib/projectId';
import { machineCheckoutScopesOf, machineWorksOf, unmatchedMachineProjects } from './machineProjects';

const ID = 'a1b2c3d4e5f6';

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
});

test("a machine's project that this computer does not have is listed as its own, until this computer gets the repository", () => {
  const listed = (reach: 'online' | 'unreachable', hubRoots: string[]) => {
    const marks = parseNodeMarks([{
      id: ID, name: 'island', state: 'complete', conflicts: 0, reach, route: 'ssh', slots: null,
      projects: [
        { directory: `/nodes/${ID}/srv/app`, path: '/srv/app', name: 'app', hubProjectDirectory: '/Users/me/app' },
        { directory: `/nodes/${ID}/srv/notes`, path: '/srv/notes', name: '' },
      ],
    }]) ?? [];
    return unmatchedMachineProjects(new Map(marks.map((mark) => [mark.id, mark])), new Set(hubRoots));
  };
  const entry = (path: string, label: string, online: boolean) => ({ id: createProjectIdFromPath(path), path, label, online });

  expect(listed('online', [])).toEqual([
    entry(`/nodes/${ID}/srv/app`, 'app', true),
    entry(`/nodes/${ID}/srv/notes`, 'notes', true),
  ]);
  expect(listed('online', ['/Users/me/app'])).toEqual([entry(`/nodes/${ID}/srv/notes`, 'notes', true)]);
  expect(listed('unreachable', ['/Users/me/app'])).toEqual([entry(`/nodes/${ID}/srv/notes`, 'notes', false)]);
});
