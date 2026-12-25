import fs from 'node:fs/promises';
import os from 'node:os';
import path from 'node:path';
import { existsSync } from 'node:fs';
import { execFileSync, spawnSync } from 'node:child_process';
import { fileURLToPath, pathToFileURL } from 'node:url';
import { afterAll, beforeAll, test, expect } from 'vitest';
import { DEFAULT_INPUT_HISTORY_LIMIT } from '../server/lib/settings/input-history-scope.js';

const webRoot = fileURLToPath(new URL('../', import.meta.url));
let packed;
let packedPackage;

// Packing compiles the server first, so every check here reads the one tarball.
beforeAll(async () => {
  packed = await fs.mkdtemp(path.join(os.tmpdir(), 'oc-packed-web-'));
  execFileSync('npm', ['pack', '--silent', '--pack-destination', packed], { cwd: webRoot, stdio: 'pipe' });
  const tarball = (await fs.readdir(packed)).find((entry) => entry.endsWith('.tgz'));
  const extracted = path.join(packed, 'extract');
  await fs.mkdir(extracted);
  execFileSync('tar', ['-xzf', path.join(packed, tarball), '-C', extracted], { stdio: 'pipe' });
  packedPackage = path.join(extracted, 'package');
}, 180_000);

afterAll(() => fs.rm(packed, { recursive: true, force: true }));

test('emits server and CLI with declarations, inline source maps and runtime siblings only', async () => {
  const directory = await fs.mkdtemp(path.join(os.tmpdir(), 'oc-server-build-'));
  const packageRoot = path.join(directory, 'node_modules', '@openchamber', 'web');
  const output = path.join(packageRoot, 'build');
  try {
    await fs.cp(path.join(packedPackage, 'build'), output, { recursive: true });
    for (const file of [
      'server/index.js', 'server/index.d.ts', 'server/index.js.map', 'bin/cli.js',
      'server/lib/settings/settings-registry.json',
      'server/lib/spaces/gatekeeper-program.cjs',
      'server/lib/guests/authoring/skill.txt',
      'server/lib/appearance/authoring/theme-skill.txt',
      'server/lib/gitea/fixtures/api.json',
      'server/lib/gerrit/fixtures/api.json',
      'server/built-in-extensions/registry.json',
      'server/lib/trackers/tracker-contract.d.ts',
      'server/lib/source-control/provider-contract.d.ts',
    ]) {
      expect((await fs.stat(path.join(output, file))).isFile(), file).toBe(true);
    }
    const files = await fs.readdir(output, { recursive: true });
    if (process.platform !== 'win32') {
      expect((await fs.stat(path.join(output, 'bin/cli.js'))).mode & 0o111).not.toBe(0);
    }
    expect(files.filter((file) => /\.(?:test|spec|test-support|fixture)\./.test(file))).toEqual([]);
    expect(files.some((file) => file.includes('test-support'))).toBe(false);
    expect((await fs.stat(path.join(output, 'server/vendor/account-core/index.js'))).isFile()).toBe(true);
    const bareAccountCore = [];
    for (const file of files.filter((name) => name.endsWith('.js') || name.endsWith('.d.ts'))) {
      if ((await fs.readFile(path.join(output, file), 'utf8')).includes("'@openchamber/account-core'")) bareAccountCore.push(file);
    }
    expect(bareAccountCore).toEqual([]);
    const map = JSON.parse(await fs.readFile(path.join(output, 'server/index.js.map'), 'utf8'));
    expect(map.sourcesContent).toHaveLength(map.sources.length);
    expect(map.sourcesContent[0].length).toBeGreaterThan(0);
    expect(map.sources[0]).toMatch(/server\/index.js$/);
    await fs.copyFile(path.join(packedPackage, 'package.json'), path.join(packageRoot, 'package.json'));
    await fs.mkdir(path.join(packageRoot, 'bin'));
    await fs.copyFile(path.join(packedPackage, 'bin/cli.js'), path.join(packageRoot, 'bin/cli.js'));
    await fs.symlink(
      fileURLToPath(new URL('../node_modules', import.meta.url)),
      path.join(packageRoot, 'node_modules'),
      process.platform === 'win32' ? 'junction' : 'dir',
    );
    const legacy = spawnSync(process.execPath, [path.join(packageRoot, 'bin/cli.js'), '--version'], {
      encoding: 'utf8', env: process.env,
    });
    expect(legacy.status, legacy.stderr).toBe(0);
    expect(legacy.stdout).toContain(JSON.parse(await fs.readFile(path.join(packageRoot, 'package.json'), 'utf8')).version);
    if (process.platform === 'linux') {
      const globalDir = path.join(directory, 'pnpm', 'global', 'v11');
      const stableLink = path.join(globalDir, 'installation');
      const home = path.join(directory, 'home');
      const fakeBin = path.join(directory, 'fake-bin');
      await fs.mkdir(globalDir, { recursive: true });
      await fs.mkdir(home);
      await fs.mkdir(fakeBin);
      await fs.symlink(directory, stableLink, 'dir');
      await fs.writeFile(path.join(fakeBin, 'systemctl'), '#!/bin/sh\nexit 0\n', { mode: 0o755 });
      await fs.writeFile(path.join(fakeBin, 'loginctl'), '#!/bin/sh\necho Linger=yes\n', { mode: 0o755 });
      const stableEntry = path.join(stableLink, 'node_modules', '@openchamber', 'web', 'bin', 'cli.js');
      const startup = spawnSync(process.execPath, [stableEntry, 'startup', 'enable', '--api-only', '--json'], {
        encoding: 'utf8',
        env: { HOME: home, PATH: `${fakeBin}:${process.env.PATH}`, USER: 'test' },
      });
      expect(startup.status, startup.stderr).toBe(0);
      const unit = await fs.readFile(path.join(home, '.config', 'systemd', 'user', 'openchamber.service'), 'utf8');
      expect(unit).toContain(`"${stableEntry}"`);
    }
    const result = spawnSync(process.execPath, ['--input-type=module', '-e', `
      await import(${JSON.stringify(pathToFileURL(path.join(output, 'server/index.js')).href)});
      const {getWebPackagePaths} = await import(${JSON.stringify(pathToFileURL(path.join(output, 'server/lib/web-package-paths.js')).href)});
      try { getWebPackagePaths(new URL(${JSON.stringify(pathToFileURL(path.join(directory, 'missing', 'file.js')).href)})); }
      catch (error) { console.log(error.stack); process.exit(0); }
      process.exit(1);
    `], { encoding: 'utf8', env: process.env });
    expect(result.status, result.stderr).toBe(0);
    const trace = result.stdout.replaceAll('\\', '/');
    expect(trace).toMatch(/server\/lib\/web-package-paths\.ts:\d+:/);
    expect(trace).not.toContain('build/server/lib/web-package-paths.js:');
  } finally {
    await fs.rm(directory, { recursive: true, force: true });
  }
}, 60_000);

test('settings helpers imports from the packed @openchamber/web tarball without escaping the published package', async () => {
  // An install resolves the package's declared dependencies from
  // node_modules; only relative imports must stay inside it. Resolution
  // goes through the tarball's bundled copies in package/node_modules, then
  // the workspace's own modules, then the hoisted root ones.
  const linkModules = async (from, to) => {
    if (existsSync(from)) await fs.symlink(from, to, 'dir');
  };
  await linkModules(path.join(webRoot, 'node_modules'), path.join(packed, 'extract', 'node_modules'));
  await linkModules(path.join(webRoot, '..', '..', 'node_modules'), path.join(packed, 'node_modules'));

  const extractedModule = await import(
    pathToFileURL(path.join(packedPackage, 'build', 'server', 'lib', 'settings', 'settings-helpers.js')).href
  );

  const helpers = extractedModule.createSettingsHelpers({
    normalizePathForPersistence: (value) => value,
    normalizeDirectoryPath: (value) => value,
    normalizeTunnelBootstrapTtlMs: (value) => value,
    normalizeTunnelSessionTtlMs: (value) => value,
    normalizeTunnelProvider: (value) => value,
    normalizeTunnelMode: (value) => value,
    normalizeOptionalPath: (value) => value,
    normalizeManagedRemoteTunnelHostname: (value) => value,
    normalizeManagedRemoteTunnelPresets: () => undefined,
    normalizeManagedRemoteTunnelPresetTokens: () => undefined,
    sanitizeTypographySizesPartial: () => undefined,
    normalizeStringArray: (input) => input,
    sanitizeModelRefs: () => undefined,
    sanitizeSkillCatalogs: () => undefined,
    sanitizeProjects: () => undefined,
  });

  expect(helpers.sanitizeSettingsUpdate({ inputHistoryScope: 'global' })).toEqual({
    inputHistoryScope: 'global',
  });
  expect(helpers.sanitizeSettingsUpdate({ inputHistoryScope: 'session' })).toEqual({
    inputHistoryScope: 'session',
  });
  expect(helpers.sanitizeSettingsUpdate({ inputHistoryLimit: 40 })).toEqual({
    inputHistoryLimit: 40,
  });
  expect(helpers.formatSettingsResponse({})).toMatchObject({
    inputHistoryScope: 'session',
    inputHistoryLimit: DEFAULT_INPUT_HISTORY_LIMIT,
  });
}, 60_000);
