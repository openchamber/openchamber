#!/usr/bin/env node
// The next version for a local build, written to every manifest a release
// bumps. The release path (`scripts/bump-version.mjs`) takes the version from
// the maintainer; this one derives it from the version already in the tree, so
// a build that follows a build gets a higher version without anyone typing
// one.
//
//   node scripts/auto-version.mjs            # print the next version
//   node scripts/auto-version.mjs --write    # write it to the manifests
//
// The rule: the version the desktop app carries, with its patch number raised
// by one. The app's manifest, not the highest version among the manifests:
// a checkout can carry a mixture (a fork that moved some manifests and not
// others), and taking the highest would jump the app's own line to whatever
// an untouched manifest still said.
//
// The manifests move together. The app checks the version of the server it
// connects to, the SDK and the server are published at the app's version, and
// the extension engine floor is derived from the running app's version, so a
// set of manifests that disagree describes an app nobody built.
//
// The lockfile is refreshed afterwards: bun packs a workspace dependency at
// the version in the lockfile, not the one in the manifest, so a manifest
// without a matching lockfile entry publishes the old version.
import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { execFileSync } from 'node:child_process';
import { resolveBunExecutable } from './lib/bun-executable.mjs';

const __dirname = path.dirname(fileURLToPath(import.meta.url));
const ROOT = path.resolve(__dirname, '..');

// Every package.json a release bumps. `oc-dev create-release` imports this so
// the commit it suggests stages exactly these files.
export const RELEASE_PACKAGE_FILES = [
  'package.json',
  'packages/ui/package.json',
  'packages/web/package.json',
  'packages/sdk/package.json',
  'packages/electron/package.json',
  'packages/mobile/package.json',
  'packages/vscode/package.json',
];

// The manifest that carries the version of the thing being built: the desktop
// app. Its version is what the About dialog shows and what the installer and
// the update manifest name.
export const VERSION_SOURCE_FILE = 'packages/electron/package.json';

const CORE_VERSION = /^(\d+)\.(\d+)\.(\d+)$/;

/**
 * The version a manifest carries, or null when it carries none this script
 * can raise. A pre-release (`1.2.0-beta.1`) is read as its core version:
 * the next version is that core with the patch raised, which is the release
 * the pre-release was heading towards.
 */
export const readCoreVersion = (value) => {
  const core = String(value ?? '').trim().replace(/^v/i, '').split(/[-+]/)[0] ?? '';
  const match = CORE_VERSION.exec(core);
  if (!match) return null;
  return { major: Number(match[1]), minor: Number(match[2]), patch: Number(match[3]) };
};

/**
 * The next version: the version the app carries, with its patch number raised
 * by one. A manifest whose version cannot be read yields no version at all,
 * rather than a guess, so a broken manifest cannot silently move the line.
 */
export const nextVersion = (version) => {
  const core = readCoreVersion(version);
  if (!core) return null;
  return `${core.major}.${core.minor}.${core.patch + 1}`;
};

/** The version each manifest currently carries. */
export const readManifestVersions = (root = ROOT) => RELEASE_PACKAGE_FILES.map((file) => {
  const manifest = JSON.parse(fs.readFileSync(path.join(root, file), 'utf8'));
  return { file, version: manifest.version };
});

/** The version the app carries, which the next version is derived from. */
export const readAppVersion = (root = ROOT) => {
  const manifest = JSON.parse(fs.readFileSync(path.join(root, VERSION_SOURCE_FILE), 'utf8'));
  return manifest.version;
};

/**
 * Writes the version to every manifest. The files keep their own formatting:
 * each is rewritten with two-space indentation and a trailing newline, the
 * shape the repository already uses.
 */
export const writeVersions = (version, root = ROOT) => {
  for (const file of RELEASE_PACKAGE_FILES) {
    const fullPath = path.join(root, file);
    const manifest = JSON.parse(fs.readFileSync(fullPath, 'utf8'));
    manifest.version = version;
    fs.writeFileSync(fullPath, `${JSON.stringify(manifest, null, 2)}\n`);
  }
};

/**
 * Refreshes the lockfile so it carries the new version for the workspace
 * packages. Bun packs a workspace dependency at the version in the lockfile,
 * so a manifest that moved without the lockfile publishes the old one.
 */
export const refreshLockfile = (root = ROOT) => {
  execFileSync(resolveBunExecutable(), ['install', '--lockfile-only', '--ignore-scripts'], { cwd: root, stdio: 'inherit' });
};

const isDirectRun = process.argv[1] && path.resolve(process.argv[1]) === fileURLToPath(import.meta.url);
if (isDirectRun) {
  const write = process.argv.includes('--write');
  const current = readManifestVersions();
  const version = nextVersion(readAppVersion());
  if (!version) {
    console.error(`${VERSION_SOURCE_FILE} carries no version this script can raise.`);
    process.exit(1);
  }
  if (!write) {
    console.log(version);
    process.exit(0);
  }
  console.log(`Bumping version to ${version}`);
  for (const entry of current) {
    console.log(`  ${entry.file}: ${entry.version} -> ${version}`);
  }
  writeVersions(version);
  refreshLockfile();
  console.log('\nVersion bump complete. Commit the manifests and the lockfile together.');
}
