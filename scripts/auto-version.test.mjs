import { afterEach, expect, test } from 'bun:test';
import { execFileSync } from 'node:child_process';
import fs from 'node:fs/promises';
import os from 'node:os';
import path from 'node:path';
import { nextVersion, readCoreVersion, RELEASE_PACKAGE_FILES } from './auto-version.mjs';

const roots = [];
afterEach(async () => {
  await Promise.all(roots.splice(0).map((root) => fs.rm(root, { recursive: true, force: true })));
});

/**
 * A checkout carrying the given version in every release manifest. The app's
 * manifest holds the version the next one is derived from. The root manifest
 * declares the workspaces, so bun writes a lockfile for it.
 */
const checkoutWith = async (version) => {
  const root = await fs.realpath(await fs.mkdtemp(path.join(os.tmpdir(), 'oc-auto-version-')));
  roots.push(root);
  await fs.mkdir(path.join(root, 'scripts', 'lib'), { recursive: true });
  await fs.copyFile(new URL('./auto-version.mjs', import.meta.url), path.join(root, 'scripts/auto-version.mjs'));
  await fs.copyFile(
    new URL('./lib/bun-executable.mjs', import.meta.url),
    path.join(root, 'scripts/lib/bun-executable.mjs'),
  );
  for (const file of RELEASE_PACKAGE_FILES) {
    const directory = path.dirname(file);
    await fs.mkdir(path.join(root, directory), { recursive: true });
    const name = file === 'package.json' ? 'release-fixture' : `@openchamber/${path.basename(directory)}`;
    const manifest = { name, version };
    if (file === 'package.json') {
      manifest.private = true;
      manifest.workspaces = ['packages/*'];
    }
    await fs.writeFile(path.join(root, file), `${JSON.stringify(manifest, null, 2)}\n`);
  }
  return root;
};

test('the next version raises the patch of the version the app carries', () => {
  expect(nextVersion('1.1.0')).toBe('1.1.1');
  expect(nextVersion('2.8.1')).toBe('2.8.2');
  expect(nextVersion('10.0.9')).toBe('10.0.10');
});

test('the next version reads a pre-release as the release it heads towards', () => {
  expect(nextVersion('1.2.0-beta.1')).toBe('1.2.1');
  expect(readCoreVersion('v1.2.0')).toEqual({ major: 1, minor: 2, patch: 0 });
});

test('a version that cannot be read yields no version rather than a guess', () => {
  expect(nextVersion('unknown')).toBeNull();
  expect(nextVersion('')).toBeNull();
  expect(nextVersion(undefined)).toBeNull();
});

test('the app version decides the next one, not the highest manifest', async () => {
  // A fork that moved some manifests and not others: the app's own line
  // decides, so an untouched manifest cannot jump the app ahead of it.
  const root = await checkoutWith('1.1.0');
  await fs.writeFile(
    path.join(root, 'packages/sdk/package.json'),
    `${JSON.stringify({ name: 'sdk', version: '2.8.1' }, null, 2)}\n`,
  );
  const next = execFileSync(process.execPath, ['scripts/auto-version.mjs'], { cwd: root, encoding: 'utf8' });
  expect(next.trim()).toBe('1.1.1');
});

test('a write moves every release manifest and the lockfile to the new version', async () => {
  const root = await checkoutWith('1.1.0');
  const bun = process.execPath;
  execFileSync(bun, ['install', '--ignore-scripts'], { cwd: root, encoding: 'utf8', stdio: 'pipe' });
  execFileSync(bun, ['run', 'scripts/auto-version.mjs', '--write'], { cwd: root, encoding: 'utf8', stdio: 'pipe' });
  for (const file of RELEASE_PACKAGE_FILES) {
    const manifest = JSON.parse(await fs.readFile(path.join(root, file), 'utf8'));
    expect(manifest.version).toBe('1.1.1');
  }
  // The lockfile carries the new version, so a packed workspace dependency
  // publishes the version the manifests name.
  const lock = await fs.readFile(path.join(root, 'bun.lock'), 'utf8');
  expect(lock).toContain('"version": "1.1.1"');
}, 30_000);
