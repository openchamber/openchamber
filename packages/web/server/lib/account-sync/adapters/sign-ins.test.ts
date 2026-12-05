import fs from 'node:fs/promises';
import path from 'node:path';

import { expect, it } from 'vitest';

import { createGitHubAuthStore } from '../../github/auth.js';
import { createSourceControlAuthStore } from '../../source-control/auth-storage.js';
import { adapterTest, assertRoundTrip } from '../test-support/adapter-test.js';
import { createSignInsAdapter } from './sign-ins.js';

const test = adapterTest();
const namespace = 'sign-ins';
const fixture = async (name: string) => {
  const machine = await test.machine(name);
  const filePath = path.join(machine.dataDir, 'github-auth.json');
  const github = createGitHubAuthStore({ filePath });
  const sourceControl = createSourceControlAuthStore({ filePath: path.join(machine.dataDir, 'source-control-auth.json') });
  const adapter = createSignInsAdapter({ ...machine, github, sourceControl, watchCredentials: () => () => {} });
  const engine = machine.engine(adapter);
  const signIn = (id: number, login: string) => github.setAccount({ accessToken: 'fixture-oauth-token', source: 'oauth', user: { id, login }, scope: '', tokenType: 'bearer' });
  return { ...machine, adapter, engine, filePath, github, signIn, sync: () => engine.syncNamespace(namespace) };
};

it('round trips only login metadata', async () => {
  const a = await fixture('a');
  const b = await fixture('b');
  await a.signIn(1, 'sample');
  const listing = await a.adapter.list();
  const key = listing.items[0]?.key;
  if (!key) throw new Error('Test login is unavailable');
  const { item } = await assertRoundTrip(a.adapter, b.adapter, key);
  expect(Buffer.from(item.body).toString()).not.toContain('fixture-oauth-token');
  expect(await b.adapter.missing()).toMatchObject([{ provider: 'github', label: 'sample', devices: [a.deviceId],
    action: { type: 'source-control', provider: 'github', instance: 'github.com' } }]);
  expect(await b.github.listAccounts()).toEqual([]);
});

it('tracks both devices, treats read failure as incomplete and removes only the signed-out entry', async () => {
  const a = await fixture('a');
  const b = await fixture('b');
  const c = await fixture('c');
  const aLogin = await a.signIn(2, 'shared');
  await a.sync();
  await b.sync();
  const renamed = await a.signIn(2, 'renamed');
  await a.github.removeAccountForHost('github.com', aLogin.credentialId);
  await a.sync();
  await b.sync();
  expect(await b.adapter.missing()).toMatchObject([{ provider: 'github', label: 'renamed' }]);
  await b.signIn(2, 'shared');
  await b.signIn(3, 'another');
  await b.sync();
  await a.sync();
  expect(await a.adapter.missing()).toMatchObject([{ provider: 'github', label: 'another' }]);
  const valid = await fs.readFile(a.filePath);
  await fs.writeFile(a.filePath, '{broken');
  await a.sync();
  expect(test.server().rows(namespace).some(({ deleted }) => deleted)).toBe(false);
  await fs.writeFile(a.filePath, valid);
  await a.github.removeAccountForHost('github.com', renamed.credentialId);
  await a.sync();
  await c.sync();
  expect(await c.adapter.missing()).toEqual(expect.arrayContaining([
    expect.objectContaining({ label: 'shared', devices: [b.deviceId] }),
    expect.objectContaining({ label: 'another', devices: [b.deviceId] }),
  ]));
  expect(test.server().rows(namespace).filter(({ deleted }) => deleted)).toHaveLength(1);
});
