import { execFileSync } from 'node:child_process';
import fs from 'node:fs/promises';
import path from 'node:path';

import { logicalKey } from '@openchamber/account-core';
import { expect, it } from 'vitest';

import { createManagedSshCredentialStore } from '../../git/ssh-credential-storage.js';
import { adapterTest, assertRoundTrip } from '../test-support/adapter-test.js';
import { createSshKeysAdapter } from './ssh-keys.js';

const test = adapterTest();
const namespace = 'ssh-keys';
const fixture = async (name: string) => {
  const machine = await test.machine(name);
  const filePath = path.join(machine.dataDir, 'git-ssh-credentials.json');
  const store = createManagedSshCredentialStore({ filePath });
  const adapter = createSshKeysAdapter({ ...machine, store });
  const engine = machine.engine(adapter);
  const generate = async () => {
    const privateKeyPath = path.join(machine.home, 'test-key');
    execFileSync('ssh-keygen', ['-q', '-t', 'ed25519', '-N', '', '-f', privateKeyPath]);
    const fingerprint = execFileSync('ssh-keygen', ['-lf', `${privateKeyPath}.pub`], { encoding: 'utf8' }).split(' ')[1];
    if (!fingerprint) throw new Error('Test SSH fingerprint is unavailable');
    const entry = { id: 'ssh_fixture', privateKeyPath, fingerprint };
    await store.append(entry);
    return { ...entry, key: logicalKey(fingerprint) };
  };
  return { ...machine, filePath, store, adapter, engine, generate, sync: () => engine.syncNamespace(namespace) };
};

it('round trips a private key, preserves IDs, and picks a free name in the destination home', async () => {
  const a = await fixture('a');
  const b = await fixture('b');
  const { key, id, privateKeyPath } = await a.generate();
  await assertRoundTrip(a.adapter, b.adapter, key);
  const imported = await b.store.lookup(id);
  expect(imported?.privateKeyPath).toMatch(`${b.home}/.ssh/`);
  expect(imported?.privateKeyPath).not.toBe(privateKeyPath);
  expect((await fs.stat(imported?.privateKeyPath ?? '')).mode & 0o777).toBe(0o600);
});

it('runs both directions, defends unreadable keys and blocks SSH sync by policy', async () => {
  const a = await fixture('a');
  const b = await fixture('b');
  const { key, id } = await a.generate();
  b.policy.accountSyncSecrets = false;
  await a.sync();
  await b.sync();
  expect(b.engine.status().namespaces[namespace]?.state).toBe('blocked-by-policy');
  expect(await b.store.lookup(id)).toBeNull();
  b.policy.accountSyncSecrets = true;
  await b.sync();
  expect((await b.adapter.read(key)).item).toEqual((await a.adapter.read(key)).item);
  const first = await a.store.lookup(id);
  const second = await b.store.lookup(id);
  if (!first || !second) throw new Error('Test SSH records are missing');
  execFileSync('ssh-keygen', ['-c', '-C', 'remote edit', '-P', '', '-f', first.privateKeyPath]);
  await a.sync();
  b.hooks.checkpoint = async (point) => {
    if (point !== 'apply-journaled') return;
    delete b.hooks.checkpoint;
    execFileSync('ssh-keygen', ['-c', '-C', 'local concurrent edit', '-P', '', '-f', second.privateKeyPath]);
  };
  await b.sync();
  expect((await b.store.lookup(id))?.privateKeyPath).toBe(second.privateKeyPath);
  await a.sync();
  expect((await a.adapter.read(key)).item).toEqual((await b.adapter.read(key)).item);
  await fs.writeFile(b.filePath, '{broken');
  await b.sync();
  expect(b.engine.status().namespaces[namespace]?.state).toBe('error');
  expect(test.server().rows(namespace).some(({ deleted }) => deleted)).toBe(false);
  await fs.rm(b.filePath);
  await b.sync();
  await a.sync();
  expect(await a.store.lookup(id)).toBeNull();
});

it('does not upload a replaced key under the old fingerprint', async () => {
  const a = await fixture('a');
  const { privateKeyPath } = await a.generate();
  await fs.unlink(privateKeyPath);
  execFileSync('ssh-keygen', ['-q', '-t', 'ed25519', '-N', '', '-f', privateKeyPath]);
  await a.sync();
  expect(a.engine.status().namespaces[namespace]?.state).toBe('error');
  expect(test.server().rows(namespace)).toEqual([]);
});
