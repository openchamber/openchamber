import { describe, expect, test } from 'bun:test';
import fs from 'node:fs/promises';
import os from 'node:os';
import path from 'node:path';

import { spawnSync } from 'node:child_process';

import { invalidateGuestCatalog, listInstalledGuests } from './catalog.js';
import { buildStoreZip } from './extract-zip.test.js';
import { isAllowedInstallHost, prepareGuestGitNetwork, resolveInstallAddresses } from './clone.js';
import {
  downloadZip,
  installGuestFromGitSource,
  installGuestFromPath,
  installGuestFromUrl,
  parseInstallRequest,
  uninstallGuest,
} from './install.js';
import { guestCopiesDir, readExtensionStore, setCapabilityGrants, setGuestNotifyEnabled, writeExtensionPaths } from './persist.js';
import { guestDataDir, runGuestStorage } from './storage.js';

const writeGuest = async (root, id) => {
  await fs.mkdir(path.join(root, 'panel'), { recursive: true });
  await fs.writeFile(path.join(root, 'panel', 'index.html'), '<html></html>');
  await fs.writeFile(path.join(root, 'package.json'), JSON.stringify({
    name: `@openchamber/${id}`,
    version: '1.0.0',
    openchamber: {
      apiVersion: 1,
      contributes: {
        panel: { id, name: id, icon: 'window', entry: 'panel/index.html' },
      },
    },
  }));
};

describe('installGuestFromPath', () => {
  test('replaces a moved folder without carrying grants and can uninstall a missing folder', async () => {
    const dir = await fs.mkdtemp(path.join(os.tmpdir(), 'oc-moved-'));
    try {
      const persistPath = path.join(dir, 'extensions.json');
      const original = path.join(dir, 'original');
      const moved = path.join(dir, 'moved');
      await writeGuest(original, 'moved');
      expect((await installGuestFromPath(original, persistPath)).ok).toBe(true);
      await setCapabilityGrants('moved', persistPath, ['files']);
      await fs.rename(original, moved);
      invalidateGuestCatalog(persistPath);
      expect(await listInstalledGuests({ persistPath })).toEqual([]);
      expect(await installGuestFromPath(moved, persistPath)).toMatchObject({ ok: false, code: 'id-taken' });
      expect(await installGuestFromPath(moved, persistPath, { replace: true })).toMatchObject({ ok: true, replaced: true });
      const store = await readExtensionStore(persistPath);
      expect(store.installedIds).toEqual({ [await fs.realpath(moved)]: 'moved' });
      expect(store.capabilityGrants?.moved).toBeUndefined();
      await fs.rename(moved, original);
      invalidateGuestCatalog(persistPath);
      expect(await uninstallGuest('moved', persistPath)).toEqual({ ok: true });
      expect((await installGuestFromPath(original, persistPath)).ok).toBe(true);
    } finally {
      await fs.rm(dir, { recursive: true, force: true });
    }
  });

  for (const legacy of [false, true]) {
    test(`keeps an id bound to its folder after a manifest edit (${legacy ? 'migrated' : 'new'} store)`, async () => {
      const dir = await fs.mkdtemp(path.join(os.tmpdir(), 'oc-owner-'));
      try {
        const persistPath = path.join(dir, 'extensions.json');
        const first = path.join(dir, 'first');
        const second = path.join(dir, 'second');
        await writeGuest(first, 'first');
        await writeGuest(second, 'second');
        if (legacy) {
          await writeExtensionPaths([first, second], persistPath);
        } else {
          expect((await installGuestFromPath(first, persistPath)).ok).toBe(true);
          expect((await installGuestFromPath(second, persistPath)).ok).toBe(true);
        }
        const [, owner] = await listInstalledGuests({ persistPath });
        await writeGuest(first, 'second');
        invalidateGuestCatalog(persistPath);
        expect(await listInstalledGuests({ persistPath })).toEqual([owner]);
        expect(await installGuestFromPath(first, persistPath, { replace: true })).toMatchObject({ ok: false, code: 'id-taken' });
        await fs.rm(second, { recursive: true });
        invalidateGuestCatalog(persistPath);
        expect(await listInstalledGuests({ persistPath })).toEqual([]);
        await writeGuest(first, 'first');
        invalidateGuestCatalog(persistPath);
        expect((await listInstalledGuests({ persistPath })).map(({ id }) => id)).toEqual(['first']);
      } finally {
        await fs.rm(dir, { recursive: true, force: true });
      }
    });
  }

  test('installs a folder extension and refuses a second copy', async () => {
    const dir = await fs.mkdtemp(path.join(os.tmpdir(), 'oc-ext-'));
    const persistPath = path.join(dir, 'extensions.json');
    const guestRoot = path.join(dir, 'clone');
    await writeGuest(guestRoot, 'clone-hello');

    expect(parseInstallRequest({ path: guestRoot })).toEqual({ path: guestRoot });
    expect(parseInstallRequest({ url: 'https://github.com/acme/panel.git' })).toEqual({
      url: 'https://github.com/acme/panel.git',
    });
    expect(parseInstallRequest({ path: guestRoot, replace: true })).toEqual({
      path: guestRoot,
      replace: true,
    });
    expect(parseInstallRequest({})).toBeNull();
    expect(parseInstallRequest({ path: guestRoot, url: 'https://github.com/acme/panel.git' })).toBeNull();

    const installed = await installGuestFromPath(guestRoot, persistPath);
    expect(installed.ok).toBe(true);
    if (!installed.ok) {
      throw new Error('expected install');
    }
    expect(installed.guest.id).toBe('clone-hello');
    expect(installed.guest.source).toBe('path');

    const listed = await listInstalledGuests({ persistPath });
    expect(listed.some((guest) => guest.id === 'clone-hello')).toBe(true);
    const firstStorageId = (await readExtensionStore(persistPath)).storageIds['clone-hello'];
    expect(firstStorageId).toMatch(/^[0-9a-f-]{36}$/);
    await runGuestStorage(persistPath, 'clone-hello', { op: 'set', key: 'kept', value: 1 }, async () => {});

    const again = await installGuestFromPath(guestRoot, persistPath);
    expect(again).toEqual({ ok: false, code: 'already-installed', id: 'clone-hello' });

    const replacedSame = await installGuestFromPath(guestRoot, persistPath, { replace: true });
    expect(replacedSame.ok).toBe(true);
    if (!replacedSame.ok) {
      throw new Error('expected replace');
    }
    expect(replacedSame.replaced).toBe(true);
    expect((await readExtensionStore(persistPath)).storageIds['clone-hello']).toBe(firstStorageId);

    const otherRoot = path.join(dir, 'other');
    await writeGuest(otherRoot, 'clone-hello');
    const taken = await installGuestFromPath(otherRoot, persistPath);
    expect(taken).toEqual({ ok: false, code: 'id-taken', id: 'clone-hello' });

    const replacedOther = await installGuestFromPath(otherRoot, persistPath, { replace: true });
    expect(replacedOther.ok).toBe(true);
    if (!replacedOther.ok) {
      throw new Error('expected replace other');
    }
    expect(replacedOther.replaced).toBe(true);
    expect(replacedOther.guest.path).toBe(await fs.realpath(otherRoot));
    expect((await readExtensionStore(persistPath)).storageIds['clone-hello']).toBe(firstStorageId);
    expect(await runGuestStorage(persistPath, 'clone-hello', { op: 'get', key: 'kept' }, async () => {})).toMatchObject({ found: true, value: 1 });

    const relative = await installGuestFromPath('clone', persistPath);
    expect(relative).toEqual({ ok: false, code: 'invalid-path' });

    const badIdRoot = path.join(dir, 'bad-id');
    await writeGuest(badIdRoot, 'Not Kebab');
    const badId = await installGuestFromPath(badIdRoot, persistPath);
    // The parser's reason travels with the refusal, so the author learns which field broke.
    expect(badId).toEqual({ ok: false, code: 'invalid-manifest', reason: expect.stringContaining('kebab-case') });

    const serviceFile = path.join(guestDataDir(persistPath, 'clone-hello'), 'state.json');
    await fs.mkdir(path.dirname(serviceFile), { recursive: true });
    await fs.writeFile(serviceFile, '{}');
    const [beforeRemove] = await listInstalledGuests({ persistPath });
    expect(await setGuestNotifyEnabled(persistPath, beforeRemove, true)).toBe(true);
    expect((await readExtensionStore(persistPath)).notifyEnabledGuests?.['clone-hello']).toBe(true);
    expect(await uninstallGuest('clone-hello', persistPath, { preserveStorageId: true })).toEqual({ ok: true });
    await expect(fs.stat(serviceFile)).resolves.toBeTruthy();
    expect((await readExtensionStore(persistPath)).notifyEnabledGuests?.['clone-hello']).toBeUndefined();
    expect(await setGuestNotifyEnabled(persistPath, beforeRemove, true)).toBe(false);
    expect((await installGuestFromPath(otherRoot, persistPath)).ok).toBe(true);
    const [beforeUninstall] = await listInstalledGuests({ persistPath });
    expect(await setGuestNotifyEnabled(persistPath, beforeUninstall, true)).toBe(true);

    const removed = await uninstallGuest('clone-hello', persistPath);
    expect(removed).toEqual({ ok: true });
    await expect(fs.stat(path.dirname(serviceFile))).rejects.toMatchObject({ code: 'ENOENT' });
    expect(await runGuestStorage(persistPath, 'clone-hello', { op: 'get', key: 'kept' }, async () => {})).toMatchObject({ found: false });
    const after = await listInstalledGuests({ persistPath });
    expect(after.some((guest) => guest.id === 'clone-hello')).toBe(false);
    expect((await readExtensionStore(persistPath)).storageIds?.['clone-hello']).toBeUndefined();
    expect((await readExtensionStore(persistPath)).notifyEnabledGuests?.['clone-hello']).toBeUndefined();

    const reinstalled = await installGuestFromPath(otherRoot, persistPath);
    expect(reinstalled.ok).toBe(true);
    expect(reinstalled.ok && reinstalled.guest.notifyEnabled).toBeUndefined();
    expect((await readExtensionStore(persistPath)).storageIds['clone-hello']).not.toBe(firstStorageId);
    expect(await setGuestNotifyEnabled(persistPath, beforeUninstall, true)).toBe(false);
    expect((await listInstalledGuests({ persistPath }))[0].notifyEnabled).toBe(false);

    const missing = await uninstallGuest('hello', persistPath);
    expect(missing).toEqual({ ok: false, code: 'not-found' });

    await fs.rm(dir, { recursive: true, force: true });
  });

  test('refuses a panel that has TypeScript but no built script', async () => {
    const dir = await fs.mkdtemp(path.join(os.tmpdir(), 'oc-ext-'));
    const persistPath = path.join(dir, 'extensions.json');
    const guestRoot = path.join(dir, 'source-only');
    await fs.mkdir(path.join(guestRoot, 'panel'), { recursive: true });
    await fs.writeFile(path.join(guestRoot, 'panel', 'index.html'), '<script src="./main.js"></script>');
    await fs.writeFile(path.join(guestRoot, 'panel', 'main.ts'), 'console.log(1)');
    await fs.writeFile(path.join(guestRoot, 'package.json'), JSON.stringify({
      name: '@openchamber/source-only',
      version: '1.0.0',
      openchamber: {
        apiVersion: 1,
        contributes: {
          panel: { id: 'source-only', name: 'Source', icon: 'window', entry: 'panel/index.html' },
        },
      },
    }));
    const missing = await installGuestFromPath(guestRoot, persistPath);
    expect(missing).toEqual({ ok: false, code: 'missing-build' });
    await fs.rm(dir, { recursive: true, force: true });
  });

  test('reports a newer engine floor before an unknown manifest field', async () => {
    const dir = await fs.mkdtemp(path.join(os.tmpdir(), 'oc-ext-'));
    const persistPath = path.join(dir, 'extensions.json');
    const guestRoot = path.join(dir, 'future');
    await fs.mkdir(path.join(guestRoot, 'panel'), { recursive: true });
    await fs.writeFile(path.join(guestRoot, 'panel', 'index.html'), '<html></html>');
    const packagePath = path.join(guestRoot, 'package.json');
    const manifest = {
      name: '@openchamber/future',
      version: '1.0.0',
      openchamber: {
        apiVersion: 1,
        engines: { openchamber: '>=9.9.9' },
        contributes: {
          panel: { id: 'future', name: 'Future', icon: 'window', entry: 'panel/index.html' },
        },
      },
    };
    const { contributes } = manifest.openchamber;
    await fs.writeFile(packagePath, JSON.stringify({
      ...manifest,
      openchamber: {
        ...manifest.openchamber,
        contributes: {
          ...contributes,
          blocks: [{ name: 'FutureBlock', description: 'A block', args: [], entry: 'block.html', future: true }],
        },
      },
    }));

    const refused = await installGuestFromPath(guestRoot, persistPath, { openchamberVersion: '1.22.0' });
    expect(refused).toEqual({ ok: false, code: 'host-too-old', required: '9.9.9' });

    await fs.writeFile(packagePath, JSON.stringify(manifest));
    const allowed = await installGuestFromPath(guestRoot, persistPath, { openchamberVersion: '9.9.9' });
    expect(allowed.ok).toBe(true);

    await fs.rm(dir, { recursive: true, force: true });
  });

  test('keeps two instance catalogs apart', async () => {
    const parent = await fs.mkdtemp(path.join(os.tmpdir(), 'oc-ext-'));
    const persistA = path.join(parent, 'a', 'extensions.json');
    const persistB = path.join(parent, 'b', 'extensions.json');
    const guestRoot = path.join(parent, 'clone');
    await writeGuest(guestRoot, 'clone-hello');

    const installed = await installGuestFromPath(guestRoot, persistA);
    expect(installed.ok).toBe(true);
    expect(await listInstalledGuests({ persistPath: persistB })).toEqual([]);
    expect((await listInstalledGuests({ persistPath: persistA })).some((guest) => guest.id === 'clone-hello')).toBe(true);

    await fs.rm(parent, { recursive: true, force: true });
  });

  test('installs a zip, keeps its storage through a replace and deletes both on uninstall', async () => {
    const dir = await fs.mkdtemp(path.join(os.tmpdir(), 'oc-ext-'));
    const persistPath = path.join(dir, 'extensions.json');
    const zipPath = path.join(dir, 'panel.zip');
    await fs.writeFile(zipPath, buildStoreZip([
      { name: 'package.json', data: JSON.stringify({
        name: '@openchamber/zip-hello',
        version: '1.0.0',
        openchamber: {
          apiVersion: 1,
          contributes: {
            panel: { id: 'zip-hello', name: 'Zip', icon: 'window', entry: 'panel/index.html' },
          },
        },
      }) },
      { name: 'panel/index.html', data: '<html></html>' },
    ]));

    const installed = await installGuestFromPath(zipPath, persistPath);
    expect(installed.ok).toBe(true);
    if (!installed.ok) {
      throw new Error('expected zip install');
    }
    expect(installed.guest.id).toBe('zip-hello');
    expect(installed.guest.source).toBe('zip');
    const copy = path.join(guestCopiesDir(persistPath), 'zip-hello');
    expect(await fs.stat(copy).then((stat) => stat.isDirectory())).toBe(true);
    const getKept = () => runGuestStorage(persistPath, 'zip-hello', { op: 'get', key: 'kept' }, async () => {});
    await runGuestStorage(persistPath, 'zip-hello', { op: 'set', key: 'kept', value: 1 }, async () => {});

    const replaced = await installGuestFromPath(zipPath, persistPath, { replace: true });
    expect(replaced).toMatchObject({ ok: true, replaced: true });
    expect(await getKept()).toMatchObject({ found: true, value: 1 });

    const removed = await uninstallGuest('zip-hello', persistPath);
    expect(removed).toEqual({ ok: true });
    expect(await fs.stat(copy).then(() => true).catch(() => false)).toBe(false);
    expect(await fs.stat(zipPath).then((stat) => stat.isFile())).toBe(true);
    expect(await getKept()).toMatchObject({ found: false });

    await fs.rm(dir, { recursive: true, force: true });
  });
});

describe('installGuestFromUrl', () => {
  test('refuses non-https, embedded credentials, and link-local/unspecified urls', async () => {
    const dir = await fs.mkdtemp(path.join(os.tmpdir(), 'oc-ext-'));
    const persistPath = path.join(dir, 'extensions.json');
    expect(await installGuestFromUrl('http://example.com/panel.git', persistPath)).toEqual({
      ok: false,
      code: 'invalid-url',
    });
    for (const badUrl of [
      'https://169.254.169.254/latest/meta-data.git',
      'https://0.0.0.0/panel.git',
      'https://[fe80::1]/panel.zip',
      'https://[::]/panel.git',
      'https://[::ffff:169.254.169.254]/panel.zip',
      'https://user:pass@example.com/panel.git',
    ]) {
      expect(await installGuestFromUrl(badUrl, persistPath)).toEqual({ ok: false, code: 'invalid-url' });
    }
    expect(await installGuestFromUrl('ftp://example.com/panel.git', persistPath)).toEqual({
      ok: false,
      code: 'invalid-url',
    });
    await fs.rm(dir, { recursive: true, force: true });
  });
});

describe('installGuestFromGitSource', () => {
  test('clones a local repo and deletes the copy on uninstall', async () => {
    const dir = await fs.mkdtemp(path.join(os.tmpdir(), 'oc-ext-'));
    const persistPath = path.join(dir, 'extensions.json');
    const repo = path.join(dir, 'repo');
    await writeGuest(repo, 'git-hello');
    const git = (args) => {
      const result = spawnSync('git', args, {
        cwd: repo,
        encoding: 'utf8',
        env: { ...process.env, GIT_TERMINAL_PROMPT: '0' },
      });
      if (result.status !== 0) {
        throw new Error(result.stderr || 'git failed');
      }
    };
    git(['init', '--template=']);
    git(['add', '.']);
    git(['-c', 'user.name=test', '-c', 'user.email=test@example.com', 'commit', '-m', 'init']);

    const installed = await installGuestFromGitSource(repo, persistPath);
    expect(installed.ok).toBe(true);
    if (!installed.ok) {
      throw new Error('expected git install');
    }
    expect(installed.guest.id).toBe('git-hello');
    expect(installed.guest.source).toBe('git');
    const copy = path.join(guestCopiesDir(persistPath), 'git-hello');
    expect(await fs.stat(copy).then((stat) => stat.isDirectory())).toBe(true);
    expect(await fs.stat(path.join(repo, 'package.json')).then((stat) => stat.isFile())).toBe(true);

    const removed = await uninstallGuest('git-hello', persistPath);
    expect(removed).toEqual({ ok: true });
    expect(await fs.stat(copy).then(() => true).catch(() => false)).toBe(false);
    expect(await fs.stat(path.join(repo, 'package.json')).then((stat) => stat.isFile())).toBe(true);

    await fs.rm(dir, { recursive: true, force: true });
  });
});

describe('downloadZip', () => {
  const publicLookup = async () => [{ address: '93.184.216.34' }];

  test('follows a public redirect by hand, pinned to the checked address, and returns the bytes', async () => {
    const seen = [];
    const request = async (url, target) => {
      seen.push({ url, address: target.address });
      if (url === 'https://example.com/panel.zip') {
        return { status: 302, location: 'https://cdn.example.com/signed/abc', body: null };
      }
      return { status: 200, location: null, body: Buffer.from([1, 2, 3]) };
    };
    const bytes = await downloadZip('https://example.com/panel.zip', { request, lookup: publicLookup });
    expect(bytes && [...bytes]).toEqual([1, 2, 3]);
    expect(seen).toEqual([
      { url: 'https://example.com/panel.zip', address: '93.184.216.34' },
      { url: 'https://cdn.example.com/signed/abc', address: '93.184.216.34' },
    ]);
  });

  test('allows private-network and loopback https zips and falls back across validated addresses', async () => {
    const seen = [];
    const request = async (url, target) => {
      seen.push({ url, address: target.address });
      if (target.address === '::1') {
        throw Object.assign(new Error('connect ECONNREFUSED ::1'), { code: 'ECONNREFUSED' });
      }
      return { status: 200, location: null, body: Buffer.from([4, 5, 6]) };
    };
    const bytes = await downloadZip('https://localhost:8443/panel.zip', {
      request,
      lookup: async () => [{ address: '::1', family: 6 }, { address: '127.0.0.1', family: 4 }],
    });
    expect(bytes && [...bytes]).toEqual([4, 5, 6]);
    expect(seen).toEqual([
      { url: 'https://localhost:8443/panel.zip', address: '::1' },
      { url: 'https://localhost:8443/panel.zip', address: '127.0.0.1' },
    ]);
  });

  test('refuses a redirect to a link-local, unspecified, or non-https address before requesting it', async () => {
    for (const location of ['http://127.0.0.1:8080/panel.zip', 'https://169.254.169.254/panel.zip', 'https://[fe80::1]/x.zip', 'https://0.0.0.0/x.zip', 'http://example.com/panel.zip']) {
      const requested = [];
      const request = async (url) => {
        requested.push(url);
        return { status: 302, location, body: null };
      };
      expect(await downloadZip('https://example.com/panel.zip', { request, lookup: publicLookup })).toBeNull();
      expect(requested).toEqual(['https://example.com/panel.zip']);
    }
  });

  test('refuses a name that resolves to a link-local metadata address', async () => {
    let requested = 0;
    const request = async () => {
      requested += 1;
      return { status: 200, location: null, body: Buffer.from([1]) };
    };
    const lookup = async () => [{ address: '93.184.216.34' }, { address: '169.254.169.254' }];
    expect(await downloadZip('https://example.com/panel.zip', { request, lookup })).toBeNull();
    expect(requested).toBe(0);
  });

  test('gives up after too many redirects', async () => {
    let hops = 0;
    const request = async (url) => {
      hops += 1;
      return { status: 302, location: `${url}0`, body: null };
    };
    expect(await downloadZip('https://example.com/panel.zip', { request, lookup: publicLookup })).toBeNull();
    expect(hops).toBeLessThanOrEqual(6);
  });
});

describe('isAllowedInstallHost / resolveInstallAddresses', () => {
  test('allows private networks and loopback while blocking link-local and unspecified addresses', async () => {
    for (const allowed of ['github.com', 'gitlab.internal', 'git.local', 'localhost', 'work-gitlab', '127.0.0.1', '10.0.0.5', '172.16.0.10', '192.168.1.2', '100.64.0.5', '::1', 'fd00::1']) {
      expect(isAllowedInstallHost(allowed)).toBe(true);
    }
    for (const blocked of ['', '169.254.169.254', '0.0.0.0', 'fe80::1', '::', '::ffff:169.254.169.254', '::ffff:a9fe:a9fe', '::ffff:0:1']) {
      expect(isAllowedInstallHost(blocked)).toBe(false);
    }
    expect(await resolveInstallAddresses('gitlab.internal', async () => [{ address: '10.0.0.5' }])).toEqual([
      { address: '10.0.0.5', family: 4 },
    ]);
    expect(await resolveInstallAddresses('metadata.test', async () => [{ address: '169.254.169.254' }])).toBeNull();
    expect((await prepareGuestGitNetwork('https://gitlab.internal/org/panel.git'))?.args).toEqual([
      '-c', 'http.followRedirects=false',
    ]);
    expect((await prepareGuestGitNetwork('/tmp/local/repo'))?.args).toEqual([]);
  });
});
