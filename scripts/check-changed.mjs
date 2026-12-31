#!/usr/bin/env node
// The pre-commit gate for agent work: type-check, lint, dead code, a ratchet
// over the files the change touches, and a size limit on them. `--fast` skips
// dead code, the slow and memory-heavy step, for commits whose full checks run
// on CI before they land in main.
//
// The ratcheted rules (`oxlint.anti-slop.config.ts`) have a backlog older than
// the rules, so a blanket oxlint run is never clean. The ratchet compares the changed files with their versions at the
// base and fails when a rule reports more findings across them than it did
// there: a change may leave old findings alone, but it cannot add new ones.
// Totals are per rule over the whole change, so code moved between files
// (ten private copies of a check folded into one shared helper) is not new.
//
// A file the change renamed is compared with its old path, and a file it
// deleted counts at the base, so splitting or moving a file is not new either.
//
// The size limit: a source file over 800 lines cannot be added and cannot grow.
//
// The base is where the branch left origin/main, so the comparison covers
// uncommitted edits and commits not yet in main alike.
//
// Usage: bun run check:changed [-- --base <ref>] [-- --fast | --ratchet-only]
// `--ratchet-only` skips workspace type-check, lint and dead code. Server
// TypeScript lint and declaration pairs still fail outright in that mode.

import { execFileSync, spawn, spawnSync } from 'node:child_process';
import { constants, cpSync, existsSync, lstatSync, mkdirSync, mkdtempSync, readdirSync, readFileSync, rmSync, symlinkSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

import { resolveBunExecutable } from './lib/bun-executable.mjs';
import { gateCache, lintIncrementally } from './lib/fast-gate.mjs';

const REPO_ROOT = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');
const OXLINT_CONFIG = path.join(REPO_ROOT, 'oxlint.anti-slop.config.ts');
const LINTABLE_FILE = /\.(ts|tsx|js|jsx|mjs|cjs)$/;
const SIZE_LIMIT = 800;
const SIZED_FILE = /^packages\/[^/]+\/.*\.(ts|tsx|js|jsx|mjs|cjs)$/;
const SIZE_EXEMPT = /(\.(test|spec|vitest|fixture|test-support|bench)\.|\/(__tests__|tests?)\/|\/i18n\/messages\/|\.i18n\.ts$|\.d\.ts$|\.generated\.)/;
// Checked-in SDK example bundles are build output of the `.ts` beside them; `scripts/examples.test.ts` keeps them in step.
const SIZE_EXEMPT_BUILT = /^packages\/sdk\/examples\/.*\.js$/;

const git = (args) => execFileSync('git', ['-c', 'core.quotePath=false', ...args], {
  cwd: REPO_ROOT, encoding: 'utf8', maxBuffer: 64 * 1024 * 1024, stdio: ['ignore', 'pipe', 'pipe'],
});

const readBase = (argv) => {
  const index = argv.indexOf('--base');
  if (index !== -1 && argv[index + 1]) return argv[index + 1];
  return git(['merge-base', 'HEAD', 'origin/main']).trim();
};

const listChangedFiles = (base) => {
  const tracked = git(['diff', '--name-only', '--diff-filter=AMR', base]).split('\n');
  const untracked = git(['ls-files', '--others', '--exclude-standard']).split('\n');
  return [...new Set([...tracked, ...untracked])].filter((file) => LINTABLE_FILE.test(file));
};

/** Old path of every move, including a body moved behind a rewritten entry. */
export const parseRenames = (nameStatus) => {
  const renames = new Map();
  const entries = nameStatus.split('\n').map((line) => line.split('\t'));
  const rewritten = new Set(entries.filter(([status]) => /^M\d+$/.test(status)).map(([, file]) => file));
  const copies = new Map();
  for (const [status, from] of entries) {
    if (status?.startsWith('C')) copies.set(from, (copies.get(from) ?? 0) + 1);
  }
  for (const [status, from, to] of entries) {
    if (from && to && (status?.startsWith('R') || (status?.startsWith('C') && rewritten.has(from) && copies.get(from) === 1))) {
      renames.set(to, from);
    }
  }
  return renames;
};

const listRenames = (base) => {
  const moves = parseRenames(git(['diff', '--find-renames', '-l0', '--name-status', base]));
  const sources = new Set(moves.values());
  const rewrites = parseRenames(git(['diff', '--break-rewrites', '--find-copies', '--name-status', base]));
  for (const [file, source] of rewrites) {
    if (!moves.has(file) && !sources.has(source)) moves.set(file, source);
  }
  return moves;
};

const listDeletedFiles = (base) => git(['diff', '--no-renames', '--name-only', '--diff-filter=D', base])
  .split('\n').filter((file) => LINTABLE_FILE.test(file));

function* baseSources(base, files) {
  if (!files.length) return;
  const specs = files.map((file) => `${base}:${file}`);
  let data;
  try {
    data = execFileSync('git', ['cat-file', '--batch'], {
      cwd: REPO_ROOT, input: `${specs.join('\n')}\n`, maxBuffer: 64 * 1024 * 1024,
    });
  } catch (error) {
    if (error.code !== 'ENOBUFS' || files.length === 1) throw error;
    const middle = Math.floor(files.length / 2);
    yield* baseSources(base, files.slice(0, middle));
    yield* baseSources(base, files.slice(middle));
    return;
  }
  // Git reports byte lengths. Decode each blob separately so a multibyte
  // character cannot shift the start of the next response.
  let offset = 0;
  for (const [index, file] of files.entries()) {
    const newline = data.indexOf(10, offset);
    const header = data.toString('utf8', offset, newline);
    offset = newline + 1;
    if (header === `${specs[index]} missing`) continue;
    const match = /^[0-9a-f]+ blob (\d+)$/.exec(header);
    if (!match || newline < 0) throw new Error(`Unexpected git cat-file response for ${file}: ${header}`);
    const end = offset + Number(match[1]);
    if (data[end] !== 10) throw new Error(`Incomplete git cat-file response for ${file}`);
    yield [file, data.toString('utf8', offset, end)];
    offset = end + 1;
  }
}

const countLines = (content) => (content === '' ? 0 : content.replace(/\n$/, '').split('\n').length);

const SERVER_SOURCE = /^packages\/web\/(server|bin)\/.*\.ts$/;
const SERVER_JAVASCRIPT = /^packages\/web\/(server|bin)\/.*\.js$/;

/**
 * A server file that was already over the limit as JavaScript and is now the
 * same file in TypeScript: the types it gained make it longer, and it stays in
 * the backlog of files to split. The file may have moved to another server
 * folder on the way, keeping its name.
 */
const isTypedConversion = ({ file, basePath, baseLines }) => (
  SERVER_SOURCE.test(file) && SERVER_JAVASCRIPT.test(basePath)
    && path.basename(basePath, '.js') === path.basename(file, '.ts') && baseLines > SIZE_LIMIT
);

/**
 * Source files over the size limit that the change added or made longer.
 * Message catalogs, declarations, generated files and tests have no limit.
 */
export const findOversizedGrowth = (sizes) => sizes.filter((size) => {
  const { file, baseLines, currentLines } = size;
  return SIZED_FILE.test(file) && !SIZE_EXEMPT.test(file) && !SIZE_EXEMPT_BUILT.test(file) && !isTypedConversion(size)
    && currentLines > SIZE_LIMIT && (baseLines === null || currentLines > baseLines);
});

const checkFileSizes = (baseSizes, files, renames) => findOversizedGrowth(files.map((file) => {
  const basePath = renames.get(file) ?? file;
  return {
    file,
    basePath,
    baseLines: baseSizes.get(basePath) ?? null,
    currentLines: countLines(readFileSync(path.join(REPO_ROOT, file), 'utf8')),
  };
}));

/** Findings counted per file and rule, keyed `file\0rule`. */
const countFindings = (diagnostics, toRepoPath) => {
  const counts = new Map();
  for (const diagnostic of diagnostics) {
    const key = `${toRepoPath(diagnostic.filename)}\0${diagnostic.code}`;
    counts.set(key, (counts.get(key) ?? 0) + 1);
  }
  return counts;
};

const totalsByRule = (counts) => {
  const totals = new Map();
  for (const [key, count] of counts) {
    const rule = key.split('\0')[1];
    totals.set(rule, (totals.get(rule) ?? 0) + count);
  }
  return totals;
};

/**
 * Every rule that reports more findings across the change than at the base,
 * with the files where it grew to show where to look.
 */
export const findRatchetViolations = (baseCounts, currentCounts, renames = new Map()) => {
  const baseTotals = totalsByRule(baseCounts);
  const violations = [];
  for (const [rule, current] of totalsByRule(currentCounts)) {
    const base = baseTotals.get(rule) ?? 0;
    if (current <= base) continue;
    const files = [];
    for (const [key, count] of currentCounts) {
      const [file, keyRule] = key.split('\0');
      const baseKey = `${renames.get(file) ?? file}\0${keyRule}`;
      if (keyRule === rule && count > (baseCounts.get(baseKey) ?? 0)) files.push(file);
    }
    violations.push({ rule, base, current, files: files.sort() });
  }
  return violations.sort((left, right) => left.rule.localeCompare(right.rule));
};

/**
 * Findings from oxlint's JSON report. A change that touches only paths the
 * config ignores, such as generated example bundles, leaves oxlint with
 * nothing to lint: it prints "No files found to lint." instead of a report,
 * and that means no findings rather than a broken gate.
 */
export const parseOxlintReport = (stdout) => {
  const start = stdout.indexOf('{');
  if (start === -1) {
    if (stdout.includes('No files found to lint')) return [];
    throw new Error(`oxlint produced no report: ${stdout}`);
  }
  return JSON.parse(stdout.slice(start)).diagnostics;
};

const runOxlint = (bun, files, cwd) => {
  if (files.length === 0) return [];
  const result = spawnSync(bun, ['x', '--no-install', 'oxlint', '-c', OXLINT_CONFIG, '-f', 'json', ...files], {
    cwd, encoding: 'utf8', maxBuffer: 64 * 1024 * 1024, windowsHide: true,
    env: { ...process.env, PATH: [path.join(REPO_ROOT, 'node_modules/.bin'), process.env.PATH].join(path.delimiter) },
  });
  if (result.error) throw result.error;
  if (!result.stdout) throw new Error(`oxlint produced no report: ${result.stderr?.trim() || result.signal || `exit code ${result.status}`}`);
  return parseOxlintReport(result.stdout);
};

const checkRatchet = (bun, base, files, renames, deleted) => {
  const current = countFindings(runOxlint(bun, files, REPO_ROOT), (file) => path.relative(REPO_ROOT, path.resolve(REPO_ROOT, file)));

  const baseDir = mkdtempSync(path.join(tmpdir(), 'oc-check-changed-'));
  try {
    const baseFiles = [];
    const baseSizes = new Map();
    const paths = new Set([...files.map((changed) => renames.get(changed) ?? changed), ...deleted]);
    for (const [file, content] of baseSources(base, [...paths])) {
      baseSizes.set(file, countLines(content));
      const target = path.join(baseDir, file);
      mkdirSync(path.dirname(target), { recursive: true });
      writeFileSync(target, content);
      baseFiles.push(target);
    }
    const baseCounts = countFindings(runOxlint(bun, baseFiles, baseDir), (file) => path.relative(baseDir, path.resolve(baseDir, file)));
    return { violations: findRatchetViolations(baseCounts, current, renames), baseSizes };
  } finally {
    rmSync(baseDir, { recursive: true, force: true });
  }
};

const isStringValue = (value) => Object.prototype.toString.call(value) === '[object String]';
const isPlainObjectValue = (value) => value !== null && Object.prototype.toString.call(value) === '[object Object]';

/**
 * Runtime entry paths (relative to a package directory) its package.json
 * publishes for Node resolution: `main` and the root `exports["."]` runtime
 * conditions. Wildcard subpath exports are not root entries and `types` is not
 * a runtime entry. Paths are normalized to POSIX and dropped when they escape
 * the package directory.
 */
const primaryEntryRelPaths = (root, dir) => {
  let manifest;
  try {
    manifest = JSON.parse(readFileSync(path.join(root, dir, 'package.json'), 'utf8'));
  } catch {
    return [];
  }
  const entries = [];
  if (isStringValue(manifest.main)) entries.push(manifest.main);
  const collectRuntimeEntries = (value) => {
    if (isStringValue(value)) {
      entries.push(value);
    } else if (Array.isArray(value)) {
      value.forEach(collectRuntimeEntries);
    } else if (isPlainObjectValue(value)) {
      for (const condition of ['default', 'import', 'require', 'node']) {
        if (Object.hasOwn(value, condition)) collectRuntimeEntries(value[condition]);
      }
    }
  };
  collectRuntimeEntries(manifest.exports?.['.']);

  const packageAbs = path.resolve(root, dir);
  const rels = new Set();
  for (const raw of entries) {
    const normalized = raw.split('?')[0].split('#')[0].replace(/\\/g, '/').replace(/^\.\//, '');
    if (!normalized) continue;
    const relative = path.relative(packageAbs, path.resolve(packageAbs, normalized));
    const relPosix = relative.split(path.sep).join('/');
    if (relPosix === '' || relPosix === '..' || relPosix.startsWith('../') || path.isAbsolute(relative)) continue;
    rels.add(relPosix);
  }
  return [...rels];
};

/**
 * Knip 5.80 applies gitignore patterns to absolute package-entry paths:
 * `*.local` then matches the .local ancestor of an OpenCode worktree.
 * Analyze an independent source snapshot so ignores stay inside the checkout.
 * A root symlink is insufficient: resolvers canonicalize it back to .local.
 */
export const withKnipSnapshot = (root, analyze) => {
  if (!path.resolve(root).split(path.sep).some((segment) => segment.startsWith('.'))) return analyze(root);
  const files = [...new Set(execFileSync('git', ['ls-files', '--cached', '--others', '--exclude-standard', '-z'], {
    cwd: root, encoding: 'utf8', maxBuffer: 64 * 1024 * 1024,
  }).split('\0').filter(Boolean))];
  const tempRoot = process.platform === 'win32' ? tmpdir() : '/tmp';
  const temp = mkdtempSync(path.join(tempRoot, 'oc-check-dead-code-'));
  const snapshot = path.join(temp, 'repo');
  try {
    mkdirSync(snapshot);
    for (const file of files) {
      const source = path.join(root, file);
      const stat = lstatSync(source, { throwIfNoEntry: false });
      if (!stat || (!stat.isFile() && !stat.isSymbolicLink())) continue;
      const target = path.join(snapshot, file);
      mkdirSync(path.dirname(target), { recursive: true });
      cpSync(source, target, { recursive: true, mode: constants.COPYFILE_FICLONE, verbatimSymlinks: true });
    }
    const packageDirs = new Set(['.', ...files.filter((file) => path.basename(file) === 'package.json').map((file) => path.dirname(file))]);
    for (const dir of packageDirs) {
      const packageRoot = path.join(root, dir);
      const snapshotPackage = path.join(snapshot, dir);
      for (const entryRel of primaryEntryRelPaths(root, dir)) {
        const entrySource = path.join(packageRoot, entryRel);
        const entryTarget = path.join(snapshotPackage, entryRel);
        // A tracked/non-ignored entry (e.g. ui's src/main.tsx) is already staged by
        // the Git copy loop; skip so a source tree is not recopied without ignore
        // filtering. Only an entry missing from the snapshot is a build artifact.
        if (existsSync(entryTarget) || !existsSync(entrySource)) continue;
        const parentRel = path.dirname(entryRel);
        if (parentRel === '.') {
          mkdirSync(path.dirname(entryTarget), { recursive: true });
          cpSync(entrySource, entryTarget, { mode: constants.COPYFILE_FICLONE, verbatimSymlinks: true });
          continue;
        }
        const sourceDir = path.join(packageRoot, parentRel);
        const targetDir = path.join(snapshotPackage, parentRel);
        if (!existsSync(sourceDir)) continue;
        // A tracked symlink/file can already occupy the target path; remove that
        // snapshot-only link/file before copying the real directory over it.
        const targetStat = lstatSync(targetDir, { throwIfNoEntry: false });
        if (targetStat && !targetStat.isDirectory()) rmSync(targetDir, { force: true });
        mkdirSync(path.dirname(targetDir), { recursive: true });
        cpSync(sourceDir, targetDir, { recursive: true, mode: constants.COPYFILE_FICLONE, verbatimSymlinks: true });
      }
    }
    for (const dir of packageDirs) {
      const modules = path.join(root, dir, 'node_modules');
      if (existsSync(modules)) {
        const target = path.join(snapshot, dir, 'node_modules');
        mkdirSync(path.dirname(target), { recursive: true });
        symlinkSync(modules, target, process.platform === 'win32' ? 'junction' : 'dir');
      }
    }
    return analyze(snapshot);
  } finally {
    rmSync(temp, { recursive: true, force: true });
  }
};

export function typeCheckEnvironment(fast, platform, env) {
  if (!fast || platform !== 'darwin' || env.CI || env.GITHUB_ACTIONS) return env;
  return { ...env, OPENCHAMBER_FAST_GATE: '1' };
}

const runStep = (label, command, args, cwd = REPO_ROOT, env = process.env) => {
  console.log(`\n▶ ${label}`);
  const result = spawnSync(command, args, { cwd, env, stdio: 'inherit', windowsHide: true });
  if (result.error) console.error(result.error.message);
  return result.status === 0;
};

function canSplitLint(ui) {
  const manifest = (dir) => JSON.parse(readFileSync(path.join(dir, 'package.json'), 'utf8'));
  // Only split the exact scripts we can reproduce. Bun still discovers all
  // other workspaces, including ones added after this optimization.
  try {
    const scripts = manifest(REPO_ROOT).scripts;
    const pkg = manifest(ui);
    return scripts.lint === "bun run --filter '*' lint" && !scripts.prelint && !scripts.postlint
      && pkg.name === '@openchamber/ui' && !pkg.scripts.prelint && !pkg.scripts.postlint
      && pkg.scripts.lint === 'oxlint -c ../../oxlint.config.ts --report-unused-disable-directives src';
  } catch {
    return false;
  }
}

async function lint(bun, env) {
  const cache = env !== process.env && gateCache(REPO_ROOT);
  const ui = path.join(REPO_ROOT, 'packages/ui');
  if (!cache || !canSplitLint(ui)) return runStep('lint', bun, ['run', 'lint']);
  console.log('\n▶ lint');
  const rest = spawn(bun, ['run', '--filter', '*', '--filter', '!@openchamber/ui', 'lint'],
    { cwd: REPO_ROOT, env, stdio: 'inherit' });
  const finished = new Promise((resolve) => {
    rest.once('error', (error) => { console.error(error.message); resolve(false); });
    rest.once('exit', (code) => resolve(code === 0));
  });
  const status = lintIncrementally(cache, REPO_ROOT, ui, bun, path.join(REPO_ROOT, 'oxlint.config.ts'), ['src'], 'ui.json');
  const passed = status === null ? runStep('UI lint', bun, ['run', '--cwd', ui, 'lint']) : status === 0;
  return await finished && passed;
}

function lintServer(bun) {
  const label = 'server TypeScript lint and declaration pairs';
  if (existsSync(path.join(REPO_ROOT, 'packages/web/package.json'))) {
    return runStep(label, bun, ['run', '--cwd', 'packages/web', 'lint:server']);
  }
  const root = path.join(REPO_ROOT, 'packages/host-shared/lib');
  const files = readdirSync(root, { recursive: true }).map((file) => file.replaceAll('\\', '/'));
  const sources = files.filter((file) => file.endsWith('.ts') && !file.endsWith('.d.ts'));
  const paired = sources.filter((file) => files.includes(file.replace(/\.ts$/, '.d.ts')));
  const javascript = files.filter((file) => file.endsWith('.js') && !/(?:\.(?:test|spec|fixture|test-support|bench)\.|(?:^|\/)(?:tests?|__tests__|test-support)(?:\/|$)|-live-support\.)/.test(file));
  for (const file of paired) console.error(`${file}: delete the paired .d.ts when converting its implementation`);
  for (const file of javascript) console.error(`${file}: write server modules in TypeScript`);
  if (paired.length || javascript.length || !sources.length) return false;
  return ['oxlint.config.ts', 'oxlint.anti-slop.config.ts'].every((config) =>
    runStep(`${label} (${config})`, bun, ['x', '--no-install', 'oxlint', '-c', config, '--report-unused-disable-directives', 'packages/host-shared/lib']));
}

export const runChangedChecks = async ({ queued = false } = {}) => {
  const argv = process.argv.slice(2);
  const base = readBase(argv);
  const ratchetOnly = argv.includes('--ratchet-only');
  const fast = argv.includes('--fast');
  const files = listChangedFiles(base);
  const renames = listRenames(base);
  const bun = resolveBunExecutable();
  console.log(`Base ${base.slice(0, 9)}; ${files.length} changed source file(s)${fast ? '; --fast: no dead code' : ''}.`);

  const failed = [];
  if (!runStep('i18n key parity', bun, ['scripts/check-i18n-keys.mjs'])) failed.push('i18n key parity');
  if (!ratchetOnly) {
    const typeEnv = typeCheckEnvironment(fast, process.platform, process.env);
    if (!runStep('type-check', bun, ['run', 'type-check'], REPO_ROOT, typeEnv)) failed.push('type-check');
    if (!await lint(bun, typeEnv)) failed.push('lint');
    if (!fast && !withKnipSnapshot(REPO_ROOT, (cwd) => runStep('dead code', bun, ['run', 'dead-code'], cwd))) failed.push('dead code');
  }
  if (ratchetOnly && !lintServer(bun)) {
    failed.push('server TypeScript lint and declaration pairs');
  }

  console.log('\n▶ ratchet');
  const { violations, baseSizes } = checkRatchet(bun, base, files, renames, listDeletedFiles(base));
  for (const { rule, base: before, current, files: grown } of violations) {
    console.log(`  ${rule}: ${before} → ${current} (grew in ${grown.join(', ')})`);
  }
  if (violations.length > 0) {
    console.log(`  Run \`bun x oxlint -c oxlint.anti-slop.config.ts <file>\` for locations and what to do instead. Fix the new findings; the old ones may stay.`);
    failed.push('ratchet');
  } else {
    console.log('  No new findings.');
  }

  console.log('\n▶ file size');
  const oversized = checkFileSizes(baseSizes, files, renames);
  for (const { file, baseLines, currentLines } of oversized) {
    console.log(`  ${file}: ${baseLines === null ? 'new file' : baseLines} → ${currentLines} lines (limit ${SIZE_LIMIT})`);
  }
  if (oversized.length > 0) {
    console.log('  Put the new behavior in its own module in the feature\'s folder and import it. Do not make room by deleting unrelated code.');
    failed.push('file size');
  } else {
    console.log('  No file over the limit grew.');
  }

  if (failed.length > 0) {
    console.log(`\n✗ Failed: ${failed.join(', ')}`);
    if (!queued) process.exit(1);
    process.exitCode = 1;
    return;
  }
  console.log('\n✓ All checks passed.');
};

if (process.argv[1] === fileURLToPath(import.meta.url)) {
  const args = process.argv.slice(2);
  if (args.includes('--fast') && !args.includes('--ratchet-only') && process.platform === 'darwin'
    && !process.env.CI && !process.env.GITHUB_ACTIONS) {
    const { queueFastCheck } = await import('./lib/fast-queue.mjs');
    process.exitCode = await queueFastCheck();
  } else {
    await runChangedChecks();
  }
}
