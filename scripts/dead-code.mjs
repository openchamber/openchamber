#!/usr/bin/env node
// Knip over the whole repository. Between local runs it keeps what it learned
// about each file under `node_modules/.cache`, so a repeat run parses only the
// files that changed and still analyzes the complete import graph.
//
// Usage: bun run dead-code [-- <knip options>]

import { execFileSync, spawnSync } from 'node:child_process';
import { createHash } from 'node:crypto';
import { constants, copyFileSync, existsSync, lstatSync, mkdirSync, mkdtempSync, readdirSync, readFileSync, renameSync, rmSync } from 'node:fs';
import path from 'node:path';

import { gateCache } from './lib/fast-gate.mjs';

const root = process.cwd();
const knip = path.join(import.meta.dirname, '../node_modules/knip/bin/knip.js');
const ISSUE_TYPES = 'files,exports,nsExports,types,nsTypes,enumMembers,duplicates';

// Knip notices edited, added and removed sources by itself. It does not notice
// anything else that decides how an import resolves, so that goes in the key.
function resolutionKey() {
  const list = execFileSync('git', ['ls-files', '--cached', '--others', '--exclude-standard', '-z', '--',
    ':(glob)**/package.json', ':(glob)**/tsconfig*.json', ':(glob)**/.gitignore', 'knip.json', 'bun.lock', 'bun-patches'],
  { cwd: root, encoding: 'utf8' });
  const hash = createHash('sha256').update(JSON.stringify([root, process.version, ISSUE_TYPES, process.argv.slice(2)]));
  for (const file of [...new Set(list.split('\0').filter(Boolean))].sort()) {
    const source = path.join(root, file);
    hash.update(`\0${file}\0`);
    if (existsSync(source)) hash.update(readFileSync(source));
    if (path.basename(file) !== 'package.json') continue;
    for (const output of ['dist', 'build']) hash.update(existsSync(path.join(path.dirname(source), output)) ? '1' : '0');
  }
  // The patched install, in case it differs from the lockfile.
  const engine = path.join(import.meta.dirname, '../node_modules/knip/dist');
  for (const file of ['graph/analyze.js', 'typescript/get-imports-and-exports.js']) hash.update(readFileSync(path.join(engine, file)));
  return hash.digest('hex').slice(0, 32);
}

const run = (args) => {
  const result = spawnSync(process.execPath, [knip, '--include', ISSUE_TYPES, '--no-progress', '--no-config-hints', ...args, ...process.argv.slice(2)],
    { cwd: root, stdio: 'inherit' });
  if (result.error) console.error(result.error.message);
  return result.status ?? 1;
};

// Knip rewrites its cache in place. A private copy keeps a second run in the
// same checkout, or a killed one, from leaving a half-written file behind.
function runCached(directory) {
  const saved = path.join(directory, 'knip');
  const key = resolutionKey();
  mkdirSync(saved, { recursive: true });
  for (const name of readdirSync(saved)) {
    const abandoned = name.startsWith('run-') && Date.now() - lstatSync(path.join(saved, name)).mtimeMs > 3_600_000;
    if (abandoned || !(name === key || name.startsWith('run-'))) rmSync(path.join(saved, name), { recursive: true, force: true });
  }
  const current = path.join(saved, key);
  const scratch = mkdtempSync(path.join(saved, 'run-'));
  try {
    if (existsSync(current)) {
      for (const name of readdirSync(current)) copyFileSync(path.join(current, name), path.join(scratch, name), constants.COPYFILE_FICLONE);
    }
    const status = run(['--cache', '--cache-location', scratch]);
    if (status === 0 || status === 1) {
      mkdirSync(current, { recursive: true });
      for (const name of readdirSync(scratch)) renameSync(path.join(scratch, name), path.join(current, name));
    }
    return status;
  } finally {
    rmSync(scratch, { recursive: true, force: true });
  }
}

if (!existsSync(knip)) {
  console.error('Knip is not installed. Run `bun install` in the repository root.');
  process.exitCode = 1;
} else {
  const cache = gateCache(root);
  process.exitCode = cache ? runCached(cache) : run([]);
}
