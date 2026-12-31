import assert from 'node:assert/strict';
import { execFileSync } from 'node:child_process';
import { createHash } from 'node:crypto';
import {
  copyFileSync, existsSync, lstatSync, mkdirSync, mkdtempSync, readdirSync, readFileSync,
  renameSync, rmSync, writeFileSync,
} from 'node:fs';
import { dirname, join, resolve } from 'node:path';
import { electronRoot, packageDir, readManifest, tarballUrl } from '../../../electron/scripts/bundle-opencode-server.mjs';
import { nativeTargets, prepareOpenCodeServer } from '../../../electron/scripts/prepare-opencode-server.mjs';
import { verifyOpenCodeServer } from '../../../electron/scripts/opencode-server-staging.mjs';
import { readPeArchitecture } from '../../../electron/scripts/windows-executable.mjs';

const [arch, destination, downloads] = process.argv.slice(2);
assert.ok(['x64', 'arm64'].includes(arch) && destination && process.argv.length <= 5,
  'bun core.mjs ARCH OUTPUT [DOWNLOAD-CACHE]');
const output = resolve(destination);
assert.ok(!existsSync(output), `Output exists: ${output}`);
const server = packageDir('@opencode/server', electronRoot);
const core = packageDir('@opencode/core', server);
const version = '2.7.0';
assert.equal(readManifest(core).version, version);
assert.equal(readManifest(server).version, version);
const lock = Bun.JSONC.parse(readFileSync(join(electronRoot, '../../bun.lock'), 'utf8')).packages;
const nodeHashes = {
  x64: '48d1892809ac34d21aed7b21b3fbf6d6a4273b34a6637215e02f2d8fcefcb38e',
  arm64: 'd195496fd982b3eb399836039a4e94a110c887aa500d33ac3e4c0a4f347de096',
};
const sha256 = file => createHash('sha256').update(readFileSync(file)).digest('hex');
mkdirSync(dirname(output), { recursive: true });
const tmp = mkdtempSync(join(dirname(output), '.core-'));
const cacheRoot = join(electronRoot, '.cache', `core-win32-${arch}`);
let claimed = false;
const outputDir = join(tmp, 'bundle');

function verified(url, integrity) {
  const sri = integrity.startsWith('sha512-');
  const expected = sri ? Buffer.from(integrity.slice(7), 'base64').toString('hex') : integrity;
  assert.equal(expected.length, sri ? 128 : 64);
  const file = join(downloads ? resolve(downloads) : tmp, expected);
  const cached = existsSync(file);
  const source = cached ? file : join(tmp, 'partial');
  if (!cached) {
    assert.notEqual(process.env.OPENCHAMBER_OPENCODE_SERVER_OFFLINE, '1', `Not cached: ${url}`);
    execFileSync('curl', ['-q', '-fsSL', '--proto', '=https', '--retry', '2', '--max-time', '180',
      '-H', 'Accept: application/octet-stream', '-o', source, url], { stdio: 'inherit' });
  }
  assert.equal(createHash(sri ? 'sha512' : 'sha256').update(readFileSync(source)).digest('hex'), expected, url);
  if (!cached) {
    mkdirSync(dirname(file), { recursive: true });
    copyFileSync(source, file);
  }
  return file;
}

function unpack({ name, version: release }, integrity) {
  const archive = verified(tarballUrl(name, release), integrity);
  const dir = join(cacheRoot, `${name.replace('/', '+')}@${release}`);
  mkdirSync(dir, { recursive: true });
  execFileSync('tar', ['-xzf', archive, '-C', dir, '--no-same-owner']);
  const manifest = readManifest(join(dir, 'package'));
  assert.equal(manifest.name, name);
  assert.equal(manifest.version, release);
}

try {
  mkdirSync(dirname(cacheRoot), { recursive: true });
  mkdirSync(cacheRoot, { mode: 0o700 });
  claimed = true;
  for (const target of Object.values(nativeTargets(core, 'win32', arch))) {
    const entry = lock[target.name];
    assert.equal(entry[0], `${target.name}@${target.version}`);
    unpack(target, entry.at(-1));
  }
  const name = '@anthropic-ai/claude-agent-sdk';
  assert.equal(readManifest(core).peerDependencies[name], '0.3.301');
  unpack({ name, version: '0.3.301' }, 'sha512-mAe4zIFRL9BejcFHQVc+D0gxrMR/7mDt5GgdekfWB2DNWZebHoeGhgP2R3rZ/BcEZnW10nSGV2IwWyywwZw83Q==');
  const { PLATFORM, VERSION } = await import(join(core, 'dist/ripgrep/release.js'));
  const rg = PLATFORM[`${arch}-win32`];
  assert.equal(VERSION, '16.0.0');
  const asset = arch === 'x64' ? 780739355 : 780740858;
  const zip = verified(`https://api.github.com/repos/BurntSushi/ripgrep/releases/assets/${asset}`, rg.sha256);
  execFileSync('unzip', ['-q', zip, '-d', join(cacheRoot, `ripgrep@${VERSION}-${rg.platform}`)]);
  const node = verified(`https://nodejs.org/dist/v24.24.0/win-${arch}/node.exe`, nodeHashes[arch]);

  process.env.OPENCHAMBER_OPENCODE_SERVER_OFFLINE = '1';
  await prepareOpenCodeServer({ platform: 'win32', arch, outputDir, cacheRoot });
  copyFileSync(node, join(outputDir, 'node.exe'));
  verifyOpenCodeServer(outputDir, { platform: 'win32', arch, version });
  const sums = [];
  for (const path of readdirSync(outputDir, { recursive: true }).sort()) {
    const file = join(outputDir, path);
    const stat = lstatSync(file);
    if (stat.isDirectory()) continue;
    assert.ok(stat.isFile(), path);
    if (/\.(exe|dll|node)$/i.test(path)) assert.equal(readPeArchitecture(file), arch, path);
    sums.push(`${sha256(file)}  ${path}\n`);
  }
  writeFileSync(join(outputDir, 'SHA256SUMS'), sums.join(''), { flag: 'wx' });
  renameSync(outputDir, output);
  console.log(`${sha256(join(output, 'SHA256SUMS'))}  ${output}/SHA256SUMS`);
} finally {
  if (claimed) rmSync(cacheRoot, { recursive: true, force: true });
  rmSync(tmp, { recursive: true, force: true });
}
