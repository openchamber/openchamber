import { expect, test } from 'bun:test';
import { parseNodeMarks } from '@/lib/locations/nodes-store';
import { machineCheckoutScopesOf } from './machineProjects';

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

