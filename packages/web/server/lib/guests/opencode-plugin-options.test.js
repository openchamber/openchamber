import fs from 'node:fs/promises';
import { randomBytes } from 'node:crypto';
import os from 'node:os';
import path from 'node:path';

import express from 'express';
import request from 'supertest';
import { afterEach, describe, expect, it } from 'vitest';

import { createGuestAgentContext } from './agent-context.js';
import { createManagedConfigRuntime, MANAGED_CONFIG_FILE_NAME } from '../opencode/managed-config-file.js';
import {
  forgetGuestPluginOptions,
  flushPendingGuestPluginSecretDeletions,
  readGuestPluginOptionsStore,
  guestPluginOptionsPersistPath,
  readGuestPluginOptions,
  readGuestPluginSecretOptions,
  resolveEffectivePluginOptions,
  updateGuestPluginOptions,
} from './opencode-plugin-options.js';
import {
  PluginSecretStorageError,
  createPluginSecretVault,
  createRuntimePluginSecretResolver,
  readPluginSecretBindings,
  resolvePluginOptionMarkers,
} from './plugin-secret-vault.js';
import { extensionsPersistPath } from './persist.js';
import { registerGuestRoutes } from './routes.js';
import { createServiceHostApi } from './service-host-api.js';
import { uninstallGuest } from './install.js';

const storedOptions = async (optionsPath) => (await readGuestPluginOptionsStore(optionsPath)).guests.teapot ?? {};

const roots = [];
afterEach(async () => {
  delete process.env.OPENCHAMBER_ENTERPRISE_MODE;
  await Promise.all(roots.splice(0).map((root) => fs.rm(root, { recursive: true, force: true })));
});

const INSTALL_A = '11111111-1111-4111-8111-111111111111';

const secretKey = ({ guestId, installationId, fieldId, version }) => `${guestId}:${installationId}:${fieldId}:${version}`;

const createFakeVault = ({ available = true } = {}) => {
  const values = new Map();
  return {
    available,
    reason: available ? undefined : 'test-unavailable',
    values,
    get: async (key) => values.get(secretKey(key)) ?? null,
    set: async (key, value) => { values.set(secretKey(key), value); },
    delete: async (key) => { values.delete(secretKey(key)); },
  };
};

const activeField = (store, guestId, fieldId) => {
  const state = store.secrets[guestId];
  if (!state) return null;
  const version = state.fields[fieldId];
  if (!version) return null;
  return { guestId, installationId: state.installationId, fieldId, version };
};

const activeValue = (vault, store, guestId, fieldId) => {
  const key = activeField(store, guestId, fieldId);
  return key ? vault.values.get(secretKey(key)) : undefined;
};

const fieldValues = (vault, guestId, fieldId) => [...vault.values.entries()]
  .filter(([key]) => {
    const [entryGuest, , entryField] = key.split(':');
    return entryGuest === guestId && entryField === fieldId;
  })
  .map(([, value]) => value);

const OPTION_FIELDS = [
  { id: 'endpoint', label: 'Endpoint', type: 'string', default: 'https://default.example.com' },
  { id: 'apiKey', label: 'API Key', type: 'string', secret: true },
  { id: 'maxRetries', label: 'Max retries', type: 'number', min: 0, max: 10, step: 1, default: 3 },
  { id: 'verbose', label: 'Verbose', type: 'boolean', default: false },
  {
    id: 'tone',
    label: 'Tone',
    type: 'select',
    default: 'concise',
    choices: [
      { value: 'concise', label: 'Concise' },
      { value: 'detailed', label: 'Detailed' },
    ],
  },
];

const guestWith = (overrides = {}) => ({
  id: 'teapot',
  storageId: INSTALL_A,
  opencodePlugin: { entry: 'plugin', options: OPTION_FIELDS },
  ...overrides,
});

const writePluginPackage = async (packageRoot, fields = OPTION_FIELDS) => {
  await fs.mkdir(path.join(packageRoot, 'plugin'), { recursive: true });
  await fs.writeFile(path.join(packageRoot, 'package.json'), JSON.stringify({
    name: 'teapot',
    version: '1.0.0',
    openchamber: {
      apiVersion: 1,
      contributes: { panel: { id: 'teapot', name: 'Teapot Tools', icon: 'cup' }, opencodePlugin: { entry: 'plugin', options: fields } },
    },
  }));
  await fs.writeFile(path.join(packageRoot, 'plugin', 'index.js'), 'export default { id: "teapot", setup: async () => {} };\n');
};

describe('OpenCode plugin options persistence, managed config hot-reload, and routes', () => {
  it('rejects invalid mounts and preserves records across backend changes without reading the system store on GET', async () => {
    const root = await fs.realpath(await fs.mkdtemp(path.join(os.tmpdir(), 'oc-plugin-mount-')));
    roots.push(root);
    const dataDir = path.join(root, 'data');
    await fs.mkdir(dataDir);
    const persistPath = guestPluginOptionsPersistPath(dataDir);
    const guest = guestWith();
    const key = path.join(root, 'key');
    const mount = (file) => createPluginSecretVault({ dataDir, env: { OPENCHAMBER_PLUGIN_KEY_FILE: file } });
    const hex = randomBytes(32).toString('hex');
    await fs.writeFile(key, 'bad', { mode: 0o600 });
    await fs.writeFile(path.join(dataDir, 'key'), hex, { mode: 0o600 });
    for (const file of [key, '', 'key', root, path.join(dataDir, 'key')]) expect(mount(file).reason).toBe('invalid-credential');
    await fs.writeFile(key, hex);
    if (process.platform !== 'win32') {
      const alias = path.join(root, 'alias');
      await fs.symlink(path.join(dataDir, 'key'), alias);
      expect(mount(alias).available).toBe(false);
      await fs.chmod(key, 0o644);
      expect(mount(key).available).toBe(false);
      await fs.chmod(key, 0o400);
    }
    const mounted = mount(key);
    const system = createFakeVault();
    const save = (vault) => updateGuestPluginOptions({ guest, persistPath, vault, update: { options: { apiKey: 'synthetic' } } });
    expect((await save(system)).ok).toBe(true);
    let prompts = 0;
    const interactive = { ...system, get: async () => { prompts++; return null; }, delete: async () => { prompts++; } };
    expect((await readGuestPluginOptions(guest, persistPath, interactive, true)).secretStorage).toBe('system');
    expect(prompts).toBe(0);
    for (const [current, other] of [[system, mounted], [mounted, system]]) {
      expect((await readGuestPluginOptions(guest, persistPath, other, true)).secretStorage).toBe('locked');
      expect((await save(other)).error).toBe('vault-unavailable');
      expect((await readGuestPluginOptions(guest, persistPath, current, true)).secretsSet).toEqual(['apiKey']);
      expect((await updateGuestPluginOptions({ guest, persistPath, vault: current, update: { unset: ['apiKey'] } })).ok).toBe(true);
      expect((await save(other)).ok).toBe(true);
    }
  });

  it('restores encrypted service secrets after restart and never replaces them under a different server key', async () => {
    const root = await fs.realpath(await fs.mkdtemp(path.join(os.tmpdir(), 'oc-plugin-headless-')));
    roots.push(root);
    const dataDir = path.join(root, 'data');
    const credential = path.join(root, 'credential');
    const env = { OPENCHAMBER_PLUGIN_KEY_FILE: credential, OPENCHAMBER_PLUGIN_SECRETS_DIR: dataDir };
    const original = randomBytes(32).toString('hex');
    await fs.mkdir(dataDir);
    const packageRoot = path.join(root, 'teapot');
    await writePluginPackage(packageRoot);
    const url = '/api/guests/teapot/opencode-plugin/options';
    const start = (supported = () => true) => {
      const app = express();
      const pluginSecretVault = createPluginSecretVault({ dataDir, env });
      registerGuestRoutes(app, {
        openchamberDataDir: dataDir, resolveGitBinaryForSpawn: () => 'git', pluginSecretVault,
        opencodePlugins: { delivery: () => 'file', supportsSecrets: supported, readGlobalEntries: () => ({ path: '', targets: [] }) },
      });
      return request(app);
    };
    const unavailable = start();
    await unavailable.post('/api/guests').send({ path: packageRoot }).expect(201);
    await unavailable.put('/api/guests/teapot/capabilities').send({ granted: ['opencodePlugin'] }).expect(200);
    expect((await unavailable.get(url).expect(200)).body.secretStorage).toBe('locked');
    await unavailable.put(url).send({ options: { verbose: true } }).expect(200);
    await fs.writeFile(credential, `${original}\n`, { mode: 0o400 });
    const secret = 'synthetic-Ω\n{env:TEST} ';
    const saved = (await start().put(url).send({ options: { apiKey: secret } }).expect(200)).body;
    expect(saved).toMatchObject({ secretsSet: ['apiKey'], secretStorage: 'mounted', options: { verbose: true } });
    expect(saved.options).not.toHaveProperty('apiKey');
    const context = createGuestAgentContext({
      persistPath: extensionsPersistPath(dataDir), instructions: { forDirectory: async () => [] },
      pluginSecretVault: createPluginSecretVault({ dataDir, env }),
    });
    const [plugin] = await context.pluginEntries();
    const resolve = () => createRuntimePluginSecretResolver(env).resolve(plugin.package, plugin.options);
    expect((await resolve()).options.apiKey).toBe(secret);
    const dir = path.join(dataDir, 'plugin-secrets-vault');
    const [name] = await fs.readdir(dir);
    const sealed = await fs.readFile(path.join(dir, name), 'utf8');
    const store = await fs.readFile(guestPluginOptionsPersistPath(dataDir), 'utf8');
    expect([sealed, store, JSON.stringify(saved)].join('')).not.toMatch(/synthetic/);
    expect([sealed, store].join('')).not.toContain(original);
    await fs.rm(credential);
    await fs.writeFile(credential, randomBytes(32).toString('hex'), { mode: 0o600 });
    const wrongKey = start();
    expect((await wrongKey.get(url).expect(200)).body.secretStorage).toBe('locked');
    await wrongKey.put(url).send({ options: { apiKey: 'replacement', maxRetries: 8 } }).expect(503);
    expect((await wrongKey.get(url)).body.options.maxRetries).toBe(3);
    await wrongKey.put(url).send({ replace: true, options: { maxRetries: 5 } }).expect(200);
    expect((await resolve()).options).not.toHaveProperty('apiKey');
    await fs.writeFile(credential, original);
    expect((await resolve()).options.apiKey).toBe(secret);
    let support = null;
    const custom = start(() => support);
    expect((await custom.get(url)).body.secretStorage).toBe('starting');
    await custom.put(url).send({ options: { apiKey: 'replacement' } }).expect(503);
    support = true;
    expect((await custom.get(url)).body.secretStorage).toBe('mounted');
    support = false;
    expect((await custom.get(url)).body.secretStorage).toBe('unsupported');
    await custom.put(url).send({ options: { apiKey: 'replacement' } }).expect(503);
    await fs.writeFile(path.join(dir, name), `${sealed.startsWith('a') ? 'b' : 'a'}${sealed.slice(1)}`);
    expect((await resolve()).options).not.toHaveProperty('apiKey');
    expect((await start().get(url)).body).toMatchObject({ unreadableSecrets: ['apiKey'], secretsSet: [], options: { maxRetries: 5 } });
    await fs.rm(path.join(dir, name));
    expect((await start().get(url)).body).toMatchObject({ unreadableSecrets: ['apiKey'], secretsSet: [] });
    const repaired = (await start().put(url).send({ options: { apiKey: 'new' } }).expect(200)).body;
    expect(repaired).toMatchObject({ secretsSet: ['apiKey'], options: { maxRetries: 5 } });
    expect(repaired.unreadableSecrets).toBeUndefined();
    const [updated] = await context.pluginEntries();
    expect((await createRuntimePluginSecretResolver(env).resolve(updated.package, updated.options)).options.apiKey).toBe('new');
    await start().put(url).send({ unset: ['apiKey'] }).expect(200);
    expect(await fs.readdir(dir)).toEqual([]);
  });

  it('stores only versioned secrets in the protected vault, keeps markers minimal and bindings authoritative, and keeps secrets on replace', async () => {
    const root = await fs.realpath(await fs.mkdtemp(path.join(os.tmpdir(), 'oc-plugin-opts-store-')));
    roots.push(root);
    const optionsPath = guestPluginOptionsPersistPath(root);
    const vault = createFakeVault();
    const guest = guestWith();

    expect(await updateGuestPluginOptions({ guest, update: { options: { maxRetries: 99 } }, persistPath: optionsPath, vault }))
      .toMatchObject({ ok: false, error: 'invalid-options' });
    expect(await updateGuestPluginOptions({ guest, update: { options: { tone: 'unknown' } }, persistPath: optionsPath, vault }))
      .toMatchObject({ ok: false, error: 'invalid-options' });
    expect(await updateGuestPluginOptions({ guest, update: { options: { extraTag: 'live' } }, persistPath: optionsPath, vault }))
      .toEqual({ ok: false, error: 'invalid-options', message: 'Option "extraTag" is not declared by this extension.' });
    expect(await updateGuestPluginOptions({ guest, update: { unset: ['extraTag'] }, persistPath: optionsPath, vault }))
      .toEqual({ ok: false, error: 'invalid-options', message: 'Option "extraTag" is not declared by this extension.' });
    expect(await updateGuestPluginOptions({ guest, update: { options: { endpoint: '{env:NOT_DEFINED' } }, persistPath: optionsPath, vault }))
      .toMatchObject({ ok: false, error: 'invalid-options' });
    expect(resolveEffectivePluginOptions(guest, { endpoint: '{file:/etc/hosts}' }).endpoint).toBe('https://default.example.com');

    const saved = await updateGuestPluginOptions({
      guest,
      update: { options: { endpoint: 'https://custom.example.com', apiKey: 'sk-secret-1', maxRetries: 5 } },
      persistPath: optionsPath,
      vault,
    });
    const projection = {
      options: { endpoint: 'https://custom.example.com', maxRetries: 5, verbose: false, tone: 'concise' },
      secretsSet: ['apiKey'],
    };
    expect(saved).toEqual({ ok: true, projected: projection });
    expect(await readGuestPluginOptions(guest, optionsPath, vault)).toEqual(projection);
    expect((await fs.stat(optionsPath)).mode & 0o777).toBe(0o600);
    expect(await fs.readFile(optionsPath, 'utf8')).not.toContain('sk-secret-1');
    expect(await storedOptions(optionsPath)).toEqual({ endpoint: 'https://custom.example.com', maxRetries: 5 });
    const store = await readGuestPluginOptionsStore(optionsPath);
    const key = activeField(store, 'teapot', 'apiKey');
    expect(key).toMatchObject({ guestId: 'teapot', installationId: INSTALL_A, fieldId: 'apiKey' });
    expect(key.version).toMatch(/^[0-9a-f-]{36}$/);
    expect(activeValue(vault, store, 'teapot', 'apiKey')).toBe('sk-secret-1');
    expect(fieldValues(vault, 'teapot', 'apiKey')).toEqual(['sk-secret-1']);
    await expect(fs.readdir(path.join(root, 'guest-plugin-secrets'))).rejects.toMatchObject({ code: 'ENOENT' });

    const secretOptions = await readGuestPluginSecretOptions(guest, '/pkg/plugin', optionsPath, vault);
    expect(secretOptions.markers).toEqual({ apiKey: { $openchamberPluginSecret: 1 } });
    expect(secretOptions.binding).toEqual({
      directory: '/pkg/plugin',
      guestId: 'teapot',
      installationId: INSTALL_A,
      fields: { apiKey: key.version },
    });
    expect(JSON.stringify(secretOptions.markers)).not.toContain('sk-secret-1');
    expect((await resolvePluginOptionMarkers(
      '/pkg/plugin',
      { apiKey: secretOptions.markers.apiKey, tone: 'detailed' },
      vault,
      [secretOptions.binding],
    )).options).toEqual({ apiKey: 'sk-secret-1', tone: 'detailed' });
    expect(resolveEffectivePluginOptions(guest, { apiKey: 'hand-edited', tone: 'detailed' })).not.toHaveProperty('apiKey');

    const replaced = await updateGuestPluginOptions({ guest, update: { options: { tone: 'detailed' }, replace: true }, persistPath: optionsPath, vault });
    expect(replaced.ok && replaced.projected.secretsSet).toEqual(['apiKey']);
    expect(await storedOptions(optionsPath)).toEqual({ tone: 'detailed' });
    expect(activeField(await readGuestPluginOptionsStore(optionsPath), 'teapot', 'apiKey')?.version).toBe(key.version);
    expect(activeValue(vault, await readGuestPluginOptionsStore(optionsPath), 'teapot', 'apiKey')).toBe('sk-secret-1');

    const replacedAndUnset = await updateGuestPluginOptions({ guest, update: { options: {}, replace: true, unset: ['apiKey'] }, persistPath: optionsPath, vault });
    expect(replacedAndUnset.ok && replacedAndUnset.projected.secretsSet).toEqual([]);
    expect(await storedOptions(optionsPath)).toEqual({});
    expect(fieldValues(vault, 'teapot', 'apiKey')).toEqual([]);
    expect((await readGuestPluginOptionsStore(optionsPath)).pendingSecretDeletions).toEqual([]);
    expect((await readGuestPluginSecretOptions(guest, '/pkg/plugin', optionsPath, vault)).markers).toEqual({});

    await updateGuestPluginOptions({ guest, update: { options: { apiKey: 'sk-secret-2' } }, persistPath: optionsPath, vault });
    const rotatedStore = await readGuestPluginOptionsStore(optionsPath);
    expect(activeField(rotatedStore, 'teapot', 'apiKey')?.version).not.toBe(key.version);
    expect(fieldValues(vault, 'teapot', 'apiKey')).toEqual(['sk-secret-2']);
    const clearedByEmpty = await updateGuestPluginOptions({ guest, update: { options: { apiKey: '' } }, persistPath: optionsPath, vault });
    expect(clearedByEmpty.ok && clearedByEmpty.projected.secretsSet).toEqual([]);
    expect(fieldValues(vault, 'teapot', 'apiKey')).toEqual([]);
  });

  it('keeps the active version across restart, refuses writes when unavailable, and treats a missing value as normal', async () => {
    const root = await fs.realpath(await fs.mkdtemp(path.join(os.tmpdir(), 'oc-plugin-opts-restart-')));
    roots.push(root);
    const optionsPath = guestPluginOptionsPersistPath(root);
    const vault = createFakeVault();
    const guest = guestWith();
    await updateGuestPluginOptions({ guest, update: { options: { apiKey: 'persisted-secret' } }, persistPath: optionsPath, vault });
    const store = await readGuestPluginOptionsStore(optionsPath);
    const active = activeField(store, 'teapot', 'apiKey');

    const restarted = createFakeVault();
    restarted.values.set(secretKey(active), 'persisted-secret');
    expect(await readGuestPluginOptions(guest, optionsPath, restarted)).toEqual({
      options: { endpoint: 'https://default.example.com', maxRetries: 3, verbose: false, tone: 'concise' },
      secretsSet: ['apiKey'],
    });
    const secretOptions = await readGuestPluginSecretOptions(guest, '/pkg/plugin', optionsPath, restarted);
    expect(secretOptions.binding.fields).toEqual({ apiKey: active.version });
    expect((await resolvePluginOptionMarkers(
      '/pkg/plugin',
      { apiKey: secretOptions.markers.apiKey },
      restarted,
      [secretOptions.binding],
    )).options).toEqual({ apiKey: 'persisted-secret' });

    const unavailable = createFakeVault({ available: false });
    const refused = await updateGuestPluginOptions({
      guest,
      update: { options: { apiKey: 'must-not-fall-back' } },
      persistPath: optionsPath,
      vault: unavailable,
    });
    expect(refused).toEqual({
      ok: false,
      error: 'vault-unavailable',
      message: 'Protected secret storage is not available on this server.',
    });
    expect(await fs.readFile(optionsPath, 'utf8')).not.toContain('must-not-fall-back');
    expect((await readGuestPluginSecretOptions(guest, '/pkg/plugin', optionsPath, unavailable)).markers).toEqual({});
    expect((await updateGuestPluginOptions({ guest, update: { options: { maxRetries: 6 } }, persistPath: optionsPath, vault: unavailable })).ok).toBe(true);

    const missingVault = {
      ...createFakeVault(),
      get: async () => null,
    };
    const savedOverMissing = await updateGuestPluginOptions({
      guest: guestWith({ id: 'teapot' }),
      update: { options: { apiKey: 'written-over-missing' } },
      persistPath: optionsPath,
      vault: missingVault,
    });
    expect(savedOverMissing.ok).toBe(true);
    expect(fieldValues(missingVault, 'teapot', 'apiKey')).toEqual(['written-over-missing']);
  });

  it('never activates a failed staged version, keeps its cleanup intent when deletion fails, and removes it later', async () => {
    const root = await fs.realpath(await fs.mkdtemp(path.join(os.tmpdir(), 'oc-plugin-opts-versioned-failure-')));
    roots.push(root);
    const optionsPath = guestPluginOptionsPersistPath(root);
    const vault = createFakeVault();
    const guest = guestWith();
    await updateGuestPluginOptions({ guest, update: { options: { apiKey: 'before' } }, persistPath: optionsPath, vault });
    const beforeStore = await readGuestPluginOptionsStore(optionsPath);
    const beforeVersion = activeField(beforeStore, 'teapot', 'apiKey').version;

    const stagedValues = new Map(vault.values);
    const failingVault = {
      available: true,
      values: stagedValues,
      get: vault.get,
      set: async (key, value) => {
        stagedValues.set(secretKey(key), value);
        throw new Error('set verification failed after writing');
      },
      delete: async () => { throw new PluginSecretStorageError('cleanup backend failed'); },
    };
    const failed = await updateGuestPluginOptions({
      guest,
      update: { options: { apiKey: 'after', tone: 'detailed' } },
      persistPath: optionsPath,
      vault: failingVault,
    });
    expect(failed).toEqual({ ok: false, error: 'vault-unavailable', message: 'set verification failed after writing' });
    const afterFailure = await readGuestPluginOptionsStore(optionsPath);
    expect(activeField(afterFailure, 'teapot', 'apiKey').version).toBe(beforeVersion);
    expect(activeValue(vault, afterFailure, 'teapot', 'apiKey')).toBe('before');
    expect(afterFailure.guests.teapot).toBeUndefined();
    expect(afterFailure.pendingSecretDeletions).toHaveLength(1);
    const stagedIntent = afterFailure.pendingSecretDeletions[0];
    expect(stagedIntent).toMatchObject({ guestId: 'teapot', installationId: INSTALL_A, fieldId: 'apiKey' });
    expect(stagedIntent.version).not.toBe(beforeVersion);
    expect(stagedValues.get(secretKey(stagedIntent))).toBe('after');
    const binding = (await readGuestPluginSecretOptions(guest, '/pkg/plugin', optionsPath, vault)).binding;
    expect((await resolvePluginOptionMarkers('/pkg/plugin', { apiKey: { $openchamberPluginSecret: 1 } }, vault, [binding])).options)
      .toEqual({ apiKey: 'before' });

    const flushVault = createFakeVault();
    for (const [key, value] of stagedValues) flushVault.values.set(key, value);
    expect(await readGuestPluginOptions(guest, optionsPath, flushVault)).toMatchObject({ secretsSet: ['apiKey'] });
    await flushPendingGuestPluginSecretDeletions(optionsPath, flushVault);
    const cleaned = await readGuestPluginOptionsStore(optionsPath);
    expect(cleaned.pendingSecretDeletions).toEqual([]);
    expect(flushVault.values.get(secretKey(stagedIntent))).toBeUndefined();
    expect(activeValue(flushVault, cleaned, 'teapot', 'apiKey')).toBe('before');
  });

  it('detaches and durably queues an explicit unset when deletion fails, and a later save is not removed by the old cleanup task', async () => {
    const root = await fs.realpath(await fs.mkdtemp(path.join(os.tmpdir(), 'oc-plugin-opts-unset-failure-')));
    roots.push(root);
    const optionsPath = guestPluginOptionsPersistPath(root);
    const vault = createFakeVault();
    const guest = guestWith();
    await updateGuestPluginOptions({ guest, update: { options: { apiKey: 'old-value', maxRetries: 4 } }, persistPath: optionsPath, vault });
    const oldVersion = activeField(await readGuestPluginOptionsStore(optionsPath), 'teapot', 'apiKey');

    const failingDelete = {
      ...vault,
      delete: async () => { throw new Error('delete backend failed'); },
    };
    const unset = await updateGuestPluginOptions({
      guest,
      update: { unset: ['apiKey'] },
      persistPath: optionsPath,
      vault: failingDelete,
    });
    expect(unset).toEqual({
      ok: true,
      projected: {
        options: { endpoint: 'https://default.example.com', maxRetries: 4, verbose: false, tone: 'concise' },
        secretsSet: [],
      },
    });
    const afterUnset = await readGuestPluginOptionsStore(optionsPath);
    expect(afterUnset.secrets.teapot).toBeUndefined();
    expect(afterUnset.pendingSecretDeletions).toContainEqual(oldVersion);
    expect(vault.values.get(secretKey(oldVersion))).toBe('old-value');
    expect(await readGuestPluginSecretOptions(guest, '/pkg/plugin', optionsPath, failingDelete)).toEqual({ markers: {}, binding: null });

    const savedAgain = await updateGuestPluginOptions({
      guest,
      update: { options: { apiKey: 'new-value' } },
      persistPath: optionsPath,
      vault: failingDelete,
    });
    expect(savedAgain.ok).toBe(true);
    const afterResave = await readGuestPluginOptionsStore(optionsPath);
    const newVersion = activeField(afterResave, 'teapot', 'apiKey');
    expect(newVersion.version).not.toBe(oldVersion.version);
    expect(afterResave.pendingSecretDeletions).toContainEqual(oldVersion);
    expect(vault.values.get(secretKey(oldVersion))).toBe('old-value');
    expect(vault.values.get(secretKey(newVersion))).toBe('new-value');
    const bindingAfterResave = (await readGuestPluginSecretOptions(guest, '/pkg/plugin', optionsPath, failingDelete)).binding;
    expect(bindingAfterResave.fields).toEqual({ apiKey: newVersion.version });
    expect((await resolvePluginOptionMarkers(
      '/pkg/plugin',
      { apiKey: { $openchamberPluginSecret: 1 } },
      failingDelete,
      [bindingAfterResave],
    )).options).toEqual({ apiKey: 'new-value' });

    const workingVault = createFakeVault();
    for (const [key, value] of vault.values) workingVault.values.set(key, value);
    expect(await readGuestPluginOptions(guest, optionsPath, workingVault)).toMatchObject({ secretsSet: ['apiKey'] });
    await flushPendingGuestPluginSecretDeletions(optionsPath, workingVault);
    const afterCleanup = await readGuestPluginOptionsStore(optionsPath);
    expect(afterCleanup.pendingSecretDeletions).toEqual([]);
    expect(workingVault.values.get(secretKey(oldVersion))).toBeUndefined();
    expect(workingVault.values.get(secretKey(newVersion))).toBe('new-value');
    expect(activeField(afterCleanup, 'teapot', 'apiKey').version).toBe(newVersion.version);
  });

  it('queues manifest-field cleanup while unavailable, keeps ordinary settings, and flushes when the vault returns', async () => {
    const root = await fs.realpath(await fs.mkdtemp(path.join(os.tmpdir(), 'oc-plugin-opts-pending-')));
    roots.push(root);
    const optionsPath = guestPluginOptionsPersistPath(root);
    const vault = createFakeVault();
    const guest = guestWith();
    await updateGuestPluginOptions({ guest, update: { options: { apiKey: 'old-secret', maxRetries: 4 } }, persistPath: optionsPath, vault });
    const oldVersion = activeField(await readGuestPluginOptionsStore(optionsPath), 'teapot', 'apiKey');

    const renamed = guestWith({
      opencodePlugin: {
        entry: 'plugin',
        options: OPTION_FIELDS.filter((field) => field.id !== 'apiKey'),
      },
    });
    vault.available = false;
    const saved = await updateGuestPluginOptions({
      guest: renamed,
      update: { options: { verbose: true } },
      persistPath: optionsPath,
      vault,
    });
    expect(saved.ok).toBe(true);
    expect(vault.values.get(secretKey(oldVersion))).toBe('old-secret');
    const queued = await readGuestPluginOptionsStore(optionsPath);
    expect(queued.secrets.teapot).toBeUndefined();
    expect(queued.pendingSecretDeletions).toContainEqual(oldVersion);
    expect(queued.guests.teapot).toEqual({ maxRetries: 4, verbose: true });
    expect(await readGuestPluginOptions(renamed, optionsPath, vault)).toMatchObject({
      options: { maxRetries: 4, verbose: true, tone: 'concise' },
      secretsSet: [],
    });

    vault.available = true;
    expect(await readGuestPluginOptions(renamed, optionsPath, vault)).toMatchObject({ secretsSet: [] });
    await flushPendingGuestPluginSecretDeletions(optionsPath, vault);
    expect(vault.values.get(secretKey(oldVersion))).toBeUndefined();
    const cleaned = await readGuestPluginOptionsStore(optionsPath);
    expect(cleaned.pendingSecretDeletions).toEqual([]);
    expect(cleaned.guests.teapot).toEqual({ maxRetries: 4, verbose: true });
  });

  it('gives guests without storageId distinct installation identities while ordinary options keep working', async () => {
    const root = await fs.realpath(await fs.mkdtemp(path.join(os.tmpdir(), 'oc-plugin-opts-no-storage-id-')));
    roots.push(root);
    const optionsPath = guestPluginOptionsPersistPath(root);
    const vault = createFakeVault();
    const guest = { id: 'teapot', opencodePlugin: { entry: 'plugin', options: OPTION_FIELDS } };

    expect((await updateGuestPluginOptions({ guest, update: { options: { tone: 'detailed' } }, persistPath: optionsPath, vault })).ok).toBe(true);
    expect((await updateGuestPluginOptions({ guest, update: { options: { apiKey: 'first-install-secret' } }, persistPath: optionsPath, vault })).ok).toBe(true);
    const firstStore = await readGuestPluginOptionsStore(optionsPath);
    const firstState = firstStore.secrets.teapot;
    expect(firstState.installationId).toMatch(/^inst-/);
    expect(firstState.installationId).not.toBe('unidentified');
    const firstVersion = activeField(firstStore, 'teapot', 'apiKey');
    expect(activeValue(vault, firstStore, 'teapot', 'apiKey')).toBe('first-install-secret');

    const unavailable = { ...vault, available: false };
    await forgetGuestPluginOptions('teapot', optionsPath, unavailable);
    const afterForget = await readGuestPluginOptionsStore(optionsPath);
    expect(afterForget.guests.teapot).toBeUndefined();
    expect(afterForget.pendingSecretDeletions).toContainEqual(firstVersion);

    const failingDelete = {
      ...vault,
      delete: async () => { throw new Error('old cleanup failed'); },
    };
    const reinstalled = { id: 'teapot', opencodePlugin: { entry: 'plugin', options: OPTION_FIELDS } };
    expect((await updateGuestPluginOptions({
      guest: reinstalled,
      update: { options: { maxRetries: 7, apiKey: 'second-install-secret' } },
      persistPath: optionsPath,
      vault: failingDelete,
    })).ok).toBe(true);
    const secondStore = await readGuestPluginOptionsStore(optionsPath);
    const secondState = secondStore.secrets.teapot;
    const secondVersion = activeField(secondStore, 'teapot', 'apiKey');
    expect(secondState.installationId).toMatch(/^inst-/);
    expect(secondState.installationId).not.toBe(firstState.installationId);
    expect(secondVersion).not.toEqual(firstVersion);
    expect(secondStore.guests.teapot).toEqual({ maxRetries: 7 });
    expect(activeValue(vault, secondStore, 'teapot', 'apiKey')).toBe('second-install-secret');
    expect(secondStore.pendingSecretDeletions).toContainEqual(firstVersion);

    expect(await readGuestPluginOptions(reinstalled, optionsPath, vault)).toMatchObject({
      options: { maxRetries: 7, tone: 'concise' },
      secretsSet: ['apiKey'],
    });
    await flushPendingGuestPluginSecretDeletions(optionsPath, vault);
    const cleaned = await readGuestPluginOptionsStore(optionsPath);
    expect(cleaned.pendingSecretDeletions).toEqual([]);
    expect(vault.values.get(secretKey(firstVersion))).toBeUndefined();
    expect(activeValue(vault, cleaned, 'teapot', 'apiKey')).toBe('second-install-secret');
  });

  it('gives a stored value the manifest no longer declares or accepts to no one, and drops the old version on the next write', async () => {
    const root = await fs.realpath(await fs.mkdtemp(path.join(os.tmpdir(), 'oc-plugin-opts-update-')));
    roots.push(root);
    const optionsPath = guestPluginOptionsPersistPath(root);
    const vault = createFakeVault();
    const guest = guestWith();
    await updateGuestPluginOptions({ guest, update: { options: { apiKey: 'sk-old', maxRetries: 5, tone: 'detailed' } }, persistPath: optionsPath, vault });
    const oldVersion = activeField(await readGuestPluginOptionsStore(optionsPath), 'teapot', 'apiKey');

    const renamed = guestWith({
      opencodePlugin: {
        entry: 'plugin',
        options: OPTION_FIELDS.map((field) => {
          if (field.id === 'apiKey') return { ...field, id: 'token' };
          if (field.id === 'maxRetries') return { ...field, max: 3 };
          if (field.id === 'tone') return { ...field, choices: [{ value: 'concise', label: 'Concise' }] };
          return field;
        }),
      },
    });
    const effective = { endpoint: 'https://default.example.com', maxRetries: 3, verbose: false, tone: 'concise' };
    expect(await readGuestPluginOptions(renamed, optionsPath, vault)).toEqual({ options: effective, secretsSet: [] });
    expect((await readGuestPluginSecretOptions(renamed, '/pkg/plugin', optionsPath, vault)).markers).toEqual({});

    expect((await updateGuestPluginOptions({ guest: renamed, update: { options: { verbose: true } }, persistPath: optionsPath, vault })).ok).toBe(true);
    expect(await storedOptions(optionsPath)).toEqual({ maxRetries: 5, tone: 'detailed', verbose: true });
    expect(vault.values.get(secretKey(oldVersion))).toBeUndefined();
  });

  it('writes minimal markers, authoritative version bindings, and hot-reloads on option updates, rotation, and preserve-storageId reinstall', async () => {
    const root = await fs.realpath(await fs.mkdtemp(path.join(os.tmpdir(), 'oc-plugin-opts-routes-')));
    roots.push(root);
    const packageRoot = path.join(root, 'packages', 'teapot');
    await writePluginPackage(packageRoot);
    const vault = createFakeVault();

    const instanceDir = path.join(root, 'instance');
    const persistPath = extensionsPersistPath(root);
    const agentContext = createGuestAgentContext({
      persistPath,
      instructions: { forDirectory: async () => [] },
      pluginSecretVault: vault,
    });
    let delivery = 'file';
    const managedConfig = createManagedConfigRuntime({
      fsPromises: fs,
      path,
      instanceDir,
      dataDir: root,
      env: {},
      readSettings: () => ({}),
      listExtensionSkillDirectories: agentContext.skillDirectories,
      listExtensionPlugins: agentContext.pluginEntries,
      getOpenCodePluginDelivery: () => delivery,
    });

    const changedEvents = [];
    const app = express();
    registerGuestRoutes(app, {
      openchamberDataDir: root,
      resolveGitBinaryForSpawn: () => 'git',
      pluginSecretVault: vault,
      onPluginOptionsChanged: (guestId) => changedEvents.push(guestId),
      opencodePlugins: {
        delivery: () => delivery,
        readGlobalEntries: () => ({ path: path.join(root, 'global.json'), targets: [] }),
        addGlobalEntry: () => ({ path: path.join(root, 'global.json'), added: true }),
        refreshManagedConfig: () => managedConfig.refreshManagedConfigFile(),
      },
    });

    await request(app).post('/api/guests').send({ path: packageRoot }).expect(201);
    const catalogBefore = (await request(app).get('/api/guests').expect(200)).body;
    expect(catalogBefore.guests[0].opencodePlugin).toBe(true);
    expect(catalogBefore.guests[0].opencodePluginOptions).toEqual(OPTION_FIELDS);

    const savedWhileUnapproved = (await request(app)
      .put('/api/guests/teapot/opencode-plugin/options')
      .send({ options: { tone: 'detailed', apiKey: 'secret-token' } })
      .expect(200)).body;
    expect(savedWhileUnapproved).toEqual({
      options: {
        endpoint: 'https://default.example.com',
        maxRetries: 3,
        verbose: false,
        tone: 'detailed',
      },
      secretsSet: ['apiKey'],
      applied: false,
      delivery: 'file',
      secretStorage: 'system',
    });

    const optionsPath = guestPluginOptionsPersistPath(root);
    const managedConfigText = () => fs.readFile(path.join(instanceDir, MANAGED_CONFIG_FILE_NAME), 'utf8');

    await request(app).put('/api/guests/teapot/capabilities').send({ granted: ['opencodePlugin'] }).expect(200);
    const childEnv = await managedConfig.buildManagedChildEnv();
    expect(childEnv.OPENCHAMBER_PLUGIN_SECRETS_DIR).toBe(root);
    const initialConfig = JSON.parse(await managedConfigText());
    const pluginDir = await fs.realpath(path.join(packageRoot, 'plugin'));
    const installedGuest = (await request(app).get('/api/guests').expect(200)).body.guests.find((guest) => guest.id === 'teapot');
    expect(installedGuest.storageId).toBeTruthy();
    const marker = { $openchamberPluginSecret: 1 };
    expect(initialConfig.plugins).toContainEqual({
      package: pluginDir,
      options: {
        endpoint: 'https://default.example.com',
        apiKey: marker,
        maxRetries: 3,
        verbose: false,
        tone: 'detailed',
      },
    });
    const initialStore = await readGuestPluginOptionsStore(optionsPath);
    const initialVersion = activeField(initialStore, 'teapot', 'apiKey').version;
    const initialBindings = await readPluginSecretBindings(root);
    expect(initialBindings).toContainEqual({
      directory: pluginDir,
      guestId: 'teapot',
      installationId: installedGuest.storageId,
      fields: { apiKey: initialVersion },
    });
    expect(activeValue(vault, initialStore, 'teapot', 'apiKey')).toBe('secret-token');
    expect(await managedConfigText()).not.toContain('secret-token');
    expect(await fs.readFile(optionsPath, 'utf8')).not.toContain('secret-token');
    const resolved = await resolvePluginOptionMarkers(
      pluginDir,
      initialConfig.plugins.find((entry) => typeof entry === 'object' && entry.package === pluginDir).options,
      vault,
      initialBindings,
    );
    expect(resolved.options.apiKey).toBe('secret-token');

    const hotUpdated = (await request(app)
      .put('/api/guests/teapot/opencode-plugin/options')
      .send({ options: { maxRetries: 7, verbose: true } })
      .expect(200)).body;
    expect(hotUpdated).toEqual({
      options: {
        endpoint: 'https://default.example.com',
        maxRetries: 7,
        verbose: true,
        tone: 'detailed',
      },
      secretsSet: ['apiKey'],
      applied: true,
      delivery: 'file',
      secretStorage: 'system',
    });
    expect(changedEvents).toEqual(['teapot', 'teapot']);

    const updatedConfig = JSON.parse(await managedConfigText());
    expect(updatedConfig.plugins).toContainEqual({
      package: pluginDir,
      options: {
        endpoint: 'https://default.example.com',
        apiKey: marker,
        maxRetries: 7,
        verbose: true,
        tone: 'detailed',
      },
    });

    const rotated = (await request(app).put('/api/guests/teapot/opencode-plugin/options').send({ options: { apiKey: 'rotated-token' } }).expect(200)).body;
    expect(rotated).toMatchObject({ secretsSet: ['apiKey'], applied: true });
    expect(JSON.stringify(rotated)).not.toContain('rotated-token');
    expect(JSON.parse(await managedConfigText())).toEqual(updatedConfig);
    const rotatedStore = await readGuestPluginOptionsStore(optionsPath);
    const rotatedVersion = activeField(rotatedStore, 'teapot', 'apiKey').version;
    expect(rotatedVersion).not.toBe(initialVersion);
    expect(activeValue(vault, rotatedStore, 'teapot', 'apiKey')).toBe('rotated-token');
    const rotatedBindings = await readPluginSecretBindings(root);
    expect(rotatedBindings.find((binding) => binding.guestId === 'teapot').fields).toEqual({ apiKey: rotatedVersion });
    const rotatedResolution = await resolvePluginOptionMarkers(
      pluginDir,
      updatedConfig.plugins.find((entry) => typeof entry === 'object' && entry.package === pluginDir).options,
      vault,
      rotatedBindings,
    );
    expect(rotatedResolution.options.apiKey).toBe('rotated-token');
    expect(rotatedResolution.revision).not.toBe(resolved.revision);

    await request(app).put('/api/guests/teapot/opencode-plugin/options').send({ options: { extraTag: 'live' } }).expect(400);
    const replacedOverHttp = (await request(app)
      .put('/api/guests/teapot/opencode-plugin/options')
      .send({ options: { verbose: true }, replace: true })
      .expect(200)).body;
    expect(replacedOverHttp.options).toEqual({ endpoint: 'https://default.example.com', maxRetries: 3, verbose: true, tone: 'concise' });
    expect(replacedOverHttp.secretsSet).toEqual(['apiKey']);

    delivery = 'restart';
    const restartSave = (await request(app)
      .put('/api/guests/teapot/opencode-plugin/options')
      .send({ options: { maxRetries: 2 } })
      .expect(200)).body;
    expect(restartSave.applied).toBe(false);
    expect(restartSave.delivery).toBe('restart');

    const getRes = (await request(app).get('/api/guests/teapot/opencode-plugin/options').expect(200)).body;
    expect(getRes.options).not.toHaveProperty('apiKey');
    expect(getRes.secretsSet).toEqual(['apiKey']);

    process.env.OPENCHAMBER_ENTERPRISE_MODE = '1';
    await request(app).put('/api/guests/teapot/opencode-plugin/options').send({ options: { maxRetries: 1 } }).expect(403);
    delete process.env.OPENCHAMBER_ENTERPRISE_MODE;

    delivery = 'file';
    await request(app).put('/api/guests/teapot/enabled').send({ enabled: false }).expect(200);
    await managedConfig.refreshManagedConfigFile();
    expect(JSON.stringify(JSON.parse(await managedConfigText()).plugins ?? [])).not.toContain(pluginDir);
    expect(activeValue(vault, await readGuestPluginOptionsStore(optionsPath), 'teapot', 'apiKey')).toBe('rotated-token');

    await uninstallGuest('teapot', persistPath, { preserveStorageId: true, pluginSecretVault: vault });
    expect(await storedOptions(optionsPath)).not.toEqual({});
    expect(activeValue(vault, await readGuestPluginOptionsStore(optionsPath), 'teapot', 'apiKey')).toBe('rotated-token');

    await request(app).post('/api/guests').send({ path: packageRoot }).expect(201);
    const preserved = (await request(app).get('/api/guests/teapot/opencode-plugin/options').expect(200)).body;
    expect(preserved.secretsSet).toEqual(['apiKey']);
    await uninstallGuest('teapot', persistPath, { preserveStorageId: false, pluginSecretVault: vault });
    expect(await storedOptions(optionsPath)).toEqual({});
    expect(fieldValues(vault, 'teapot', 'apiKey')).toEqual([]);
    expect(await readPluginSecretBindings(root)).toEqual([]);

    await managedConfig.close();
  });

  it('queues uninstall cleanup while unavailable, stops binding the old install, and never returns the old key after reinstall', async () => {
    const root = await fs.realpath(await fs.mkdtemp(path.join(os.tmpdir(), 'oc-plugin-opts-uninstall-')));
    roots.push(root);
    const packageRoot = path.join(root, 'teapot');
    await writePluginPackage(packageRoot);
    const vault = createFakeVault();
    const app = express();
    registerGuestRoutes(app, { openchamberDataDir: root, resolveGitBinaryForSpawn: () => 'git', pluginSecretVault: vault });
    await request(app).post('/api/guests').send({ path: packageRoot }).expect(201);
    await request(app).put('/api/guests/teapot/capabilities').send({ granted: ['opencodePlugin'] }).expect(200);
    const firstGuest = (await request(app).get('/api/guests').expect(200)).body.guests.find((guest) => guest.id === 'teapot');
    const firstInstallation = firstGuest.storageId;
    expect(firstInstallation).toBeTruthy();
    await request(app).put('/api/guests/teapot/opencode-plugin/options').send({ options: { apiKey: 'old-install-secret', maxRetries: 4 } }).expect(200);
    const optionsPath = guestPluginOptionsPersistPath(root);
    const firstVersion = activeField(await readGuestPluginOptionsStore(optionsPath), 'teapot', 'apiKey');
    expect(activeValue(vault, await readGuestPluginOptionsStore(optionsPath), 'teapot', 'apiKey')).toBe('old-install-secret');

    const agentContext = createGuestAgentContext({
      persistPath: extensionsPersistPath(root),
      instructions: { forDirectory: async () => [] },
      pluginSecretVault: vault,
    });
    await agentContext.pluginEntries();
    expect((await readPluginSecretBindings(root)).some((binding) => binding.guestId === 'teapot')).toBe(true);

    vault.available = false;
    await request(app).delete('/api/guests/teapot').expect(204);
    const afterUninstall = await readGuestPluginOptionsStore(optionsPath);
    expect(afterUninstall.guests.teapot).toBeUndefined();
    expect(afterUninstall.secrets.teapot).toBeUndefined();
    expect(afterUninstall.pendingSecretDeletions).toContainEqual(firstVersion);
    expect(vault.values.get(secretKey(firstVersion))).toBe('old-install-secret');
    expect((await readPluginSecretBindings(root)).some((binding) => binding.guestId === 'teapot')).toBe(false);

    await request(app).post('/api/guests').send({ path: packageRoot }).expect(201);
    const reinstalled = (await request(app).get('/api/guests/teapot/opencode-plugin/options').expect(200)).body;
    expect(reinstalled.secretsSet).toEqual([]);
    expect(reinstalled.options).toEqual({ endpoint: 'https://default.example.com', maxRetries: 3, verbose: false, tone: 'concise' });
    await request(app).put('/api/guests/teapot/opencode-plugin/options').send({ options: { apiKey: 'new-install-secret' } }).expect(503);

    vault.available = true;
    expect((await request(app).get('/api/guests/teapot/opencode-plugin/options').expect(200)).body.secretsSet).toEqual([]);
    expect(vault.values.get(secretKey(firstVersion))).toBe('old-install-secret');
    await agentContext.pluginEntries();
    expect(vault.values.get(secretKey(firstVersion))).toBeUndefined();
    expect((await readGuestPluginOptionsStore(optionsPath)).pendingSecretDeletions).toEqual([]);

    await request(app).put('/api/guests/teapot/opencode-plugin/options').send({ options: { apiKey: 'new-install-secret' } }).expect(200);
    const finalStore = await readGuestPluginOptionsStore(optionsPath);
    const newVersion = activeField(finalStore, 'teapot', 'apiKey');
    expect(newVersion.installationId).not.toBe(firstInstallation);
    expect(fieldValues(vault, 'teapot', 'apiKey')).toEqual(['new-install-secret']);
    expect(activeValue(vault, finalStore, 'teapot', 'apiKey')).toBe('new-install-secret');
  });

  it('answers 503 for unavailable or failed writes while unset detaches and queues, and distinguishes missing values', async () => {
    const root = await fs.realpath(await fs.mkdtemp(path.join(os.tmpdir(), 'oc-plugin-opts-unavailable-')));
    roots.push(root);
    const packageRoot = path.join(root, 'teapot');
    await writePluginPackage(packageRoot);
    const vault = createFakeVault({ available: false });
    const app = express();
    registerGuestRoutes(app, { openchamberDataDir: root, resolveGitBinaryForSpawn: () => 'git', pluginSecretVault: vault });
    await request(app).post('/api/guests').send({ path: packageRoot }).expect(201);
    await request(app).put('/api/guests/teapot/capabilities').send({ granted: ['opencodePlugin'] }).expect(200);
    const refused = await request(app)
      .put('/api/guests/teapot/opencode-plugin/options')
      .send({ options: { apiKey: 'must-not-store' } })
      .expect(503);
    expect(refused.body).toMatchObject({ error: 'vault-unavailable' });
    expect(JSON.stringify(refused.body)).not.toContain('must-not-store');
    expect(await fs.readFile(guestPluginOptionsPersistPath(root), 'utf8').catch(() => '')).not.toContain('must-not-store');

    vault.available = true;
    const workingVault = vault;
    await request(app).put('/api/guests/teapot/opencode-plugin/options').send({ options: { apiKey: 'old-value' } }).expect(200);
    const optionsPath = guestPluginOptionsPersistPath(root);
    const oldVersion = activeField(await readGuestPluginOptionsStore(optionsPath), 'teapot', 'apiKey');

    const failingSet = {
      ...workingVault,
      set: async () => { throw new Error('storage refused the write'); },
    };
    const failingApp = express();
    registerGuestRoutes(failingApp, { openchamberDataDir: root, resolveGitBinaryForSpawn: () => 'git', pluginSecretVault: failingSet });
    const failed = await request(failingApp)
      .put('/api/guests/teapot/opencode-plugin/options')
      .send({ options: { apiKey: 'second-value' } })
      .expect(503);
    expect(failed.body).toEqual({ error: 'vault-unavailable', message: 'storage refused the write' });
    expect(activeField(await readGuestPluginOptionsStore(optionsPath), 'teapot', 'apiKey').version).toBe(oldVersion.version);
    expect(workingVault.values.get(secretKey(oldVersion))).toBe('old-value');

    const failingDelete = {
      ...workingVault,
      delete: async () => { throw new Error('storage refused the delete'); },
    };
    const failingDeleteApp = express();
    registerGuestRoutes(failingDeleteApp, { openchamberDataDir: root, resolveGitBinaryForSpawn: () => 'git', pluginSecretVault: failingDelete });
    const detached = await request(failingDeleteApp)
      .put('/api/guests/teapot/opencode-plugin/options')
      .send({ unset: ['apiKey'] })
      .expect(200);
    expect(detached.body.secretsSet).toEqual([]);
    expect((await readGuestPluginOptionsStore(optionsPath)).pendingSecretDeletions).toContainEqual(oldVersion);
    expect(workingVault.values.get(secretKey(oldVersion))).toBe('old-value');

    const missingValueVault = {
      ...createFakeVault(),
      get: async () => null,
    };
    const savedOverMissing = await updateGuestPluginOptions({
      guest: guestWith({ id: 'teapot' }),
      update: { options: { apiKey: 'written-over-missing' } },
      persistPath: optionsPath,
      vault: missingValueVault,
    });
    expect(savedOverMissing.ok).toBe(true);
    expect(fieldValues(missingValueVault, 'teapot', 'apiKey')).toEqual(['written-over-missing']);
  });

  it('names no secret marker for a plugin folder whose path OpenCode would rewrite', async () => {
    const root = await fs.realpath(await fs.mkdtemp(path.join(os.tmpdir(), 'oc-plugin-opts-env-path-')));
    roots.push(root);
    const vault = createFakeVault();
    const packageRoot = path.join(root, '{env:EXAMPLE_FOLDER}', 'teapot');
    await writePluginPackage(packageRoot);
    const app = express();
    registerGuestRoutes(app, { openchamberDataDir: root, resolveGitBinaryForSpawn: () => 'git', pluginSecretVault: vault });
    await request(app).post('/api/guests').send({ path: packageRoot }).expect(201);
    await request(app).put('/api/guests/teapot/opencode-plugin/options').send({ options: { apiKey: 'secret-token' } }).expect(200);
    await request(app).put('/api/guests/teapot/capabilities').send({ granted: ['opencodePlugin'] }).expect(200);
    const agentContext = createGuestAgentContext({
      persistPath: extensionsPersistPath(root),
      instructions: { forDirectory: async () => [] },
      pluginSecretVault: vault,
    });
    const [entry] = await agentContext.pluginEntries();
    expect(entry.package).toContain('{env:EXAMPLE_FOLDER}');
    expect(entry.options).toEqual({ endpoint: 'https://default.example.com', maxRetries: 3, verbose: false, tone: 'concise' });
  });

  it('reports a new revision only when a stored secret is replaced, though its config entry stays the same', async () => {
    const root = await fs.realpath(await fs.mkdtemp(path.join(os.tmpdir(), 'oc-plugin-opts-revision-')));
    roots.push(root);
    const vault = createFakeVault();
    const packageRoot = path.join(root, 'teapot');
    await writePluginPackage(packageRoot);
    const app = express();
    registerGuestRoutes(app, { openchamberDataDir: root, resolveGitBinaryForSpawn: () => 'git', pluginSecretVault: vault });
    await request(app).post('/api/guests').send({ path: packageRoot }).expect(201);
    await request(app).put('/api/guests/teapot/capabilities').send({ granted: ['opencodePlugin'] }).expect(200);
    const save = (apiKey) => request(app).put('/api/guests/teapot/opencode-plugin/options').send({ options: { apiKey } }).expect(200);
    const agentContext = createGuestAgentContext({
      persistPath: extensionsPersistPath(root),
      instructions: { forDirectory: async () => [] },
      pluginSecretVault: vault,
    });
    const list = async () => {
      const revisions = new Map();
      const entries = await agentContext.pluginEntries(revisions);
      return { entries, revision: revisions.get('teapot') };
    };
    await save('secret-one');
    const first = await list();
    expect(await list()).toEqual(first);
    await save('secret-two');
    const second = await list();
    expect(second.entries).toEqual(first.entries);
    expect(second.revision).not.toBe(first.revision);
  });

  it('answers a service with non-secret projection, maps vault failures, detaches unset, and keeps secrets on replace', async () => {
    const root = await fs.realpath(await fs.mkdtemp(path.join(os.tmpdir(), 'oc-plugin-opts-service-')));
    roots.push(root);
    const optionsPath = guestPluginOptionsPersistPath(root);
    const vault = createFakeVault();
    const guest = {
      id: 'teapot',
      name: 'Teapot',
      icon: 'cup',
      packageRoot: '/pkg/teapot',
      storageId: INSTALL_A,
      enabled: true,
      opencodePlugin: { entry: 'plugin', options: OPTION_FIELDS },
      capabilityGrants: ['service', 'opencodePlugin'],
      service: { entry: 'service/main.js', runtime: 'host' },
    };
    await updateGuestPluginOptions({ guest, update: { options: { tone: 'detailed', apiKey: 'secret-val' } }, persistPath: optionsPath, vault });
    const changed = [];
    let apiVault = vault;
    const api = createServiceHostApi({
      listGuests: async () => [guest],
      control: {},
      instructions: { set: async () => {} },
      readSettings: async () => ({}),
      pluginSecretVault: apiVault,
      opencodePluginOptions: {
        get: (target) => readGuestPluginOptions(target, optionsPath, apiVault),
        set: async (target, update) => {
          const updated = await updateGuestPluginOptions({ guest: target, update, persistPath: optionsPath, vault: apiVault });
          if (!updated.ok) return { ok: false, error: updated.error, message: updated.message };
          changed.push(target.id);
          return { ok: true, ...updated.projected, applied: true };
        },
      },
      emitToFrames: () => {},
      setConfigurationNote: () => {},
      marks: { set: () => 'changed' },
      providerAccounts: { list: async () => [], activate: async () => 'missing' },
      guestIdOfToken: (token) => (token === 'tok' ? 'teapot' : null),
    });
    const call = (method, input) => api.serve({ bearer: 'tok', body: { method, input } });

    expect(await call('opencodePlugin.getOptions', {})).toEqual({
      status: 200,
      body: { result: { options: { endpoint: 'https://default.example.com', maxRetries: 3, verbose: false, tone: 'detailed' }, secretsSet: ['apiKey'] } },
    });

    expect(await call('opencodePlugin.setOptions', { options: { verbose: true }, replace: true })).toEqual({
      status: 200,
      body: { result: { options: { endpoint: 'https://default.example.com', maxRetries: 3, verbose: true, tone: 'concise' }, secretsSet: ['apiKey'], applied: true } },
    });
    expect(await storedOptions(optionsPath)).toEqual({ verbose: true });
    expect(changed).toEqual(['teapot']);

    const rotated = await call('opencodePlugin.setOptions', { options: { apiKey: 'rotated-val' } });
    expect(rotated.body.result.secretsSet).toEqual(['apiKey']);
    expect(JSON.stringify([rotated, await call('opencodePlugin.getOptions', {})])).not.toMatch(/secret-val|rotated-val/);
    expect(fieldValues(vault, 'teapot', 'apiKey')).toEqual(['rotated-val']);

    apiVault = { ...vault, set: async () => { throw new Error('service vault failed'); } };
    const failedService = await call('opencodePlugin.setOptions', { options: { apiKey: 'cannot-save' } });
    expect(failedService.status).toBe(503);
    expect(failedService.body.error.code).toBe('VAULT_UNAVAILABLE');
    expect(JSON.stringify(failedService.body)).not.toContain('cannot-save');
    expect(failedService.body.error.message).toBe('service vault failed');

    const undeclared = await call('opencodePlugin.setOptions', { options: { extraTag: 'live' } });
    expect(undeclared.status).toBe(400);
    expect(undeclared.body.error.code).toBe('INVALID_OPTIONS');

    apiVault = { ...vault, delete: async () => { throw new Error('service delete failed'); } };
    const detached = await call('opencodePlugin.setOptions', { options: {}, unset: ['apiKey'] });
    expect(detached.status).toBe(200);
    expect(detached.body.result.secretsSet).toEqual([]);
    expect((await readGuestPluginOptionsStore(optionsPath)).pendingSecretDeletions).toHaveLength(1);

    delete guest.opencodePlugin;
    guest.capabilityGrants = ['service'];
    const denied = await call('opencodePlugin.getOptions', {});
    expect(denied.status).toBe(403);
    expect(denied.body.error.code).toBe('NOT_GRANTED');
  });
});
