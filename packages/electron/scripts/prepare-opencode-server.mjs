// external: https://github.com/anomalyco/opencode/blob/v2.3.2/packages/cli/vite.node.config.ts
import { spawnSync } from 'node:child_process';
import { createHash } from 'node:crypto';
import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath, pathToFileURL } from 'node:url';
import {
  bundleOpenCodeServer,
  copy,
  fetchPackage,
  packageDir,
  readManifest,
} from './bundle-opencode-server.mjs';
import { bundledOpenCodeSourceFingerprint } from '../../../scripts/lib/bundled-opencode-server.mjs';
import { resolveTargetArchitecture } from './target-architecture.mjs';
import { buildMacOSProcessProbe } from './opencode-server-staging.mjs';

const __dirname = path.dirname(fileURLToPath(import.meta.url));
const electronRoot = path.resolve(__dirname, '..');

const optionalVersion = (parentDir, name) => {
  const version = readManifest(parentDir).optionalDependencies?.[name];
  if (!version) throw new Error(`${readManifest(parentDir).name} has no optional dependency ${name}`);
  return version;
};

// external: https://github.com/anomalyco/opencode/blob/v2.3.2/packages/cli/src/node/target.ts
export const nativeTargets = (coreDir, platform, arch) => {
  const linux = platform === 'linux';
  const win = platform === 'win32';
  const nodePtyDir = packageDir('@lydell/node-pty', coreDir);
  const watcherDir = packageDir('@parcel/watcher', coreDir);
  const fffNodeDir = packageDir('@ff-labs/fff-node', coreDir);
  const ffiDir = packageDir('ffi-rs', fffNodeDir);
  const ptyDir = packageDir('@opencode/pty', coreDir);
  const pick = (parentDir, name) => ({ name, version: optionalVersion(parentDir, name) });
  return {
    nodePty: { ...pick(nodePtyDir, `@lydell/node-pty-${platform}-${arch}`), whole: true, entry: 'lib/index.js' },
    parcelWatcher: { ...pick(watcherDir, `@parcel/watcher-${platform}-${arch}${linux ? '-glibc' : ''}`), files: ['watcher.node'] },
    fff: {
      ...pick(fffNodeDir, `@ff-labs/fff-bin-${platform}-${arch}${linux ? '-gnu' : ''}`),
      files: [platform === 'darwin' ? 'libfff_c.dylib' : win ? 'fff_c.dll' : 'libfff_c.so'],
    },
    fffFfi: {
      ...pick(ffiDir, `@yuuang/ffi-rs-${platform}-${arch}${linux ? '-gnu' : win ? '-msvc' : ''}`),
      files: [`ffi-rs.${platform}-${arch}${linux ? '-gnu' : win ? '-msvc' : ''}.node`],
    },
    persistentPty: {
      ...pick(ptyDir, `@opencode/pty-${platform}-${arch}${linux ? '-gnu' : ''}`),
      files: [win ? 'bin/opencode-pty.exe' : 'bin/opencode-pty'],
      executable: true,
    },
  };
};

// external: https://github.com/anomalyco/opencode/blob/v2.4.5/packages/cli/script/ripgrep.ts
// OpenCode's release builds embed rg and put it on the agent shell's PATH; its npm packages ship none,
// so the bundle carries the same pinned release and points OPENCODE_RIPGREP_PATH at it.
const stageRipgrep = async (coreDir, platform, arch, assetsDir, cacheRoot) => {
  const { PLATFORM, VERSION, extraction } = await import(pathToFileURL(path.join(coreDir, 'dist', 'ripgrep', 'release.js')).href);
  const config = PLATFORM[`${arch}-${platform}`];
  if (!config) throw new Error(`OpenCode pins no ripgrep build for ${platform}-${arch}`);
  const executable = platform === 'win32' ? 'rg.exe' : 'rg';
  const dir = path.join(cacheRoot, `ripgrep@${VERSION}-${config.platform}`);
  const extracted = path.join(dir, `ripgrep-${VERSION}-${config.platform}`, executable);
  if (!fs.existsSync(extracted)) {
    if (process.env.OPENCHAMBER_OPENCODE_SERVER_OFFLINE === '1') throw new Error(`Missing cached ripgrep: ${extracted}`);
    const filename = `ripgrep-${VERSION}-${config.platform}.${config.extension}`;
    console.log(`[opencode-server] downloading ${filename}`);
    const response = await fetch(`https://github.com/BurntSushi/ripgrep/releases/download/${VERSION}/${filename}`);
    if (!response.ok) throw new Error(`Failed to download ${filename}: ${response.status} ${response.statusText}`);
    const bytes = Buffer.from(await response.arrayBuffer());
    if (createHash('sha256').update(bytes).digest('hex') !== config.sha256) throw new Error(`Checksum mismatch for ${filename}`);
    const partial = `${dir}.partial`;
    fs.rmSync(partial, { recursive: true, force: true });
    fs.mkdirSync(partial, { recursive: true });
    const archive = path.join(partial, filename);
    fs.writeFileSync(archive, bytes);
    const command = extraction(archive, partial, config.extension);
    const result = spawnSync(command.command, command.args, { cwd: partial, encoding: 'utf8', windowsHide: true });
    if (result.status !== 0) throw new Error(`Failed to extract ${filename}: ${result.stderr || result.error?.message}`);
    fs.rmSync(archive, { force: true });
    if (!fs.existsSync(path.join(partial, path.relative(dir, extracted)))) throw new Error(`${filename} did not contain ${executable}`);
    fs.rmSync(dir, { recursive: true, force: true });
    fs.renameSync(partial, dir);
  }
  copy(extracted, path.join(assetsDir, 'ripgrep', executable), true);
  return path.posix.join('ripgrep', executable);
};

export const prepareOpenCodeServer = async ({
  platform = process.env.OPENCHAMBER_OPENCODE_SERVER_PLATFORM || process.platform,
  arch = resolveTargetArchitecture().node,
  outputDir = path.join(electronRoot, 'resources', 'opencode-server'),
  cacheRoot = process.env.OPENCHAMBER_OPENCODE_SERVER_CACHE || path.join(electronRoot, '.cache', 'opencode-server'),
} = {}) => {
  if (!path.isAbsolute(cacheRoot)) throw new Error('Expected an absolute OpenCode server cache directory');
  const sourceFingerprint = bundledOpenCodeSourceFingerprint(path.resolve(electronRoot, '../..'));

  const { coreDir, serverVersion, assetsDir, photonWasm } = await bundleOpenCodeServer({
    packageRoot: electronRoot,
    outputDir,
    cacheRoot,
  });
  if (platform === 'darwin') buildMacOSProcessProbe(outputDir, arch);

  const manifest = { sourceFingerprint };
  for (const [key, target] of Object.entries(nativeTargets(coreDir, platform, arch))) {
    const source = await fetchPackage(target, cacheRoot);
    const destination = path.join(assetsDir, ...target.name.split('/'));
    if (target.whole) {
      copy(source, destination);
      manifest[key] = path.posix.join(target.name, target.entry);
    } else {
      for (const file of target.files) copy(path.join(source, file), path.join(destination, file), target.executable);
      manifest[key] = path.posix.join(target.name, target.files[0]);
    }
  }
  manifest.ripgrep = await stageRipgrep(coreDir, platform, arch, assetsDir, cacheRoot);
  const spawnHelper = path.join(assetsDir, '@lydell', `node-pty-${platform}-${arch}`, 'prebuilds', `${platform}-${arch}`, 'spawn-helper');
  if (fs.existsSync(spawnHelper)) fs.chmodSync(spawnHelper, 0o755);

  manifest.photonWasm = photonWasm;
  fs.writeFileSync(path.join(assetsDir, 'manifest.json'), `${JSON.stringify({ version: serverVersion, platform, arch, ...manifest }, null, 2)}\n`);
  console.log(`[electron] prepared OpenCode server ${serverVersion} for ${platform}-${arch}: ${path.relative(electronRoot, outputDir)}`);
};

if (import.meta.main) prepareOpenCodeServer().catch((error) => {
  console.error(error instanceof Error ? error.message : error);
  process.exit(1);
});
