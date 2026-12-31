#!/usr/bin/env node
import { match } from 'node:assert/strict';
import fs from 'fs';
import path from 'path';
import { fileURLToPath } from 'url';
import { execFileSync } from 'node:child_process';

const __dirname = path.dirname(fileURLToPath(import.meta.url));
const ROOT = path.resolve(__dirname, '..');
const versionPattern = /^\d+\.\d+\.\d+(-[\w.]+)?$/;

// Every package.json a release bumps. `oc-dev create-release` imports this so
// the commit it suggests stages exactly these files.
export const RELEASE_PACKAGE_FILES = [
  'package.json',
  'packages/ui/package.json',
  ...(fs.lstatSync(path.join(ROOT, 'packages/web'), { throwIfNoEntry: false }) ? ['packages/web/package.json'] : []),
  'packages/sdk/package.json',
  'packages/electron/package.json',
  'packages/vscode/package.json',
];

// Validate the full release set before changing the changelog or any manifest.
export function prepareVersionBump(newVersion) {
  if (!versionPattern.test(newVersion)) throw new Error(`Invalid release version: ${newVersion}`);
  return RELEASE_PACKAGE_FILES.map((pkgPath) => {
    const fullPath = path.join(ROOT, pkgPath);
    const original = fs.readFileSync(fullPath, 'utf8');
    const pkg = JSON.parse(original);
    match(pkg?.version, versionPattern, `Missing or invalid version in ${pkgPath}`);
    const updated = JSON.stringify({ ...pkg, version: newVersion }, null, 2) + '\n';
    return { pkgPath, fullPath, original, updated, oldVersion: pkg.version };
  });
}

const isDirectRun = process.argv[1] && path.resolve(process.argv[1]) === fileURLToPath(import.meta.url);
if (isDirectRun) {
  const newVersion = process.argv[2];
  if (!newVersion || !versionPattern.test(newVersion)) {
    console.error('Usage: node scripts/bump-version.mjs <version>');
    console.error('Example: node scripts/bump-version.mjs 0.2.0');
    console.error('Example: node scripts/bump-version.mjs 0.2.0-beta.1');
    process.exit(1);
  }

  const manifests = prepareVersionBump(newVersion);
  const lockPath = path.join(ROOT, 'bun.lock');
  const lock = fs.existsSync(lockPath) ? fs.readFileSync(lockPath) : null;
  const written = [];
  try {
    for (const manifest of manifests) {
      fs.writeFileSync(manifest.fullPath, manifest.updated);
      written.push(manifest);
    }
    // Bun packs workspace:* using the lockfile's version, even after a frozen install.
    execFileSync('bun', ['install', '--lockfile-only', '--ignore-scripts'], { cwd: ROOT, stdio: 'inherit' });
  } catch (error) {
    for (const { fullPath, original } of written) fs.writeFileSync(fullPath, original);
    if (written.length === manifests.length) {
      if (lock === null) fs.rmSync(lockPath, { force: true });
      else fs.writeFileSync(lockPath, lock);
    }
    throw error;
  }

  console.log(`Bumping version to ${newVersion}\n`);
  for (const { pkgPath, oldVersion } of manifests) {
    console.log(`  ${pkgPath}: ${oldVersion} -> ${newVersion}`);
  }

  console.log('\nVersion bump complete. Review changes, then commit and tag.');
}
