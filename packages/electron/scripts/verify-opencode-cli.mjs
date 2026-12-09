import { spawnSync } from 'node:child_process';
import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { readPinnedOpenCodeServerVersion } from './opencode-server-staging.mjs';
import { resolveTargetArchitecture } from './target-architecture.mjs';

const __dirname = path.dirname(fileURLToPath(import.meta.url));
const electronRoot = path.resolve(__dirname, '..');

const findPackagedClis = () => {
  const distDir = path.join(electronRoot, 'dist');
  if (!fs.existsSync(distDir)) return [];
  const found = [];
  const visit = (dir) => {
    for (const entry of fs.readdirSync(dir, { withFileTypes: true })) {
      if (!entry.isDirectory()) continue;
      const fullPath = path.join(dir, entry.name);
      if (entry.name === 'opencode-cli' && fs.existsSync(path.join(fullPath, 'manifest.json'))) found.push(fullPath);
      else visit(fullPath);
    }
  };
  visit(distDir);
  return found;
};

const readReportedVersion = (binaryPath) => {
  const result = spawnSync(binaryPath, ['--version'], {
    encoding: 'utf8',
    stdio: ['ignore', 'pipe', 'pipe'],
    timeout: 60_000,
    windowsHide: true,
  });
  if (result.status !== 0) {
    throw new Error(`Failed to run ${binaryPath} --version (${result.error?.message ?? `exit ${result.status ?? result.signal}`})\n${result.stderr ?? ''}`);
  }
  const output = `${result.stdout || ''}\n${result.stderr || ''}`;
  const match = output.match(/(\d+\.\d+\.\d+)/);
  return match ? `${match[1]}` : null;
};

const verifyCliDir = (dir, { version, platform, arch }) => {
  const manifestPath = path.join(dir, 'manifest.json');
  if (!fs.existsSync(manifestPath)) throw new Error(`OpenCode CLI manifest not found: ${manifestPath}`);
  const manifest = JSON.parse(fs.readFileSync(manifestPath, 'utf8'));
  if (manifest.version !== version) throw new Error(`OpenCode CLI version mismatch: expected ${version}, got ${manifest.version}`);
  if (manifest.platform !== platform || manifest.arch !== arch) {
    throw new Error(`OpenCode CLI was staged for ${manifest.platform}-${manifest.arch}, expected ${platform}-${arch}`);
  }

  const binaryName = manifest.binary || (platform === 'win32' ? 'opencode.exe' : 'opencode');
  const binaryPath = path.join(dir, binaryName);
  const stat = fs.statSync(binaryPath, { throwIfNoEntry: false });
  if (!stat?.isFile()) throw new Error(`OpenCode CLI binary not found: ${binaryPath}`);
  if (platform !== 'win32' && (stat.mode & 0o111) === 0) throw new Error(`OpenCode CLI is not executable: ${binaryPath}`);

  const reported = readReportedVersion(binaryPath);
  if (reported !== version) throw new Error(`OpenCode CLI reports ${reported || '(nothing)'}, expected ${version}`);
  return binaryPath;
};

const main = () => {
  const mode = process.argv[2];
  if (mode !== '--staged' && mode !== '--packaged') {
    console.error('Usage: node scripts/verify-opencode-cli.mjs --staged|--packaged');
    process.exit(2);
  }

  const expected = {
    version: readPinnedOpenCodeServerVersion(),
    platform: process.platform,
    arch: resolveTargetArchitecture().node,
  };
  const dirs = mode === '--staged' ? [path.join(electronRoot, 'resources', 'opencode-cli')] : findPackagedClis();
  if (dirs.length === 0) throw new Error('No packaged OpenCode CLI found under packages/electron/dist');
  for (const dir of dirs) {
    const binaryPath = verifyCliDir(dir, expected);
    console.log(`[electron] verified bundled OpenCode CLI ${expected.version} for ${expected.platform}-${expected.arch}: ${binaryPath}`);
  }
};

try {
  main();
} catch (error) {
  console.error(error instanceof Error ? error.message : error);
  process.exit(1);
}
