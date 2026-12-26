import { spawnSync } from 'node:child_process';
import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

const webRoot = fileURLToPath(new URL('../', import.meta.url));
const NODE_TESTS = 'opencode-server';

const nodeTests = () => fs.readdirSync(path.join(webRoot, NODE_TESTS)).filter((name) => name.endsWith('.test.mjs')).map((name) => `${NODE_TESTS}/${name}`);

const TEST_FILE = /\.(?:test|spec)\.[cm]?[jt]sx?$|\.vitest\.tsx$/;
const skipped = new Set(['node_modules', 'dist', 'build']);
const testFiles = (directory) => fs.readdirSync(directory, { withFileTypes: true }).flatMap((entry) => {
  const file = path.join(directory, entry.name);
  if (entry.isDirectory()) return skipped.has(entry.name) || entry.name.startsWith('.') ? [] : testFiles(file);
  return TEST_FILE.test(entry.name) ? [file.split(path.sep).join('/')] : [];
});

export const unmatchedNames = (args, files) => {
  const values = args.filter((value) => value !== '--');
  const option = values.findIndex((value) => value.startsWith('-'));
  return (option === -1 ? values : values.slice(0, option)).filter((value) => {
    const name = value.replace(/^\.\//, '').replace(/\/$/, '');
    return !files.some((file) => file.includes(name));
  });
};

export const testCommands = (args, available = nodeTests()) => {
  const names = args.filter((value) => value !== '--').map((value) => value.replace(/^(?:\.\/)?packages\/web\//, '').replace(/^\.\//, ''));
  const vitest = (rest) => ['node_modules/vitest/vitest.mjs', 'run', ...rest];
  if (!names.length) return [vitest([]), ['--test', ...available]];
  const forNode = (value) => value === NODE_TESTS || value.startsWith(`${NODE_TESTS}/`);
  const picked = available.filter((file) => names.some((value) => forNode(value) && (file === value || file.startsWith(`${value.replace(/\/$/, '')}/`))));
  const rest = names.filter((value) => !forNode(value));
  return [...(rest.length ? [vitest(rest)] : []), ...(picked.length ? [['--test', ...picked]] : [])];
};

if (process.argv[1] && path.resolve(process.argv[1]) === fileURLToPath(import.meta.url)) {
  const args = process.argv.slice(2);
  const unmatched = args.length ? unmatchedNames(args, [...testFiles(webRoot), ...testFiles(path.resolve(webRoot, '../ui/src'))]) : [];
  if (unmatched.length) {
    console.error(`No test file matches ${unmatched.join(' ')}`);
    process.exit(1);
  }
  const commands = testCommands(args);
  for (const args of commands) {
    const { status, signal } = spawnSync(process.execPath, args, { cwd: webRoot, stdio: 'inherit' });
    if (status !== 0) process.exit(signal ? 1 : status ?? 1);
  }
}
