#!/usr/bin/env node
import fs from 'fs';
import path from 'path';
import { fileURLToPath } from 'url';
import { RELEASE_PACKAGE_FILES, writeVersions, refreshLockfile } from './auto-version.mjs';

const __dirname = path.dirname(fileURLToPath(import.meta.url));
const ROOT = path.resolve(__dirname, '..');

export { RELEASE_PACKAGE_FILES };

const isDirectRun = process.argv[1] && path.resolve(process.argv[1]) === fileURLToPath(import.meta.url);
if (isDirectRun) {
  const newVersion = process.argv[2];
  if (!newVersion || !/^\d+\.\d+\.\d+(-[\w.]+)?$/.test(newVersion)) {
    console.error('Usage: node scripts/bump-version.mjs <version>');
    console.error('Example: node scripts/bump-version.mjs 0.2.0');
    console.error('Example: node scripts/bump-version.mjs 0.2.0-beta.1');
    process.exit(1);
  }

  console.log(`Bumping version to ${newVersion}\n`);

  for (const pkgPath of RELEASE_PACKAGE_FILES) {
    const fullPath = path.join(ROOT, pkgPath);
    const pkg = JSON.parse(fs.readFileSync(fullPath, 'utf8'));
    console.log(`  ${pkgPath}: ${pkg.version} -> ${newVersion}`);
  }
  writeVersions(newVersion, ROOT);

  // Bun packs workspace:* using the lockfile's version, even after a frozen
  // install. Refresh it with the manifests before any release package is packed.
  refreshLockfile(ROOT);

  console.log('\nVersion bump complete. Review changes, then commit and tag.');
}
