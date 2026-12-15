import { expect, test } from 'bun:test';
import { createNodeProjectsReader } from './projects.js';

const read = async (readRemotes, readWorktrees = async () => []) => (await createNodeProjectsReader({
  readProjects: async () => [{ path: '/home/me/app', label: null, icon: 'rocket', color: '#ff0000' }],
  readRemotes,
  readDefaultBranch: async () => null,
  readWorktrees,
})())[0];

test('a repository that could not be read says so, one with no remote does not', async () => {
  expect(await read(async () => { throw new Error('disk gone'); })).toMatchObject({ identity: null, identityUnread: true });
  expect(await read(async () => [])).toMatchObject({ identity: null, identityUnread: false });
  expect(await read(async () => [{ name: 'origin', fetchUrl: 'https://github.com/me/app.git' }])).toMatchObject({ identity: 'github.com/me/app', icon: 'rocket', color: '#ff0000' });
});

test('a failed worktree listing is distinct from a repository with no linked worktrees', async () => {
  expect(await read(async () => [], async () => { throw new Error('cannot read pins'); })).toMatchObject({ worktrees: [], worktreesUnread: true });
  expect(await read(async () => [])).not.toHaveProperty('worktreesUnread');
});
