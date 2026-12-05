import { describe, expect, test } from 'bun:test';
import type { NodeMark } from '@/lib/locations/nodes-store';
import { createProjectIdFromPath } from '@/lib/projectId';
import { machineSectionsOf, machineWorksOf, unmatchedMachineProjects, withMachineSectionsCollapsedByDefault } from './machineProjects';

const ISLAND = 'a1b2c3d4e5f6';
const ATTIC = '0f0f0f0f0f0f';

const node = (id: string, name: string, projects: NodeMark['projects']): NodeMark => ({
  id, name, state: 'complete', conflicts: 0, reach: 'online', route: 'ssh', slots: null, projects,
});
const project = (id: string, path: string, hubProjectDirectory: string | null): NodeMark['projects'][number] => ({
  directory: `/nodes/${id}${path}`, path, name: path.split('/').pop() ?? '', identity: null, hubProjectDirectory,
});

const nodes = new Map([
  [ATTIC, node(ATTIC, 'attic', [project(ATTIC, '/srv/app', '/Users/me/app')])],
  [ISLAND, node(ISLAND, 'island', [
    project(ISLAND, '/home/me/app', '/Users/me/app/'),
    project(ISLAND, '/home/me/tool', null),
    project(ISLAND, '/home/me/gone', '/Users/me/closed'),
  ])],
]);
const hubRoots = new Set(['/Users/me/app']);

describe('machine projects in the sidebar', () => {
  test('a matched project is a work under the hub project, ordered by machine name', () => {
    const { worksByProject, ownership } = machineWorksOf(nodes, hubRoots);
    expect(worksByProject.get('/Users/me/app')).toEqual([
      { nodeId: ATTIC, name: 'attic', directory: `/nodes/${ATTIC}/srv/app`, worktree: false },
      { nodeId: ISLAND, name: 'island', directory: `/nodes/${ISLAND}/home/me/app`, worktree: false },
    ]);
    expect(ownership.find((work) => work.directory.endsWith('/tool'))?.projectDirectory).toBe(`/nodes/${ISLAND}/home/me/tool`);
  });

  test('an unmatched project, or one whose hub project is not registered, is a project of its own with the machine on it', () => {
    expect(unmatchedMachineProjects(nodes, hubRoots)).toEqual([
      { id: createProjectIdFromPath(`/nodes/${ISLAND}/home/me/tool`), path: `/nodes/${ISLAND}/home/me/tool`, label: 'tool', normalizedPath: `/nodes/${ISLAND}/home/me/tool`, machine: { nodeId: ISLAND, name: 'island' } },
      { id: createProjectIdFromPath(`/nodes/${ISLAND}/home/me/gone`), path: `/nodes/${ISLAND}/home/me/gone`, label: 'gone', normalizedPath: `/nodes/${ISLAND}/home/me/gone`, machine: { nodeId: ISLAND, name: 'island' } },
    ]);
  });

  test('a machine section keeps the projects without work and disappears when all have moved out', () => {
    const projects = [
      { id: 'local' },
      { id: 'tool', machine: { nodeId: ISLAND, name: 'island' } },
      { id: 'gone', machine: { nodeId: ISLAND, name: 'island' } },
      { id: 'busy', machine: { nodeId: ATTIC, name: 'attic' } },
    ];
    expect(machineSectionsOf(projects, (id) => id === 'gone' || id === 'busy')).toEqual([{ nodeId: ISLAND, name: 'island', projectIds: ['tool'] }]);
  });

  test('a machine section starts folded and a stored key means the user opened it', () => {
    const stored = new Set(['work', 'section:node:b']);
    const shown = withMachineSectionsCollapsedByDefault(stored, ['section:node:a', 'section:node:b']);
    expect([...shown].sort()).toEqual(['section:node:a', 'work']);
    expect(withMachineSectionsCollapsedByDefault(stored, [])).toBe(stored);
  });
});
