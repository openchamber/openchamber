import { execFileSync } from 'node:child_process';
import fs from 'node:fs/promises';
import os from 'node:os';
import path from 'node:path';

import { afterEach, describe, expect, it } from 'vitest';

import {
  PluginSecretStorageError,
  createPluginSecretMarker,
  createPluginSecretVault,
  createRuntimePluginSecretResolver,
  resolvePluginOptionMarkers,
  writePluginSecretBindings,
} from './plugin-secret-vault.js';

const roots = [];
const keychains = [];

afterEach(async () => {
  for (const { keychain, home } of keychains.splice(0)) {
    try { execFileSync('/usr/bin/security', ['delete-keychain', keychain], { env: { ...process.env, HOME: home }, stdio: 'ignore' }); } catch {}
  }
  await Promise.all(roots.splice(0).map((root) => fs.rm(root, { recursive: true, force: true })));
});

const INSTALLATION = '11111111-1111-4111-8111-111111111111';
const VERSION_1 = 'version-1';
const VERSION_2 = 'version-2';

const secretKey = ({ guestId, installationId, fieldId, version }) => `${guestId}:${installationId}:${fieldId}:${version}`;

const fakeVault = (entries = new Map(), available = true) => ({
  available,
  ...(available ? {} : { reason: 'unavailable' }),
  get: async (key) => {
    if (!available) throw new PluginSecretStorageError('unavailable');
    return entries.get(secretKey(key)) ?? null;
  },
  set: async (key, value) => {
    if (!available) throw new PluginSecretStorageError('unavailable');
    entries.set(secretKey(key), value);
  },
  delete: async (key) => {
    if (!available) throw new PluginSecretStorageError('unavailable');
    entries.delete(secretKey(key));
  },
});

describe('plugin secret markers and authoritative bindings', () => {
  it('resolves only the current version bound to the loaded plugin directory, declared field, and installation', async () => {
    const entries = new Map([[secretKey({ guestId: 'teapot', installationId: INSTALLATION, fieldId: 'apiKey', version: VERSION_1 }), 'first-secret']]);
    const vault = fakeVault(entries);
    const marker = createPluginSecretMarker();
    expect(marker).toEqual({ $openchamberPluginSecret: 1 });
    const binding = { directory: '/pkg/plugin', guestId: 'teapot', installationId: INSTALLATION, fields: { apiKey: VERSION_1 } };
    const initial = await resolvePluginOptionMarkers('/pkg/plugin', { endpoint: 'https://example.test', apiKey: marker }, vault, [binding]);
    expect(initial.options).toEqual({ endpoint: 'https://example.test', apiKey: 'first-secret' });
    expect(JSON.stringify(marker)).not.toContain('first-secret');

    entries.set(secretKey({ guestId: 'teapot', installationId: INSTALLATION, fieldId: 'apiKey', version: VERSION_2 }), 'second-secret');
    const rotated = await resolvePluginOptionMarkers(
      '/pkg/plugin',
      { endpoint: 'https://example.test', apiKey: marker },
      vault,
      [{ ...binding, fields: { apiKey: VERSION_2 } }],
    );
    expect(rotated.options).toEqual({ endpoint: 'https://example.test', apiKey: 'second-secret' });
    expect(rotated.revision).not.toBe(initial.revision);

    const otherPlugin = await resolvePluginOptionMarkers('/pkg/other', { endpoint: 'https://example.test', apiKey: marker }, vault, [binding]);
    expect(otherPlugin.options).toEqual({ endpoint: 'https://example.test' });
    expect(JSON.stringify(otherPlugin.options)).not.toContain('first-secret');

    const wrongField = await resolvePluginOptionMarkers('/pkg/plugin', { token: marker }, vault, [binding]);
    expect(wrongField.options).toEqual({});

    const wrongInstallation = await resolvePluginOptionMarkers(
      '/pkg/plugin',
      { apiKey: marker },
      vault,
      [{ ...binding, installationId: '22222222-2222-4222-8222-222222222222' }],
    );
    expect(wrongInstallation.options).toEqual({});

    const wrongVersion = await resolvePluginOptionMarkers(
      '/pkg/plugin',
      { apiKey: marker },
      vault,
      [{ ...binding, fields: { apiKey: 'missing-version' } }],
    );
    expect(wrongVersion.options).toEqual({});

    const noBinding = await resolvePluginOptionMarkers('/pkg/plugin', { endpoint: 'https://example.test', apiKey: marker }, vault, []);
    expect(noBinding.options).toEqual({ endpoint: 'https://example.test' });

    const forged = { $openchamberPluginSecret: 1, guestId: 'other', installationId: 'other', fieldId: 'other', plugin: 'a'.repeat(64) };
    const forgedResolved = await resolvePluginOptionMarkers('/pkg/plugin', { apiKey: forged }, vault, [binding]);
    expect(forgedResolved.options).toEqual({ apiKey: 'first-secret' });

    const unavailable = await resolvePluginOptionMarkers(
      '/pkg/plugin',
      { endpoint: 'https://example.test', apiKey: marker },
      fakeVault(new Map(), false),
      [binding],
    );
    expect(unavailable.options).toEqual({ endpoint: 'https://example.test' });

    const plain = await resolvePluginOptionMarkers('/pkg/plugin', { endpoint: 'https://example.test' }, vault, [binding]);
    expect(plain.options).toEqual({ endpoint: 'https://example.test' });
    expect(plain.revision).toBeUndefined();
  });

  it('reads the temporary binding file on every resolve so rotation and deletion apply without restart', async () => {
    const root = await fs.mkdtemp(path.join(os.tmpdir(), 'oc-plugin-runtime-binding-'));
    roots.push(root);
    const pluginDir = path.join(root, 'plugin');
    await fs.mkdir(pluginDir, { recursive: true });
    const entries = new Map();
    const vault = fakeVault(entries);
    const marker = createPluginSecretMarker();
    const env = { OPENCHAMBER_PLUGIN_SECRETS_DIR: root };
    const resolver = createRuntimePluginSecretResolver(env, vault);
    await writePluginSecretBindings(root, [{
      directory: pluginDir,
      guestId: 'teapot',
      installationId: INSTALLATION,
      fields: { apiKey: VERSION_1 },
    }]);
    entries.set(secretKey({ guestId: 'teapot', installationId: INSTALLATION, fieldId: 'apiKey', version: VERSION_1 }), 'runtime-one');
    const first = await resolver.resolve(pluginDir, { endpoint: 'https://one.example.test', apiKey: marker });
    expect(first.options).toEqual({ endpoint: 'https://one.example.test', apiKey: 'runtime-one' });

    entries.set(secretKey({ guestId: 'teapot', installationId: INSTALLATION, fieldId: 'apiKey', version: VERSION_2 }), 'runtime-two');
    await writePluginSecretBindings(root, [{
      directory: pluginDir,
      guestId: 'teapot',
      installationId: INSTALLATION,
      fields: { apiKey: VERSION_2 },
    }]);
    const rotated = await resolver.resolve(pluginDir, { endpoint: 'https://one.example.test', apiKey: marker });
    expect(rotated.options).toEqual({ endpoint: 'https://one.example.test', apiKey: 'runtime-two' });
    expect(rotated.revision).not.toBe(first.revision);

    await writePluginSecretBindings(root, []);
    const detached = await resolver.resolve(pluginDir, { endpoint: 'https://two.example.test', apiKey: marker });
    expect(detached.options).toEqual({ endpoint: 'https://two.example.test' });
    expect(entries.get(secretKey({ guestId: 'teapot', installationId: INSTALLATION, fieldId: 'apiKey', version: VERSION_2 }))).toBe('runtime-two');
  });

  it('treats missing values as null and raises a storage error for an unavailable or failed backend', async () => {
    const vault = fakeVault();
    expect(await vault.get({ guestId: 'teapot', installationId: INSTALLATION, fieldId: 'apiKey', version: VERSION_1 })).toBeNull();
    const unavailable = fakeVault(new Map(), false);
    await expect(unavailable.get({ guestId: 'teapot', installationId: INSTALLATION, fieldId: 'apiKey', version: VERSION_1 })).rejects.toBeInstanceOf(PluginSecretStorageError);
    await expect(unavailable.set({ guestId: 'teapot', installationId: INSTALLATION, fieldId: 'apiKey', version: VERSION_1 }, 'x')).rejects.toBeInstanceOf(PluginSecretStorageError);
    await expect(unavailable.delete({ guestId: 'teapot', installationId: INSTALLATION, fieldId: 'apiKey', version: VERSION_1 })).rejects.toBeInstanceOf(PluginSecretStorageError);
  });
});

describe('protected system vault backends', () => {
  it.runIf(process.platform === 'darwin')('stores, reads and deletes a secret in an isolated macOS keychain without putting it in a command argument', async () => {
    const root = await fs.mkdtemp(path.join(os.tmpdir(), 'oc-plugin-vault-mac-'));
    roots.push(root);
    const keychainPath = path.join(root, 'test.keychain-db');
    const home = path.join(root, 'home');
    await fs.mkdir(home, { recursive: true });
    execFileSync('/usr/bin/security', ['create-keychain', '-p', 'test-pass', keychainPath], { env: { ...process.env, HOME: home } });
    keychains.push({ keychain: keychainPath, home });
    const calls = [];
    const { spawn } = await import('node:child_process');
    const runCommand = (command, args, options) => new Promise((resolve, reject) => {
      calls.push({ command, args, input: options.input });
      const child = spawn(command, [...args], { env: options.env, stdio: ['pipe', 'pipe', 'pipe'], windowsHide: true });
      let stdout = '';
      let stderr = '';
      child.stdout.setEncoding('utf8');
      child.stderr.setEncoding('utf8');
      child.stdout.on('data', (chunk) => { stdout += chunk; });
      child.stderr.on('data', (chunk) => { stderr += chunk; });
      child.on('error', reject);
      child.on('close', (code) => resolve({ code, stdout, stderr }));
      if (options.input !== undefined) child.stdin.end(options.input, 'utf8');
      else child.stdin.end();
    });
    const vault = createPluginSecretVault({ dataDir: root, keychainPath, runCommand });
    expect(vault.available).toBe(true);
    const key = { guestId: 'teapot', installationId: INSTALLATION, fieldId: 'apiKey', version: VERSION_1 };
    expect(await vault.get(key)).toBeNull();
    await vault.set(key, 'sk-mac-secret-1');
    expect(await vault.get(key)).toBe('sk-mac-secret-1');
    await vault.set(key, 'sk-mac-secret-2');
    expect(await vault.get(key)).toBe('sk-mac-secret-2');
    for (const value of ['synthetic\r', 'synthetic\n', 'synthetic\r\n', 'Ω', 'openchamber:b64:YQ==', '6162630d']) {
      await vault.set(key, value);
      expect(await vault.get(key)).toBe(value);
    }
    expect(calls.some((call) => call.args.some((arg) => arg.includes('sk-mac-secret')))).toBe(false);
    expect(calls.some((call) => (call.input ?? '').includes(Buffer.from('sk-mac-secret-2', 'utf8').toString('hex')))).toBe(true);
    await vault.delete(key);
    expect(await vault.get(key)).toBeNull();
    await vault.delete(key);
    expect(calls.some((call) => call.args.some((arg) => arg.includes('sk-mac-secret')))).toBe(false);
  });

  it.runIf(process.platform === 'darwin')('reports unavailable when the system keychain tool is missing', async () => {
    const vault = createPluginSecretVault({ dataDir: path.resolve('/tmp/oc-test'), securityBinary: '/nonexistent/security' });
    expect(vault.available).toBe(false);
    await expect(vault.get({ guestId: 'teapot', installationId: INSTALLATION, fieldId: 'apiKey', version: VERSION_1 })).rejects.toBeInstanceOf(PluginSecretStorageError);
  });

  it('uses secret-tool on Linux with attributes in argv and the secret on stdin', async () => {
    const root = await fs.mkdtemp(path.join(os.tmpdir(), 'oc-plugin-vault-linux-'));
    roots.push(root);
    const binary = path.join(root, 'secret-tool');
    await fs.writeFile(binary, '#!/bin/sh\nexit 0\n', { mode: 0o755 });
    const calls = [];
    const stored = new Map();
    const attrKey = (args) => {
      const pairs = args.slice(args[0] === 'store' ? 2 : 1);
      return pairs.join('\0');
    };
    const runCommand = async (command, args, options) => {
      calls.push({ command, args, input: options.input });
      if (args[0] === 'store') {
        stored.set(attrKey(args), options.input);
        return { code: 0, stdout: '', stderr: '' };
      }
      if (args[0] === 'lookup') {
        const value = stored.get(attrKey(args));
        return value === undefined
          ? { code: 1, stdout: '', stderr: 'No such secret item\n' }
          : { code: 0, stdout: `${value}\n`, stderr: '' };
      }
      if (args[0] === 'clear') {
        stored.delete(attrKey(args));
        return { code: 0, stdout: '', stderr: '' };
      }
      return { code: 2, stdout: '', stderr: '' };
    };
    const vault = createPluginSecretVault({
      dataDir: root,
      platform: 'linux',
      env: { PATH: root, DBUS_SESSION_BUS_ADDRESS: 'unix:path=/tmp/bus' },
      secretToolBinary: binary,
      runCommand,
    });
    expect(vault.available).toBe(true);
    const key = { guestId: 'teapot', installationId: INSTALLATION, fieldId: 'apiKey', version: VERSION_1 };
    expect(await vault.get(key)).toBeNull();
    await vault.set(key, 'sk-linux-secret');
    expect(await vault.get(key)).toBe('sk-linux-secret');
    await vault.delete(key);
    expect(await vault.get(key)).toBeNull();
    expect(calls.flatMap((call) => call.args).join(' ')).not.toContain('sk-linux-secret');
    expect(calls.find((call) => call.args[0] === 'store').input).toBe('sk-linux-secret');
  });

  it('reports why protected storage is unavailable on Linux', async () => {
    const root = await fs.mkdtemp(path.join(os.tmpdir(), 'oc-plugin-vault-linux-unavailable-'));
    roots.push(root);
    const binary = path.join(root, 'secret-tool');
    const options = {
      dataDir: root,
      platform: 'linux',
      env: { PATH: '' },
      secretToolBinary: binary,
    };

    expect(createPluginSecretVault(options)).toMatchObject({ available: false, reason: 'no-libsecret' });

    await fs.writeFile(binary, '#!/bin/sh\nexit 0\n', { mode: 0o755 });
    expect(createPluginSecretVault(options)).toMatchObject({ available: false, reason: 'no-secret-service' });
  });

  it('stores only DPAPI ciphertext in a file on Windows and never puts the secret in command arguments', async () => {
    const root = await fs.mkdtemp(path.join(os.tmpdir(), 'oc-plugin-vault-win-'));
    roots.push(root);
    const binary = path.join(root, 'powershell.exe');
    await fs.writeFile(binary, '#!/bin/sh\nexit 0\n', { mode: 0o755 });
    const calls = [];
    const runCommand = async (_command, args, options) => {
      calls.push({ args, input: options.input });
      const script = args[args.length - 1];
      if (script.includes('Protect(')) {
        const bytes = Buffer.from(options.input, 'base64');
        const reversed = Buffer.from(bytes).reverse();
        return { code: 0, stdout: reversed.toString('base64'), stderr: '' };
      }
      if (script.includes('Unprotect(')) {
        const bytes = Buffer.from(options.input, 'base64');
        return { code: 0, stdout: Buffer.from(bytes).reverse().toString('base64'), stderr: '' };
      }
      return { code: 2, stdout: '', stderr: '' };
    };
    const vault = createPluginSecretVault({
      dataDir: root,
      platform: 'win32',
      env: { PATH: root },
      powershellBinary: binary,
      runCommand,
    });
    expect(vault.available).toBe(true);
    const key = { guestId: 'teapot', installationId: INSTALLATION, fieldId: 'apiKey', version: VERSION_1 };
    expect(await vault.get(key)).toBeNull();
    await vault.set(key, 'sk-windows-secret');
    expect(await vault.get(key)).toBe('sk-windows-secret');
    const files = await fs.readdir(path.join(root, 'plugin-secrets-vault'));
    expect(files).toHaveLength(1);
    const stored = await fs.readFile(path.join(root, 'plugin-secrets-vault', files[0]), 'utf8');
    expect(stored).not.toContain('sk-windows-secret');
    expect(calls.flatMap((call) => call.args).join(' ')).not.toContain('sk-windows-secret');
    await vault.delete(key);
    expect(await vault.get(key)).toBeNull();
  });
});
