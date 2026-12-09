import { spawnSync } from 'node:child_process';
import fs from 'node:fs';
import { createRequire } from 'node:module';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { resolveTargetArchitecture } from './target-architecture.mjs';
import lockedArchive from './locked-npm-archive.cjs';

const { fetchLockedArchive, extractArchive } = lockedArchive;

const __dirname = path.dirname(fileURLToPath(import.meta.url));
const electronRoot = path.resolve(__dirname, '..');
const outputDir = path.join(electronRoot, 'resources', 'ripgrep');
const cacheRoot = path.join(electronRoot, '.cache', 'ripgrep');
const require = createRequire(import.meta.url);

const readPackagedVersion = () => {
  const webRequire = createRequire(require.resolve('@openchamber/web/package.json'));
  const entry = webRequire.resolve('@vscode/ripgrep');
  const manifest = JSON.parse(fs.readFileSync(path.join(path.dirname(entry), '..', 'package.json'), 'utf8'));
  return manifest.version;
};

const binaryName = process.platform === 'win32' ? 'rg.exe' : 'rg';

const readRipgrepVersion = (binaryPath) => {
  const result = spawnSync(binaryPath, ['--version'], {
    encoding: 'utf8',
    stdio: ['ignore', 'pipe', 'pipe'],
    timeout: 15000,
    windowsHide: true,
  });
  if (result.status !== 0) return null;
  return /^ripgrep\s+(\S+)/.exec(result.stdout.trim())?.[1] ?? null;
};

const main = async () => {
  const version = readPackagedVersion();
  const targetArchitecture = resolveTargetArchitecture();
  const packageName = `ripgrep-${process.platform}-${targetArchitecture.node}`;

  const cacheDir = path.join(cacheRoot, version, `${process.platform}-${targetArchitecture.node}`);
  const archivePath = path.join(cacheDir, `${packageName}-${version}.tgz`);
  const { cached } = await fetchLockedArchive({ name: `@vscode/${packageName}`, version, archivePath });
  console.log(`[electron] ${cached ? 'using cached' : 'downloaded'} ripgrep archive: @vscode/${packageName}@${version}`);

  const extractDir = path.join(cacheDir, 'extract');
  extractArchive(archivePath, extractDir);
  const extractedBinary = path.join(extractDir, 'package', 'bin', binaryName);
  if (!fs.existsSync(extractedBinary)) {
    throw new Error(`Archive ${archivePath} did not contain bin/${binaryName}`);
  }

  fs.mkdirSync(outputDir, { recursive: true });
  for (const entry of fs.readdirSync(outputDir)) {
    if (entry === '.gitkeep') continue;
    fs.rmSync(path.join(outputDir, entry), { recursive: true, force: true });
  }
  const outputBinary = path.join(outputDir, binaryName);
  fs.copyFileSync(extractedBinary, outputBinary);
  if (process.platform !== 'win32') {
    fs.chmodSync(outputBinary, 0o755);
  }

  if (process.platform === 'win32' && targetArchitecture.node !== process.arch) {
    console.log(`[electron] prepared ripgrep (@vscode/${packageName}@${version}, not run on this ${process.arch} host): ${outputBinary}`);
    return;
  }
  const ripgrepVersion = readRipgrepVersion(outputBinary);
  if (!ripgrepVersion) {
    throw new Error(`Prepared ripgrep does not run: ${outputBinary}`);
  }
  console.log(`[electron] prepared ripgrep ${ripgrepVersion} (@vscode/${packageName}@${version}): ${outputBinary}`);
};

main().catch((error) => {
  console.error(error instanceof Error ? error.message : error);
  process.exit(1);
});
