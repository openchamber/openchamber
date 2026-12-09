import fs from 'node:fs/promises';
import path from 'node:path';
import { spawnSync } from 'node:child_process';
import { fileURLToPath } from 'node:url';
import { isMaduoduoBuildProfileId } from '../maduoduo-build-profile.mjs';

import { compactWebServer } from './compact-web-server.mjs';

const __filename = fileURLToPath(import.meta.url);
const __dirname = path.dirname(__filename);

const repoRoot = path.resolve(__dirname, '..', '..', '..');
const webDir = path.join(repoRoot, 'packages', 'web');
const sdkDir = path.join(repoRoot, 'packages', 'sdk');
const maduoduoDir = path.join(repoRoot, 'packages', 'maduoduo');
const electronDir = path.join(repoRoot, 'packages', 'electron');

const resourcesDir = path.join(electronDir, 'resources');
const resourcesWebDistDir = path.join(resourcesDir, 'web-dist');
const webDistDir = path.join(webDir, 'dist');
const profilePath = process.env.MADUODUO_BUILD_CONFIG
  ? path.resolve(repoRoot, process.env.MADUODUO_BUILD_CONFIG)
  : path.join(electronDir, 'build-profiles', 'internal.json');

const buildProfile = JSON.parse(await fs.readFile(profilePath, 'utf8'));
if (!isMaduoduoBuildProfileId(buildProfile?.id)) {
  throw new Error(`[electron] Invalid build profile: ${profilePath}`);
}
process.env.VITE_MADUODUO_BUILD_PROFILE = buildProfile.id;

const licensorClientDir = process.env.MADUODUO_LICENSOR_CLIENT_DIR
  || path.resolve(repoRoot, '..', 'licensor-client');
const runtimeResourceDir = path.join(resourcesDir, 'maduoduo-runtime');
await fs.rm(runtimeResourceDir, { recursive: true, force: true });
await fs.mkdir(runtimeResourceDir, { recursive: true });
if (buildProfile.id === 'customer' || buildProfile.id === 'channel') {
  const binary = process.platform === 'win32' ? 'licensor-client.exe' : 'licensor-client';
  const source = path.join(licensorClientDir, binary);
  const stat = await fs.stat(source).catch(() => null);
  if (!stat?.isFile()) {
    throw new Error(`[electron] Missing ${binary} for customer build: ${source}. Set MADUODUO_LICENSOR_CLIENT_DIR to the compatible native client directory.`);
  }
  const target = path.join(runtimeResourceDir, binary);
  await fs.copyFile(source, target);
  if (process.platform !== 'win32') {
    await fs.chmod(target, 0o755);
  }
  console.log(`[electron] staged licensor-client: ${target}`);
}

const quoteWindowsCommandArg = (value) => `"${String(value).replace(/"/g, '""')}"`;

const run = (cmd, args, cwd) => {
  const isWindowsCommandScript = process.platform === 'win32' && /\.(cmd|bat)$/i.test(cmd);
  const result = isWindowsCommandScript
    ? spawnSync(
        process.env.ComSpec || 'cmd.exe',
        ['/d', '/s', '/c', ['call', quoteWindowsCommandArg(cmd), ...args.map(quoteWindowsCommandArg)].join(' ')],
        { cwd, stdio: 'inherit', windowsVerbatimArguments: true },
      )
    : spawnSync(cmd, args, { cwd, stdio: 'inherit' });
  if (result.error) throw result.error;
  if (result.status !== 0) {
    throw new Error(`Command failed: ${cmd} ${args.join(' ')}`);
  }
};

const resolveBun = () => {
  if (typeof process.env.BUN === 'string' && process.env.BUN.trim()) {
    return process.env.BUN.trim();
  }
  if (process.platform === 'win32') {
    const result = spawnSync('where.exe', ['bun'], { encoding: 'utf8' });
    const candidates = String(result.stdout || '').split(/\r?\n/).map((line) => line.trim()).filter(Boolean);
    const resolved = candidates.find((entry) => /\.(exe|cmd|bat)$/i.test(entry)) || candidates[0];
    return resolved || 'bun';
  }
  const result = spawnSync('/bin/bash', ['-lc', 'command -v bun'], { encoding: 'utf8' });
  const resolved = (result.stdout || '').trim();
  return resolved || 'bun';
};

const sleep = (ms) => new Promise((resolve) => setTimeout(resolve, ms));

const removeDir = async (target) => {
  for (let attempt = 0; attempt < 5; attempt += 1) {
    try {
      await fs.rm(target, { recursive: true, force: true });
      return;
    } catch (error) {
      if (attempt === 4) throw error;
      if (!['ENOTEMPTY', 'EBUSY', 'EPERM'].includes(error?.code)) throw error;
      await sleep(100 * (attempt + 1));
    }
  }
};

const copyDir = async (src, dst) => {
  await fs.mkdir(dst, { recursive: true });
  const entries = await fs.readdir(src, { withFileTypes: true });
  for (const entry of entries) {
    const from = path.join(src, entry.name);
    const to = path.join(dst, entry.name);
    if (entry.isDirectory()) {
      await copyDir(from, to);
    } else {
      await fs.copyFile(from, to);
    }
  }
};

const bunExe = resolveBun();

console.log('[electron] building @openchamber/sdk dist...');
run(bunExe, ['run', 'build'], sdkDir);

console.log('[electron] building @maduoduo/chamber server dist...');
run(bunExe, ['run', 'build'], maduoduoDir);

console.log('[electron] building web UI dist...');
run(bunExe, ['run', 'build'], webDir);

console.log('[electron] compacting emitted web server source...');
await compactWebServer(path.join(webDir, 'build', 'server'));

console.log('[electron] staging packaged resources...');
await fs.mkdir(resourcesDir, { recursive: true });
const stagedWebDistDir = await fs.mkdtemp(path.join(resourcesDir, 'web-dist-staging-'));
try {
  await copyDir(webDistDir, stagedWebDistDir);
  await removeDir(resourcesWebDistDir);
  await fs.rename(stagedWebDistDir, resourcesWebDistDir);
} catch (error) {
  await removeDir(stagedWebDistDir);
  throw error;
}

await fs.writeFile(
  path.join(resourcesWebDistDir, 'build-profile.json'),
  `${JSON.stringify(buildProfile, null, 2)}\n`,
  'utf8',
);

console.log(`[electron] web assets ready: ${resourcesWebDistDir} (profile: ${buildProfile.id})`);
