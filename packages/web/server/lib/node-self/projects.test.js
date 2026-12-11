import { expect, test } from 'bun:test';
import { createNodeProjectsReader } from './projects.js';

const read = async (readRemotes) => (await createNodeProjectsReader({
  readProjects: async () => [{ path: '/home/me/app', label: null, icon: 'rocket', color: '#ff0000' }],
  readRemotes,
  readDefaultBranch: async () => null,
  readWorktrees: async () => [],
})())[0];

test('a repository that could not be read says so, one with no remote does not', async () => {
  expect(await read(async () => { throw new Error('disk gone'); })).toMatchObject({ identity: null, identityUnread: true });
  expect(await read(async () => [])).toMatchObject({ identity: null, identityUnread: false });
  expect(await read(async () => [{ name: 'origin', fetchUrl: 'https://github.com/me/app.git' }])).toMatchObject({ identity: 'github.com/me/app', icon: 'rocket', color: '#ff0000' });
});
