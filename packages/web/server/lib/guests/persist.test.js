import { describe, expect, test } from 'bun:test';
import { spawn } from 'node:child_process';
import { once } from 'node:events';
import fs from 'node:fs/promises';
import os from 'node:os';
import path from 'node:path';

import { extensionFixture } from '../account-sync/test-support/extension.fixture.js';
import { importSyncedExtension, readPortableExtensions } from './sync-store.js';
import { extensionSourceId } from './sync-source.js';
import { installGuestFromZipBuffer } from './install.js';
import { findInstalledGuest } from './catalog.js';
import {
  extensionsPersistPath,
  guestCopiesDir,
  isCopiedGuestRoot,
  setCapabilityGrants,
  readExtensionStore,
  writeExtensionPaths,
  writeExtensionStore,
  ensureGuestStorageIds,
  updateExtensionStore,
  onExtensionStorePublished,
} from './persist.js';

describe('extensionsPersistPath', () => {
  test('joins the instance data dir and refuses a relative path', () => {
    const dataDir = path.join(os.tmpdir(), 'oc-instance-a');
    expect(extensionsPersistPath(dataDir)).toBe(path.join(dataDir, 'extensions.json'));
    expect(() => extensionsPersistPath('relative')).toThrow('absolute OpenChamber data dir');
    expect(() => extensionsPersistPath('')).toThrow('absolute OpenChamber data dir');
  });
});

describe('extension persist', () => {
  test('imports through the installer with the original ID and keeps a concurrent store change', async () => {
    const dir = await fs.mkdtemp(path.join(os.tmpdir(), 'oc-ext-import-'));
    const a = extensionsPersistPath(path.join(dir, 'a'));
    const b = extensionsPersistPath(path.join(dir, 'b'));
    const publications = [];
    const unsubscribe = onExtensionStorePublished((file, origin) => {
      if (file === a || file === b) publications.push({ file, origin });
    });
    try {
      const fixture = await extensionFixture(dir, 'demo');
      expect(await installGuestFromZipBuffer(fixture.bytes, a)).toMatchObject({ ok: true });
      const guest = await findInstalledGuest('demo', a);
      await setCapabilityGrants('demo', a, ['filesystem'], { filesystem: ['~/notes/**'] }, guest.packageRoot);
      const [item] = await readPortableExtensions(a);
      const key = extensionSourceId(item.source);
      expect(await importSyncedExtension({ persistPath: b }, key, item, (current) => current === null)).toEqual({ result: 'applied' });
      expect(await findInstalledGuest('demo', b)).toMatchObject({ id: 'demo', capabilityGrants: ['filesystem'] });
      expect(await importSyncedExtension({ persistPath: b }, key, null, (current) => current?.disabled === true)).toEqual({ result: 'changed' });
      expect(await readPortableExtensions(b)).toEqual([item]);
      expect(publications).toEqual([{ file: a, origin: 'user' }, { file: a, origin: 'user' }, { file: b, origin: undefined }]);
    } finally {
      unsubscribe();
      await fs.rm(dir, { recursive: true, force: true });
    }
  });

  test('round-trips paths and treats a missing file as empty', async () => {
    const dir = await fs.mkdtemp(path.join(os.tmpdir(), 'oc-ext-'));
    const file = extensionsPersistPath(dir);
    expect((await readExtensionStore(file)).paths).toEqual([]);
    await writeExtensionPaths(['/one', '/two'], file);
    expect((await readExtensionStore(file)).paths).toEqual(['/one', '/two']);
    await fs.rm(dir, { recursive: true, force: true });
  });

  test('keeps two instance stores apart', async () => {
    const parent = await fs.mkdtemp(path.join(os.tmpdir(), 'oc-ext-'));
    const a = extensionsPersistPath(path.join(parent, 'a'));
    const b = extensionsPersistPath(path.join(parent, 'b'));
    await writeExtensionPaths(['/one'], a);
    await writeExtensionPaths(['/two'], b);
    expect((await readExtensionStore(a)).paths).toEqual(['/one']);
    expect((await readExtensionStore(b)).paths).toEqual(['/two']);
    await fs.rm(parent, { recursive: true, force: true });
  });

  test('reads a path-only store and keeps zip sources', async () => {
    const dir = await fs.mkdtemp(path.join(os.tmpdir(), 'oc-ext-'));
    const file = extensionsPersistPath(dir);
    await fs.writeFile(file, `${JSON.stringify({ paths: ['/one'] })}\n`, 'utf8');
    expect(await readExtensionStore(file)).toEqual({
      paths: ['/one'],
      sources: {},
      gitOrigins: {},
      capabilityGrants: {},
      capabilityScopes: {},
      disabledGuests: {},
      guestFolders: {},
      serviceSocketOverrides: {},
    });
    await writeExtensionStore(file, {
      paths: ['/one', '/two'],
      sources: { '/one': 'path', '/two': 'zip' },
    });
    expect(await readExtensionStore(file)).toEqual({
      paths: ['/one', '/two'],
      sources: { '/two': 'zip' },
      gitOrigins: {},
      capabilityGrants: {},
      capabilityScopes: {},
      disabledGuests: {},
      guestFolders: {},
      serviceSocketOverrides: {},
    });
    await writeExtensionPaths(['/two'], file);
    expect(await readExtensionStore(file)).toEqual({
      paths: ['/two'],
      sources: { '/two': 'zip' },
      gitOrigins: {},
      capabilityGrants: {},
      capabilityScopes: {},
      disabledGuests: {},
      guestFolders: {},
      serviceSocketOverrides: {},
    });
    expect(guestCopiesDir(file)).toBe(path.join(dir, 'extensions'));
    expect(isCopiedGuestRoot(path.join(dir, 'extensions', 'hello'), file)).toBe(true);
    expect(isCopiedGuestRoot(path.join(dir, 'other', 'hello'), file)).toBe(false);
    await fs.rm(dir, { recursive: true, force: true });
  });

  test('round-trips service grants', async () => {
    const dir = await fs.mkdtemp(path.join(os.tmpdir(), 'oc-ext-'));
    const file = extensionsPersistPath(dir);
    await writeExtensionStore(file, {
      paths: ['/one'],
      sources: {},
      gitOrigins: {},
      capabilityGrants: { docker: ['service'] },
    });
    expect(await readExtensionStore(file)).toEqual({
      paths: ['/one'],
      sources: {},
      gitOrigins: {},
      capabilityGrants: { docker: ['service'] },
      capabilityScopes: {},
      disabledGuests: {},
      guestFolders: {},
      serviceSocketOverrides: {},
    });
    await fs.rm(dir, { recursive: true, force: true });
  });

  test('round-trips service socket overrides', async () => {
    const dir = await fs.mkdtemp(path.join(os.tmpdir(), 'oc-ext-'));
    const file = extensionsPersistPath(dir);
    await writeExtensionStore(file, {
      paths: ['/one'],
      sources: {},
      gitOrigins: {},
      capabilityGrants: { docker: ['service'] },
      serviceSocketOverrides: { docker: { docker: '/custom/docker.sock' } },
    });
    expect(await readExtensionStore(file)).toEqual({
      paths: ['/one'],
      sources: {},
      gitOrigins: {},
      capabilityGrants: { docker: ['service'] },
      capabilityScopes: {},
      disabledGuests: {},
      guestFolders: {},
      serviceSocketOverrides: { docker: { docker: '/custom/docker.sock' } },
    });
    await writeExtensionPaths(['/one'], file);
    expect(await readExtensionStore(file)).toEqual({
      paths: ['/one'],
      sources: {},
      gitOrigins: {},
      capabilityGrants: { docker: ['service'] },
      capabilityScopes: {},
      disabledGuests: {},
      guestFolders: {},
      serviceSocketOverrides: { docker: { docker: '/custom/docker.sock' } },
    });
    await fs.rm(dir, { recursive: true, force: true });
  });

  test('round-trips disabled guests', async () => {
    const dir = await fs.mkdtemp(path.join(os.tmpdir(), 'oc-ext-'));
    const file = extensionsPersistPath(dir);
    await writeExtensionStore(file, {
      paths: ['/one'],
      sources: {},
      disabledGuests: { docker: true },
    });
    expect(await readExtensionStore(file)).toEqual({
      paths: ['/one'],
      sources: {},
      gitOrigins: {},
      capabilityGrants: {},
      capabilityScopes: {},
      disabledGuests: { docker: true },
      guestFolders: {},
      serviceSocketOverrides: {},
    });
    await fs.rm(dir, { recursive: true, force: true });
  });

  test('keeps the store whole under concurrent writes', async () => {
    const dir = await fs.mkdtemp(path.join(os.tmpdir(), 'oc-guest-persist-'));
    const file = extensionsPersistPath(dir);
    try {
      await Promise.all(Array.from({ length: 12 }, (_, index) => (
        writeExtensionStore(file, { paths: [`/guests/${index}`] })
      )));
      const store = await readExtensionStore(file);
      expect(store.paths).toHaveLength(1);
    } finally {
      await fs.rm(dir, { recursive: true, force: true });
    }
  });

  test('drops grants this build no longer knows instead of refusing the store', async () => {
    const dir = await fs.mkdtemp(path.join(os.tmpdir(), 'oc-ext-'));
    const persistPath = extensionsPersistPath(dir);
    await fs.writeFile(persistPath, JSON.stringify({
      paths: ['/tmp/old-echo', '/tmp/tasks'],
      capabilityGrants: { 'old-echo': ['agent'], tasks: ['prompt', 'made-up', 'sessions'] },
    }));
    try {
      const store = await readExtensionStore(persistPath);
      expect(store.paths).toEqual(['/tmp/old-echo', '/tmp/tasks']);
      expect(store.capabilityGrants).toEqual({ 'old-echo': [], tasks: ['prompt', 'sessions'] });
    } finally {
      await fs.rm(dir, { recursive: true, force: true });
    }
  });

  test('refuses a corrupt store', async () => {
    const dir = await fs.mkdtemp(path.join(os.tmpdir(), 'oc-ext-'));
    const file = extensionsPersistPath(dir);
    await fs.writeFile(file, '{"paths":[1]}', 'utf8');
    try {
      (await readExtensionStore(file)).paths;
      throw new Error('should have thrown');
    } catch (error) {
      expect(error).toBeInstanceOf(Error);
      expect(String(error)).toContain('Invalid extensions store');
    }
    await fs.rm(dir, { recursive: true, force: true });
  });

  test('keeps git origins for installed git copies and drops malformed ones', async () => {
    const dir = await fs.mkdtemp(path.join(os.tmpdir(), 'oc-ext-'));
    const file = extensionsPersistPath(dir);
    await writeExtensionStore(file, {
      paths: ['/git', '/zip', '/folder'],
      sources: { '/git': 'git', '/zip': 'zip' },
      gitOrigins: {
        '/git': { url: 'https://github.com/acme/panel.git', ref: 'v1' },
        '/zip': { url: 'https://example.com/ignored.git' },
        '/folder': { url: 'https://example.com/ignored.git' },
        '/gone': { url: 'https://example.com/ignored.git' },
      },
    });
    expect((await readExtensionStore(file)).gitOrigins).toEqual({
      '/git': { url: 'https://github.com/acme/panel.git', ref: 'v1' },
    });

    await writeExtensionPaths(['/zip'], file);
    expect((await readExtensionStore(file)).gitOrigins).toEqual({});

    await fs.writeFile(file, `${JSON.stringify({
      paths: ['/a', '/b'],
      sources: { '/a': 'git', '/b': 'git' },
      gitOrigins: { '/a': { url: 'https://github.com/acme/a.git' }, '/b': { ref: 'main' }, '/c': 'nope' },
    })}\n`, 'utf8');
    const tolerant = await readExtensionStore(file);
    expect(tolerant.paths).toEqual(['/a', '/b']);
    expect(tolerant.gitOrigins).toEqual({ '/a': { url: 'https://github.com/acme/a.git' } });

    await fs.rm(dir, { recursive: true, force: true });
  });
});

describe('concurrent store changes', () => {
  test('an import sees an enable change committed by another host under the store lock', async () => {
    const dir = await fs.mkdtemp(path.join(os.tmpdir(), 'oc-ext-shared-'));
    const file = extensionsPersistPath(dir);
    const childScript = `
      import { updateExtensionStore } from ${JSON.stringify(new URL('./persist.ts', import.meta.url).href)};
      await updateExtensionStore(process.argv[1], async (store) => {
        console.log('writing');
        await new Promise((resolve) => process.stdin.on('end', resolve).resume());
        return { ...store, disabledGuests: { demo: true } };
      });
    `;
    let child;
    let exit;
    try {
      const fixture = await extensionFixture(dir, 'demo');
      expect(await installGuestFromZipBuffer(fixture.bytes, file)).toMatchObject({ ok: true });
      const [item] = await readPortableExtensions(file);
      expect(await findInstalledGuest('demo', file)).toMatchObject({ enabled: true });
      const register = new URL('../../../scripts/register-server-sources.mjs', import.meta.url);
      child = spawn('node', ['--import', register.href, '--input-type=module', '-e', childScript, file], { stdio: ['pipe', 'pipe', 'inherit'] });
      exit = once(child, 'exit');
      const state = await Promise.race([once(child.stdout, 'data').then(() => 'writing'), exit.then(() => 'exited')]);
      expect(state).toBe('writing');
      const waiting = Promise.withResolvers();
      const open = fs.open;
      fs.open = async (target, flags, ...args) => {
        try {
          return await open(target, flags, ...args);
        } catch (error) {
          if (target === `${file}.write.lock` && flags === 'wx') waiting.resolve(error.code);
          throw error;
        }
      };
      const attempt = importSyncedExtension({ persistPath: file }, extensionSourceId(item.source), null,
        (current) => current?.disabled === false);
      try {
        expect(await Promise.race([attempt, waiting.promise])).toBe('EEXIST');
      } finally {
        fs.open = open;
        child.stdin.end();
        await exit;
        await attempt;
      }
      expect(await attempt).toEqual({ result: 'changed' });
      expect(await findInstalledGuest('demo', file)).toMatchObject({ enabled: false });
      expect((await readExtensionStore(file)).pendingSyncRemovals).toBeUndefined();
    } finally {
      if (child?.exitCode === null) child.kill();
      await exit;
      await fs.rm(dir, { recursive: true, force: true });
    }
  });

  test('does not mint a stale installation identity and preserves unrelated concurrent changes', async () => {
    const dir = await fs.mkdtemp(path.join(os.tmpdir(), 'oc-guest-persist-'));
    const file = extensionsPersistPath(dir);
    try {
      await writeExtensionStore(file, { paths: ['/old', '/other'] });
      const old = await ensureGuestStorageIds(file, [{ id: 'board', storedPath: '/old', builtIn: false }]);
      await updateExtensionStore(file, (current) => ({ ...current, paths: current.paths.filter((entry) => entry !== '/old') }));
      expect(await ensureGuestStorageIds(file, [{ id: 'board', storedPath: '/old', builtIn: false }])).toEqual({});
      expect((await readExtensionStore(file)).storageIds?.board).toBe(old.board);
      await updateExtensionStore(file, (current) => {
        const storageIds = { ...current.storageIds };
        delete storageIds.board;
        return { ...current, paths: [...current.paths, '/new'], storageIds };
      });
      const fresh = await ensureGuestStorageIds(file, [{ id: 'board', storedPath: '/new', builtIn: false }]);
      expect(fresh.board).not.toBe(old.board);
      await Promise.all([
        ensureGuestStorageIds(file, [{ id: 'other', storedPath: '/other', builtIn: false }]),
        setCapabilityGrants('board', file, ['prompt'], null),
      ]);
      const store = await readExtensionStore(file);
      expect(store.storageIds?.other).toMatch(/^[0-9a-f-]{36}$/);
      expect(store.capabilityGrants.board).toEqual(['prompt']);
    } finally {
      await fs.rm(dir, { recursive: true, force: true });
    }
  });

  test('two approvals at once both land', async () => {
    const dir = await fs.mkdtemp(path.join(os.tmpdir(), 'oc-guest-persist-'));
    const file = extensionsPersistPath(dir);
    try {
      await writeExtensionStore(file, { paths: ['/a', '/b'] });
      await Promise.all([
        setCapabilityGrants('alpha', file, ['prompt'], null),
        setCapabilityGrants('beta', file, ['filesystem'], { filesystem: ['~/notes/**'] }),
      ]);
      const store = await readExtensionStore(file);
      expect(store.capabilityGrants).toEqual({ alpha: ['prompt'], beta: ['filesystem'] });
      expect(store.capabilityScopes).toEqual({ beta: { filesystem: ['~/notes/**'] } });
    } finally {
      await fs.rm(dir, { recursive: true, force: true });
    }
  });

  test('withdrawing approval also drops the recorded scope', async () => {
    const dir = await fs.mkdtemp(path.join(os.tmpdir(), 'oc-guest-persist-'));
    const file = extensionsPersistPath(dir);
    try {
      await writeExtensionStore(file, { paths: ['/a'] });
      await setCapabilityGrants('alpha', file, ['network'], { apiOrigin: 'https://api.example' });
      expect((await readExtensionStore(file)).capabilityScopes).toEqual({ alpha: { apiOrigin: 'https://api.example' } });
      await setCapabilityGrants('alpha', file, []);
      const store = await readExtensionStore(file);
      expect(store.capabilityGrants).toEqual({});
      expect(store.capabilityScopes).toEqual({});
    } finally {
      await fs.rm(dir, { recursive: true, force: true });
    }
  });

  test('drops a malformed scope entry on read instead of refusing the store', async () => {
    const dir = await fs.mkdtemp(path.join(os.tmpdir(), 'oc-guest-persist-'));
    const file = extensionsPersistPath(dir);
    try {
      await fs.writeFile(file, JSON.stringify({
        paths: ['/a'],
        capabilityGrants: { alpha: ['filesystem'], beta: ['network'] },
        capabilityScopes: { alpha: { filesystem: 'not-a-list' }, beta: { apiOrigin: 'https://api.example' } },
      }));
      const store = await readExtensionStore(file);
      expect(store.capabilityScopes).toEqual({ beta: { apiOrigin: 'https://api.example' } });
    } finally {
      await fs.rm(dir, { recursive: true, force: true });
    }
  });
});

describe('session event scopes', () => {
  test('round-trips the service grant\'s session events scope', async () => {
    const dir = await fs.mkdtemp(path.join(os.tmpdir(), 'oc-guest-persist-'));
    const file = extensionsPersistPath(dir);
    try {
      const scope = { service: { exec: [], sockets: [], sessionEvents: { events: ['question-asked', 'turn-finished'], content: true } } };
      await writeExtensionStore(file, {
        paths: ['/a'],
        sources: {},
        gitOrigins: {},
        capabilityGrants: { alpha: ['service', 'transcript'] },
        capabilityScopes: { alpha: scope },
      });
      expect((await readExtensionStore(file)).capabilityScopes).toEqual({ alpha: scope });
      // A malformed subscription drops that guest's scope, as any other malformed scope does.
      await fs.writeFile(file, JSON.stringify({
        paths: ['/a'],
        capabilityGrants: { alpha: ['service'] },
        capabilityScopes: { alpha: { service: { exec: [], sockets: [], sessionEvents: { events: 'turn-finished', content: true } } } },
      }));
      expect((await readExtensionStore(file)).capabilityScopes).toEqual({});
    } finally {
      await fs.rm(dir, { recursive: true, force: true });
    }
  });
});

describe('notification channel scopes', () => {
  test('round-trips the service grant\'s channel scope', async () => {
    const dir = await fs.mkdtemp(path.join(os.tmpdir(), 'oc-guest-persist-'));
    const file = extensionsPersistPath(dir);
    try {
      const scope = { service: { exec: [], sockets: [], notifications: { kind: 'fixed', origin: 'https://slack.com' } } };
      await writeExtensionStore(file, { paths: ['/a'], sources: {}, gitOrigins: {}, capabilityGrants: { alpha: ['service'] }, capabilityScopes: { alpha: scope } });
      expect((await readExtensionStore(file)).capabilityScopes).toEqual({ alpha: scope });
      const typed = { service: { exec: [], sockets: [], notifications: { kind: 'user' } } };
      await writeExtensionStore(file, { paths: ['/a'], sources: {}, gitOrigins: {}, capabilityGrants: { alpha: ['service'] }, capabilityScopes: { alpha: typed } });
      expect((await readExtensionStore(file)).capabilityScopes).toEqual({ alpha: typed });
    } finally {
      await fs.rm(dir, { recursive: true, force: true });
    }
  });
});

describe('quota scopes', () => {
  test('round-trips the service grant\'s quota scope, an empty list included', async () => {
    const dir = await fs.mkdtemp(path.join(os.tmpdir(), 'oc-guest-persist-'));
    const file = extensionsPersistPath(dir);
    try {
      const scope = { service: { exec: [], sockets: [], quota: { providers: ['deepinfra', 'openrouter'] } } };
      await writeExtensionStore(file, { paths: ['/a'], sources: {}, gitOrigins: {}, capabilityGrants: { alpha: ['service'] }, capabilityScopes: { alpha: scope } });
      expect((await readExtensionStore(file)).capabilityScopes).toEqual({ alpha: scope });
      const empty = { service: { exec: [], sockets: [], quota: { providers: [] } } };
      await writeExtensionStore(file, { paths: ['/a'], sources: {}, gitOrigins: {}, capabilityGrants: { alpha: ['service'] }, capabilityScopes: { alpha: empty } });
      expect((await readExtensionStore(file)).capabilityScopes).toEqual({ alpha: empty });
    } finally {
      await fs.rm(dir, { recursive: true, force: true });
    }
  });
});

describe('tracker scopes', () => {
  test('round-trips the service grant\'s tracker scope', async () => {
    const dir = await fs.mkdtemp(path.join(os.tmpdir(), 'oc-guest-persist-'));
    const file = extensionsPersistPath(dir);
    try {
      const scope = { service: { exec: [], sockets: [], tracker: { instances: { kind: 'fixed', origin: 'https://acme.atlassian.net' }, oauth: { authorizeUrl: 'https://auth.example/a', tokenUrl: 'https://auth.example/t' }, urls: ['/browse/{id}'] } } };
      await writeExtensionStore(file, { paths: ['/a'], sources: {}, gitOrigins: {}, capabilityGrants: { alpha: ['service'] }, capabilityScopes: { alpha: scope } });
      expect((await readExtensionStore(file)).capabilityScopes).toEqual({ alpha: scope });
      const typed = { service: { exec: [], sockets: [], tracker: { instances: { kind: 'user' }, oauth: null, urls: ['/issue/{id}'] } } };
      await writeExtensionStore(file, { paths: ['/a'], sources: {}, gitOrigins: {}, capabilityGrants: { alpha: ['service'] }, capabilityScopes: { alpha: typed } });
      expect((await readExtensionStore(file)).capabilityScopes).toEqual({ alpha: typed });
    } finally {
      await fs.rm(dir, { recursive: true, force: true });
    }
  });
});

describe('links scopes', () => {
  test('round-trips the links scope, with and without link templates', async () => {
    const dir = await fs.mkdtemp(path.join(os.tmpdir(), 'oc-guest-persist-'));
    const file = extensionsPersistPath(dir);
    try {
      const scope = { links: { action: 'open', keys: ['DEMO'], origin: 'https://tasks.example.com', identifier: 'key-number', urls: ['/tasks/{id}'] } };
      await writeExtensionStore(file, { paths: ['/a'], sources: {}, gitOrigins: {}, capabilityGrants: { alpha: ['links'] }, capabilityScopes: { alpha: scope } });
      expect((await readExtensionStore(file)).capabilityScopes).toEqual({ alpha: scope });
      const textOnly = { links: { action: 'open', keys: ['DEMO'], origin: null, identifier: null, urls: [] } };
      await writeExtensionStore(file, { paths: ['/a'], sources: {}, gitOrigins: {}, capabilityGrants: { alpha: ['links'] }, capabilityScopes: { alpha: textOnly } });
      expect((await readExtensionStore(file)).capabilityScopes).toEqual({ alpha: textOnly });
    } finally {
      await fs.rm(dir, { recursive: true, force: true });
    }
  });
});

describe('toolFrames capability scope', () => {
  test('round-trips toolFrames scope and drops malformed entries', async () => {
    const dir = await fs.mkdtemp(path.join(os.tmpdir(), 'oc-guest-persist-'));
    const file = extensionsPersistPath(dir);
    try {
      const scope = { toolFrames: ['chart_*', 'metrics_*'] };
      await writeExtensionStore(file, { paths: ['/a'], sources: {}, gitOrigins: {}, capabilityGrants: { alpha: ['toolFrames'] }, capabilityScopes: { alpha: scope } });
      expect((await readExtensionStore(file)).capabilityScopes).toEqual({ alpha: scope });

      await fs.writeFile(file, JSON.stringify({
        paths: ['/a'],
        capabilityGrants: { alpha: ['toolFrames'], beta: ['toolFrames'] },
        capabilityScopes: { alpha: { toolFrames: [''] }, beta: scope },
      }));
      expect((await readExtensionStore(file)).capabilityScopes).toEqual({ beta: scope });
    } finally {
      await fs.rm(dir, { recursive: true, force: true });
    }
  });
});
