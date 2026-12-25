#!/usr/bin/env node
// The pre-commit gate for agent work: type-check, lint, dead code, a ratchet
// over the files the change touches, and a size limit on them. Dead code runs
// last, the other steps together. `--fast` skips dead code, for commits whose
// full checks run on CI before they land in main.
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

import { execFile, execFileSync, spawn, spawnSync } from 'node:child_process';
import { constants, cpSync, existsSync, lstatSync, mkdirSync, mkdtempSync, readFileSync, rmSync, symlinkSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

import { resolveBunExecutable } from './lib/bun-executable.mjs';

const REPO_ROOT = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');
const OXLINT_CONFIG = path.join(REPO_ROOT, 'oxlint.anti-slop.config.ts');
const LINTABLE_FILE = /\.(ts|tsx|js|jsx|mjs|cjs)$/;
const SIZE_LIMIT = 800;
const SIZED_FILE = /^packages\/[^/]+\/.*\.(ts|tsx|js|jsx|mjs|cjs)$/;
const SIZE_EXEMPT = /(\.(test|spec|vitest|fixture|test-support|bench)\.|\/(__tests__|tests?)\/|\/i18n\/messages\/|\.i18n\.ts$|\.d\.ts$|\.generated\.)/;
// Checked-in SDK example bundles are build output of the `.ts` beside them; `scripts/examples.test.ts` keeps them in step.
const SIZE_EXEMPT_BUILT = /^packages\/sdk\/examples\/.*\.js$/;

// Git quotes a name with non-ASCII letters by default, and a quoted name ends in no known extension.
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

const listRenames = (base) => parseRenames(git(['diff', '--break-rewrites', '--find-copies', '--name-status', base]));

const listDeletedFiles = (base) => git(['diff', '--name-only', '--diff-filter=D', base])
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
export const findRatchetViolations = (baseCounts, currentCounts) => {
  const baseTotals = totalsByRule(baseCounts);
  const violations = [];
  for (const [rule, current] of totalsByRule(currentCounts)) {
    const base = baseTotals.get(rule) ?? 0;
    if (current <= base) continue;
    const files = [];
    for (const [key, count] of currentCounts) {
      const [file, keyRule] = key.split('\0');
      if (keyRule === rule && count > (baseCounts.get(key) ?? 0)) files.push(file);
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

const runOxlint = async (bun, files, cwd) => {
  if (files.length === 0) return [];
  // Findings make oxlint exit with 1, so the report decides, not the status.
  const { error, stdout, stderr } = await new Promise((resolve) => {
    execFile(bun, ['x', 'oxlint', '-c', OXLINT_CONFIG, '-f', 'json', ...files], {
      cwd, encoding: 'utf8', maxBuffer: 64 * 1024 * 1024, windowsHide: true,
    }, (error, stdout, stderr) => resolve({ error, stdout, stderr }));
  });
  if (error && !Number.isInteger(error.code)) throw error;
  if (!stdout) throw new Error(`oxlint produced no report: ${stderr.trim() || `exit code ${error?.code ?? 0}`}`);
  return parseOxlintReport(stdout);
};

const checkRatchet = async (bun, base, files, renames, deleted) => {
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
    const count = async (list, dir) => countFindings(await runOxlint(bun, list, dir), (file) => path.relative(dir, path.resolve(dir, file)));
    const [current, baseCounts] = await Promise.all([count(files, REPO_ROOT), count(baseFiles, baseDir)]);
    return { violations: findRatchetViolations(baseCounts, current), baseSizes };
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

// Steps run together and report in turn: output is held until the step's turn
// comes, then passed on as it arrives, unless the whole text gets summarized.
const startStep = (label, command, args, { env = process.env, summarize } = {}) => {
  const child = spawn(command, args, { cwd: REPO_ROOT, env, stdio: ['ignore', 'pipe', 'pipe'], windowsHide: true });
  let output = [];
  let live = false;
  const receive = (data) => { if (live) process.stdout.write(data); else output.push(data); };
  child.stdout.on('data', receive);
  child.stderr.on('data', receive);
  const finished = new Promise((resolve) => {
    child.once('error', (error) => { receive(`${error.message}\n`); resolve(false); });
    child.once('close', (code) => resolve(code === 0));
  });
  return {
    label,
    async report() {
      console.log(`\n▶ ${label}`);
      if (summarize) {
        const passed = await finished;
        const text = Buffer.concat(output.map((data) => Buffer.from(data))).toString();
        process.stdout.write(passed ? summarize(text) : text);
        return passed;
      }
      live = true;
      for (const data of output) process.stdout.write(data);
      output = [];
      return finished;
    },
  };
};

/** Lint warnings do not fail the gate: list those in changed files, count the rest. */
export const summarizeUiWarnings = (text, files) => {
  const changed = new Set(files);
  let hidden = 0;
  const lines = text.split('\n').filter((line) => {
    const file = /^@openchamber\/ui lint: (src\/.+?):\d+:\d+: warning /.exec(line)?.[1];
    if (!file || changed.has(`packages/ui/${file}`)) return true;
    hidden += 1;
    return false;
  });
  if (hidden) lines.splice(-1, 0, `${hidden} warning(s) in UI files this change does not touch. \`bun run lint:ui\` lists them.`);
  return lines.join('\n');
};

export const runChangedChecks = async () => {
  const argv = process.argv.slice(2);
  const base = readBase(argv);
  const ratchetOnly = argv.includes('--ratchet-only');
  const fast = argv.includes('--fast');
  const files = listChangedFiles(base);
  const renames = listRenames(base);
  const bun = resolveBunExecutable();
  console.log(`Base ${base.slice(0, 9)}; ${files.length} changed source file(s)${fast ? '; --fast: no dead code' : ''}.`);

  const steps = [startStep('i18n key parity', bun, ['scripts/check-i18n-keys.mjs'])];
  if (ratchetOnly) {
    steps.push(startStep('server TypeScript lint and declaration pairs', bun, ['run', '--cwd', 'packages/web', 'lint:server']));
  } else {
    steps.push(startStep('type-check', bun, ['run', 'type-check'], { env: typeCheckEnvironment(fast, process.platform, process.env) }));
    steps.push(startStep('lint', process.execPath, ['scripts/lib/gate-lint.mjs'], { summarize: (text) => summarizeUiWarnings(text, files) }));
  }
  // Settled so that a ratchet error waits for the steps to report.
  const ratcheting = Promise.allSettled([checkRatchet(bun, base, files, renames, listDeletedFiles(base))]);

  const failed = [];
  for (const step of steps) if (!await step.report()) failed.push(step.label);
  // Alone, because it takes over 4 GB.
  if (!fast && !ratchetOnly) {
    console.log('\n▶ dead code');
    const status = withKnipSnapshot(REPO_ROOT, (cwd) => spawnSync(bun, ['run', 'dead-code'], { cwd, stdio: 'inherit', windowsHide: true }).status);
    if (status !== 0) failed.push('dead code');
  }

  console.log('\n▶ ratchet');
  const [ratchet] = await ratcheting;
  if (ratchet.status === 'rejected') throw ratchet.reason;
  const { violations, baseSizes } = ratchet.value;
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
