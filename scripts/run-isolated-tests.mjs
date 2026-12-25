#!/usr/bin/env node
// Runs every test file under the given roots, each in its own process.
//
// Two properties of this repository make that the working arrangement rather
// than a preference:
//
// - The shared UI and extension suites keep module-level singletons (runtime
//   endpoint, relay tunnel, stores, registries). Executed in one process they
//   leak state into each other and fail by load order, which is why the relay
//   guidance already says to run those files one at a time.
// - The same directories mix `bun:test` and `node:test` files, so no single
//   runner command covers them. The framework is read from the file's imports
//   instead of being listed here, so adding a test never requires editing a
//   list that then rots.
//
// Usage: node scripts/run-isolated-tests.mjs <root> [...roots] [--shard <k>/<n>] [-- <only> ...]
//
// A package's `test` script ends in `--`, so `bun run test <only>` runs a part of
// it: a file, a folder, or a piece of a path. Without `<only>` every file runs.
//
// `--shard` runs the k-th of n parts, so CI can spread one suite over machines.

import { spawn } from 'node:child_process';
import { existsSync, readdirSync, readFileSync, statSync } from 'node:fs';
import { availableParallelism } from 'node:os';
import path from 'node:path';

import { resolveBunExecutable } from './lib/bun-executable.mjs';
import { parseShard, splitByWeight } from './lib/shard.mjs';

const TEST_FILE = /\.(test|spec)\.(js|cjs|mjs|jsx|ts|tsx)$/;
const SKIP_DIRS = new Set(['node_modules', 'dist', 'dist-bundle', 'build', 'out', 'ios', 'android']);
// Tests that time real processes need some room, so a larger machine keeps two cores free.
const MAX_PARALLEL = Math.max(4, availableParallelism() - 2);
// The first case of a file also pays for importing the app: 1-2 s on an idle machine, over Bun's default 5 s on a busy one.
const CASE_TIMEOUT_MS = 30_000;
const bunExecutable = resolveBunExecutable();

const collect = (root, found = []) => {
  for (const entry of readdirSync(root, { withFileTypes: true })) {
    if (entry.name.startsWith('.')) continue;
    const full = path.join(root, entry.name);
    if (entry.isDirectory()) {
      if (!SKIP_DIRS.has(entry.name)) collect(full, found);
      continue;
    }
    if (TEST_FILE.test(entry.name)) found.push(full);
  }
  return found;
};

/** `null` when the file names no known runner, so it is reported instead of skipped silently. */
const resolveCommand = (file) => {
  const source = readFileSync(file, 'utf8');
  const isTypeScript = /\.tsx?$/.test(file);
  // TypeScript goes to Bun even when the file imports `node:test`, which Bun
  // implements. Node's ESM loader cannot resolve the extensionless local
  // specifiers these files use (`./sseProxy`), so it never ran them at all.
  // `@openchamber/web` exports its emitted build by default; tests run on its
  // sources, which CI's test job never builds.
  if (isTypeScript || /(?:from\s+|require\(\s*)['"]bun:test['"]/.test(source)) {
    return { label: 'bun', command: bunExecutable, args: ['test', '--conditions=openchamber-source', `--timeout=${CASE_TIMEOUT_MS}`, file] };
  }
  if (/(?:from\s+|require\(\s*)['"]node:test['"]/.test(source)) {
    return { label: 'node', command: 'node', args: ['--test', file] };
  }
  return null;
};

// Only the tail of a file's output is kept for its failure report. A test that
// logs in a loop otherwise grows the buffer past V8's string limit and takes
// the whole run down with a RangeError that names no file.
const OUTPUT_TAIL_BYTES = 1024 * 1024;

// A hung file is killed so it cannot block the run. The whole CI test step
// takes about two minutes, so this leaves room for slower machines.
const FILE_TIMEOUT_MS = 5 * 60 * 1000;

const run = ({ command, args }) => new Promise((resolve) => {
  const child = spawn(command, args, {
    stdio: ['ignore', 'pipe', 'pipe'],
    windowsHide: true,
  });
  let timedOut = false;
  const timer = setTimeout(() => {
    timedOut = true;
    // A process the test started can hold the pipes open after the kill, so
    // `close` may never come. Stop reading and settle on `exit`. The file may
    // also have exited on its own long ago with only that process left; then
    // `exit` is over and the settle happens right away.
    const settle = () => {
      child.stdout.destroy();
      child.stderr.destroy();
      resolve({ code: 1, output: report(), dropped, timedOut });
    };
    if (child.exitCode !== null || child.signalCode !== null) {
      settle();
      return;
    }
    child.once('exit', settle);
    child.kill('SIGKILL');
  }, FILE_TIMEOUT_MS);
  let output = '';
  let dropped = 0;
  const append = (chunk) => {
    output += chunk;
    if (output.length > 2 * OUTPUT_TAIL_BYTES) {
      dropped += output.length - OUTPUT_TAIL_BYTES;
      output = output.slice(-OUTPUT_TAIL_BYTES);
    }
  };
  const report = () => (dropped > 0 ? `[${dropped} earlier characters of output dropped]\n${output}` : output);
  child.stdout.on('data', append);
  child.stderr.on('data', append);
  child.on('error', (error) => {
    clearTimeout(timer);
    resolve({ code: 1, output: `${report()}${error.message}`, dropped, timedOut });
  });
  child.on('close', (code, signal) => {
    clearTimeout(timer);
    resolve({ code: code ?? 1, output: `${report()}\n[exited with ${signal ?? `code ${code}`}]`, dropped, timedOut });
  });
});

const argv = process.argv.slice(2);
const separator = argv.indexOf('--');
const roots = separator === -1 ? argv : argv.slice(0, separator);
const only = separator === -1 ? [] : argv.slice(separator + 1).filter((value) => value !== '--');
if (only[0] === '--shard') roots.push(...only.splice(0, 2));
const option = only.find((value) => value.startsWith('-'));
if (option) {
  console.error(`run-isolated-tests: ${option} is not supported here; for a runner's own options use \`bun test <file> ${option}\``);
  process.exit(1);
}
const shardAt = roots.indexOf('--shard');
const shard = shardAt === -1 ? { part: 1, parts: 1 } : parseShard(roots.splice(shardAt, 2)[1]);
if (roots.length === 0) {
  console.error('run-isolated-tests: expected at least one root directory');
  process.exit(1);
}

const collected = [];
for (const root of roots) {
  const resolved = path.resolve(root);
  if (!statSync(resolved).isDirectory()) {
    console.error(`run-isolated-tests: not a directory: ${root}`);
    process.exit(1);
  }
  collected.push(...collect(resolved));
}
collected.sort();
const slashes = (file) => file.split(path.sep).join('/');
/** An existing path names itself and what is under it; anything else is a piece of a path. */
const picks = (value) => {
  const from = [process.cwd(), process.env.INIT_CWD, path.resolve(process.cwd(), '../..')].filter(Boolean)
    .map((base) => path.resolve(base, value)).find((candidate) => existsSync(candidate));
  return from ? (file) => file === from || file.startsWith(from + path.sep) : (file) => slashes(file).includes(slashes(value));
};
for (const value of only) {
  if (!collected.some(picks(value))) {
    console.error(`run-isolated-tests: no test file matches ${value}`);
    process.exit(1);
  }
}
const wanted = only.length ? collected.filter((file) => only.some((value) => picks(value)(file))) : collected;
const files = splitByWeight(wanted, shard.parts)[shard.part - 1];
if (shard.parts > 1) console.log(`part ${shard.part}/${shard.parts}: ${files.length} of ${wanted.length} test files`);

const failures = [];
const unknown = [];
let passed = 0;
let next = 0;

const worker = async () => {
  while (next < files.length) {
    const file = files[next++];
    const relative = path.relative(process.cwd(), file);
    const resolved = resolveCommand(file);
    if (!resolved) {
      unknown.push(relative);
      continue;
    }
    const { code, output, dropped, timedOut } = await run(resolved);
    if (dropped > 0) console.error(`NOISY (${resolved.label}) ${relative}: ${dropped} characters of output dropped`);
    if (timedOut) {
      failures.push({ relative, label: resolved.label, output: `${output}\n[killed after ${FILE_TIMEOUT_MS / 1000}s]` });
      console.error(`TIMEOUT (${resolved.label}) ${relative}`);
    } else if (code === 0) {
      passed += 1;
    } else {
      failures.push({ relative, label: resolved.label, output });
      console.error(`FAIL (${resolved.label}) ${relative}`);
    }
  }
};

await Promise.all(Array.from({ length: Math.min(MAX_PARALLEL, files.length) }, worker));

for (const failure of failures) {
  console.error(`\n===== ${failure.relative} (${failure.label}) =====\n${failure.output}`);
}

for (const file of unknown) {
  console.error(`UNKNOWN RUNNER ${file}: imports neither bun:test nor node:test`);
}

console.log(`\n${passed}/${files.length} test files passed${failures.length ? `, ${failures.length} failed` : ''}${unknown.length ? `, ${unknown.length} with no known runner` : ''}`);

process.exit(failures.length > 0 || unknown.length > 0 ? 1 : 0);
