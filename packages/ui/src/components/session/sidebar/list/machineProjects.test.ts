import { expect, test } from 'bun:test';
import { parseNodeMarks } from '@/lib/locations/nodes-store';
import { machineCheckoutScopesOf, machineWorksOf } from './machineProjects';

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
});

test('a worktree two checkouts list before its report belongs to the checkout that chose it, and to neither when none did', () => {
  const a = `/nodes/${ID}/srv/app`;
  const b = `/nodes/${ID}/srv/app-second`;
  const chosen = `/nodes/${ID}/srv/.wt/fix`;
  const shared = `/nodes/${ID}/srv/.wt/other`;
  const [mark] = parseNodeMarks([{
    id: ID, name: 'island', state: 'complete', conflicts: 0, reach: 'online', route: 'ssh', slots: null,
    projects: [
      { directory: a, path: '/srv/app', name: 'app', hubProjectDirectory: '/Users/me/app', worktrees: [chosen, shared] },
      { directory: b, path: '/srv/app-second', name: 'app', hubProjectDirectory: '/Users/me/app', worktrees: [chosen, shared] },
    ],
  }]) ?? [];
  if (!mark) throw new Error('mark did not parse');
  const withChoice = { ...mark, projects: mark.projects.map((project) => (project.directory === a ? { ...project, chosenWorktrees: [chosen] } : project)) };
  const { listedWorktrees } = machineWorksOf(new Map([[ID, withChoice]]), new Set(['/Users/me/app']));
  expect(listedWorktrees.get(chosen)?.projectDirectory).toBe(a);
  expect(listedWorktrees.has(shared)).toBe(false);
});
