import { expect, test } from 'bun:test';
import { createNodeProjectsReader } from './projects.js';

const read = async (readRemotes, readWorktrees = async () => [], readPrefix = async () => '') => (await createNodeProjectsReader({
  readProjects: async () => [{ path: '/home/me/app', label: null, icon: 'rocket', color: '#ff0000' }],
  readCheckout: async () => undefined,
  readRemotes,
  readPrefix,
  readDefaultBranch: async () => null,
  readWorktrees,
})())[0];

test('a repository that could not be read says so, one with no remote does not', async () => {
  const unreadable = await read(async () => { throw new Error('disk gone'); }, undefined, async () => { throw new Error('disk gone'); });
  expect(unreadable).toMatchObject({ identity: null, identityUnread: true });
  expect(unreadable).not.toHaveProperty('prefix');
  expect(await read(async () => [])).toMatchObject({ identity: null, identityUnread: false, prefix: '' });
  expect(await read(async () => [], undefined, async () => 'docs')).toMatchObject({ prefix: 'docs' });
  expect(await read(async () => [{ name: 'origin', fetchUrl: 'https://github.com/me/app.git' }])).toMatchObject({ identity: 'github.com/me/app', icon: 'rocket', color: '#ff0000' });
});

test('a failed worktree listing is distinct from a repository with no linked worktrees', async () => {
  expect(await read(async () => [], async () => { throw new Error('cannot read pins'); })).toMatchObject({ worktrees: [], worktreesUnread: true });
  expect(await read(async () => [])).not.toHaveProperty('worktreesUnread');
});
