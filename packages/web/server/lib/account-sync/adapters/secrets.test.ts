import fs from 'node:fs/promises';
import path from 'node:path';

import { expect, it } from 'vitest';

import { createEnvironmentStore } from '../../environment/store.js';
import { createGitIdentityStore } from '../../git/identity-storage.js';
import { createProjectIdentityRuntime } from '../../project-identity/runtime.js';
import { createSourceControlAuthStore } from '../../source-control/auth-storage.js';
import { adapterTest, assertRoundTrip } from '../test-support/adapter-test.js';
import { createConfigSyncStore } from './config-values.js';
import { createMcpAdapter } from './mcp.js';
import { createOpenCodeConfigAdapter } from './opencode-config.js';
import { createSecretsAdapter } from './secrets.js';
import { jsonItem } from './support.js';

const test = adapterTest();
const namespace = 'secrets';
const key = 'env/user/MARKER';
const projectIdentity = 'git_000000000000000000000000000000aa';
const fixture = async (name: string) => {
  const machine = await test.machine(name);
  const file = path.join(machine.dataDir, 'environment.json');
  const projectIdentityRuntime = createProjectIdentityRuntime({
    registryFilePath: path.join(machine.dataDir, 'project-identities.json'), projectsDirPath: path.join(machine.dataDir, 'projects'),
    fsPromises: fs, path, probe: async () => ({
      status: 'resolved', gitConfig: null, identity: { kind: 'git', id: projectIdentity, subpath: '', remote: { name: 'origin', url: 'example.invalid/sample' } },
    }),
    statGitConfig: async () => null, storageStemOf: (id) => id, adopters: [],
  });
  const environmentStore = createEnvironmentStore({ filePath: file, storageIdOf: projectIdentityRuntime.storageIdOf });
  const config = createConfigSyncStore({ ...machine, file: path.join(machine.home, 'opencode.json') });
  const identities = createGitIdentityStore({ dataDir: machine.dataDir });
  const sourceControl = createSourceControlAuthStore({ filePath: path.join(machine.dataDir, 'source-control-auth.json') });
  const adapter = createSecretsAdapter({ ...machine, homeDir: machine.home, environmentStore, projectIdentityRuntime, config, identities, sourceControl, watchCredentials: () => () => {} });
  const engine = machine.engine(adapter, createOpenCodeConfigAdapter(config), createMcpAdapter(config));
  const write = (value: string | null) => environmentStore.updateUser({ secrets: { MARKER: value } });
  const projectId = `path_checkout_${name}`;
  const addProject = () => projectIdentityRuntime.reconcile([{ id: projectId, path: machine.home }]);
  return { ...machine, file, config, environmentStore, adapter, engine, identities, sourceControl, write, projectId, addProject, sync: () => engine.syncAll() };
};

it('round trips environment values and Git identity IDs and defers absent projects', async () => {
  const a = await fixture('a');
  const b = await fixture('b');
  await a.write('fixture-local-secret');
  await a.environmentStore.updateUser({ variables: { MARKER: 'fixture-variable' } });
  await assertRoundTrip(a.adapter, b.adapter, key);
  expect(b.environmentStore.userSecrets().MARKER).toBe('fixture-local-secret');
  expect(b.environmentStore.userVariables().MARKER).toBe('fixture-variable');
  a.identities.createProfile({ id: 'existing-id', name: 'Work', userName: 'Sample User', userEmail: 'sample@example.invalid' });
  await assertRoundTrip(a.adapter, b.adapter, 'git-identity/existing-id');
  expect(b.identities.getProfile('existing-id')?.id).toBe('existing-id');
  expect(await b.adapter.apply([{
    type: 'put', key: 'env/project/git_example/KEY', scope: 'env/project/git_example', expectedRevision: null, item: jsonItem({ secret: 'fixture' }),
  }])).toMatchObject([{ result: 'deferred' }]);
});

it('retries a project secret when a checkout with the same identity appears', async () => {
  const a = await fixture('a');
  const b = await fixture('b');
  await a.addProject();
  await a.environmentStore.updateProject(a.projectId, { secrets: { PROJECT_KEY: 'fixture-project-key' } });
  await a.sync();
  await b.sync();
  expect(b.engine.status().namespaces.secrets?.deferred).toMatchObject([{ key: `env/project/${projectIdentity}/PROJECT_KEY` }]);
  expect(b.environmentStore.projectSecrets(b.projectId)).toEqual({});
  await b.addProject();
  await b.sync();
  expect(b.environmentStore.projectSecrets(b.projectId)).toEqual({ PROJECT_KEY: 'fixture-project-key' });
});

it('keeps secrets encrypted and preserves local edits and unreadable stores', async () => {
  const a = await fixture('a');
  const b = await fixture('b');
  const value = 'fixture-content-server-must-not-see';
  await a.write(value);
  await a.sync();
  await b.sync();
  expect(b.environmentStore.userSecrets().MARKER).toBe(value);
  expect(test.server().storedBytes().length).toBeGreaterThan(0);
  expect(test.server().storedBytes().some((bytes) => Buffer.from(bytes).includes(value))).toBe(false);
  await a.write('fixture-remote-edit');
  await a.sync();
  b.hooks.checkpoint = async (point, kind) => {
    if (point !== 'apply-journaled' || kind !== namespace) return;
    delete b.hooks.checkpoint;
    await b.write('fixture-concurrent-edit');
  };
  await b.sync();
  await a.sync();
  expect(a.environmentStore.userSecrets().MARKER).toBe('fixture-concurrent-edit');
  await fs.writeFile(b.file, '{broken');
  await b.sync();
  expect((await b.adapter.list()).scopes).toContainEqual({ id: 'env/user', complete: false });
  expect(test.server().rows(namespace).some(({ deleted }) => deleted)).toBe(false);
  await fs.rm(b.file);
  await b.sync();
  await a.sync();
  expect(a.environmentStore.userSecrets()).toEqual({});
});

it('routes inline config secrets through the secret namespace and applies policy by kind', async () => {
  const a = await fixture('a');
  const b = await fixture('b');
  const value = 'fixture-inline-secret';
  const document = { providers: { sample: { settings: { apiKey: value } } } };
  await fs.writeFile(a.config.file, JSON.stringify(document));
  await a.sync();
  await b.sync();
  expect(b.config.read()).toEqual(document);
  if (process.platform !== 'win32') expect((await fs.stat(b.config.file)).mode & 0o777).toBe(0o600);
  expect((await fs.readdir(b.dataDir)).some((name) => name.startsWith('opencode-config-secrets-'))).toBe(false);
  const secretKey = a.config.listSecrets().entries[0]?.[0];
  if (!secretKey) throw new Error('Test secret reference is unavailable');
  expect((await test.remote(namespace, secretKey))?.item).toEqual(jsonItem({ value }));
  const restricted = await fixture('restricted');
  restricted.policy.accountSyncSecrets = false;
  await restricted.write('fixture-blocked-secret');
  await fs.writeFile(restricted.config.file, JSON.stringify({ model: 'sample/plain' }));
  await restricted.sync();
  expect(restricted.engine.status().namespaces.secrets?.state).toBe('blocked-by-policy');
  expect(restricted.engine.status().namespaces['opencode-config']?.state).not.toBe('blocked-by-policy');
  expect(await test.remote(namespace, key)).toBeNull();
});

it('waits for the MCP tombstone before removing an inline header', async () => {
  const a = await fixture('a');
  const b = await fixture('b');
  const value = 'fixture-inline-mcp-header';
  const document = { mcp: { servers: { sample: { type: 'remote', url: 'https://example.invalid', headers: { Authorization: value } } } } };
  await fs.writeFile(a.config.file, JSON.stringify(document));
  await a.sync();
  await b.sync();
  expect(b.config.read()).toEqual(document);
  await fs.writeFile(a.config.file, '{}');
  await a.sync();
  await b.engine.syncNamespace('secrets');
  expect(b.engine.status().namespaces.secrets?.deferred).toHaveLength(1);
  expect(b.config.read()).toEqual(document);
  await b.engine.syncNamespace('mcp');
  expect(b.config.read()).toEqual({});
  await b.engine.syncNamespace('secrets');
  expect(b.engine.status().namespaces.secrets?.deferred).toEqual([]);
  expect(test.server().rows('secrets')).toMatchObject([{ deleted: true }]);
  expect(test.server().rows('mcp')).toMatchObject([{ deleted: true }]);
});
