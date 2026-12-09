import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { fetchPackage } from '../../web/scripts/prepare-opencode-server.mjs';
import { readPinnedOpenCodeServerVersion } from './opencode-server-staging.mjs';
import { resolveTargetArchitecture } from './target-architecture.mjs';

const __dirname = path.dirname(fileURLToPath(import.meta.url));
const electronRoot = path.resolve(__dirname, '..');
const outputDir = path.join(electronRoot, 'resources', 'opencode-cli');
const cacheRoot = path.join(electronRoot, '.cache', 'opencode-cli');

const PLATFORM_PACKAGE_NAMES = {
  darwin: 'darwin',
  linux: 'linux',
  win32: 'windows',
};

const isLinuxMusl = () => {
  if (process.platform !== 'linux') return false;
  try {
    const report = process.report?.getReport?.();
    return !report?.header?.glibcVersionRuntime;
  } catch {
    return false;
  }
};

const cliPackageName = (platform, arch) => {
  const platformName = PLATFORM_PACKAGE_NAMES[platform];
  if (!platformName) throw new Error(`Unsupported OpenCode CLI platform: ${platform}`);
  const base = `@opencode/cli-${platformName}-${arch}`;
  return platform === 'linux' && isLinuxMusl() ? `${base}-musl` : base;
};

const main = async () => {
  const platform = process.env.OPENCHAMBER_OPENCODE_CLI_PLATFORM || process.platform;
  const arch = resolveTargetArchitecture().node;
  const version = readPinnedOpenCodeServerVersion();
  const name = cliPackageName(platform, arch);

  const packageRoot = await fetchPackage({ name, version }, cacheRoot);
  const manifest = JSON.parse(fs.readFileSync(path.join(packageRoot, 'package.json'), 'utf8'));
  if (manifest.version !== version) {
    throw new Error(`${name} is ${manifest.version}, expected ${version}`);
  }

  const binaryName = platform === 'win32' ? 'opencode.exe' : 'opencode';
  const source = path.join(packageRoot, 'bin', binaryName);
  const sourceStat = await fs.promises.stat(source).catch(() => null);
  if (!sourceStat?.isFile()) {
    throw new Error(`OpenCode CLI package ${name}@${version} has no ${binaryName}: ${source}`);
  }

  await fs.promises.rm(outputDir, { recursive: true, force: true });
  await fs.promises.mkdir(outputDir, { recursive: true });
  const target = path.join(outputDir, binaryName);
  await fs.promises.copyFile(source, target);
  if (platform !== 'win32') {
    await fs.promises.chmod(target, 0o755);
  }
  await fs.promises.writeFile(
    path.join(outputDir, 'manifest.json'),
    `${JSON.stringify({ name, version, platform, arch, binary: binaryName }, null, 2)}\n`,
    'utf8',
  );
  console.log(`[electron] prepared OpenCode CLI ${version} for ${platform}-${arch}: ${path.relative(electronRoot, outputDir)}`);
};

main().catch((error) => {
  console.error(error instanceof Error ? error.message : error);
  process.exit(1);
});
