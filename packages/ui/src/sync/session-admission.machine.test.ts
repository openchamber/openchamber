import { afterEach, expect, test } from 'bun:test';
import { noteMachineWorktrees, parseNodeMarks, useNodesStore } from '@/lib/locations/nodes-store';
import { useProjectsStore } from '@/stores/useProjectsStore';
import { isMachineWorktreeOfProject, resolveProjectRefForWorktreeDirectory } from './session-admission';

const ISLAND = 'f0f00f5875a1';
const checkout = `/nodes/${ISLAND}/home/me/backend`;
const originalProjects = useProjectsStore.getState().projects;
const originalNodes = useNodesStore.getState();

afterEach(() => {
  useNodesStore.getState().resetForRuntimeSwitch();
  useProjectsStore.setState({ projects: originalProjects });
  useNodesStore.setState(originalNodes, true);
});

test("a machine worktree of a matched project starts from the machine's checkout, keeping this computer's project id", () => {
  useProjectsStore.setState({ projects: [{ id: 'hub', path: '/Users/me/frontend', addedAt: 1, lastOpenedAt: 1 }] });
  useNodesStore.getState().applyMarks(parseNodeMarks([{
    id: ISLAND, name: 'island', state: 'complete', conflicts: 0, reach: 'online', route: 'ssh', slots: null,
    projects: [{ directory: checkout, path: '/home/me/backend', name: 'backend', identity: null, hubProjectDirectory: '/Users/me/frontend' }],
  }]) ?? []);

  expect(resolveProjectRefForWorktreeDirectory(`${checkout}-fix`, 'hub')).toEqual({ id: 'hub', path: checkout });
  expect(resolveProjectRefForWorktreeDirectory('/Users/me/frontend-fix', 'hub')).toEqual({ id: 'hub', path: '/Users/me/frontend' });
  expect([`${checkout}-fix`, checkout, `${checkout}/src`, '/Users/me/frontend-fix'].map((directory) => isMachineWorktreeOfProject(directory, 'hub')))
    .toEqual([true, false, false, false]);
});

test('a machine worktree of a repository two checkouts share starts from the checkout it was made from', () => {
  useProjectsStore.setState({ projects: [{ id: 'hub', path: '/Users/me/repo', addedAt: 1, lastOpenedAt: 1 }] });
  const frontend = `/nodes/${ISLAND}/repo/frontend`;
  const shared = `/nodes/${ISLAND}/repo/backend`;
  const fix = `/nodes/${ISLAND}/wt/fix`;
  const project = (directory: string, name: string) => ({ directory, path: directory.slice(`/nodes/${ISLAND}`.length), name, identity: null, hubProjectDirectory: '/Users/me/repo', worktrees: [fix] });
  useNodesStore.getState().applyMarks(parseNodeMarks([{
    id: ISLAND, name: 'island', state: 'complete', conflicts: 0, reach: 'online', route: 'ssh', slots: null,
    projects: [project(frontend, 'frontend'), project(shared, 'backend')],
  }]) ?? []);

  expect(isMachineWorktreeOfProject(fix, 'hub')).toBe(false);
  noteMachineWorktrees(shared, [fix], 'chosen');
  expect(resolveProjectRefForWorktreeDirectory(fix, 'hub')).toEqual({ id: 'hub', path: shared });
  expect(isMachineWorktreeOfProject(fix, 'hub')).toBe(true);
});
