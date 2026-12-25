import { spawnSync } from 'node:child_process';
import { createHash } from 'node:crypto';
import fs from 'node:fs';
import { createRequire } from 'node:module';
import path from 'node:path';

const digest = (text) => createHash('sha256').update(text).digest('hex');
const maxBuffer = 16 * 1024 * 1024;

// Lives with the installed dependencies, so removing a worktree removes it too.
// A reader always sees a complete successful generation. Each compiler works
// in a sibling directory so relative paths in its build info stay valid.
export function gateCache(root) {
  if (process.platform === 'win32' || process.env.CI || process.env.GITHUB_ACTIONS) return null;
  try {
    const dir = path.join(fs.realpathSync(path.join(root, 'node_modules')), '.cache/oc-gate');
    fs.mkdirSync(dir, { recursive: true, mode: 0o700 });
    const stat = fs.lstatSync(dir);
    if (!stat.isDirectory() || stat.uid !== process.getuid() || (stat.mode & 0o077)) return null;
    return dir;
  } catch {
    return null;
  }
}

function read(dir, name, key) {
  try {
    const file = path.join(dir, name);
    if (fs.statSync(file).size > maxBuffer) return;
    const { checksum, data } = JSON.parse(fs.readFileSync(file, 'utf8'));
    if (digest(key + data) === checksum) return data;
  } catch {
    // Missing, unreadable and truncated entries are misses.
  }
}

function publish(dir, name, key, data) {
  const scratch = fs.mkdtempSync(path.join(dir, 'write-'));
  try {
    const file = path.join(scratch, name);
    const payload = JSON.stringify({ checksum: digest(key + data), data });
    if (Buffer.byteLength(payload) > maxBuffer) return;
    fs.writeFileSync(file, payload);
    fs.renameSync(file, path.join(dir, name));
  } finally {
    fs.rmSync(scratch, { recursive: true, force: true });
  }
}

function identity(file) {
  const stat = fs.statSync(file, { bigint: true });
  return `${file}:${stat.dev}:${stat.ino}:${stat.size}:${stat.ctimeNs}`;
}

export function checkServerIncrementally(dir, root, compiler, config) {
  let scratch;
  let result;
  try {
    const require = createRequire(compiler);
    const platform = require.resolve(`@typescript/typescript-${process.platform}-${process.arch}/package.json`);
    const key = digest([compiler, path.join(path.dirname(platform), 'lib/tsc'), config, import.meta.filename]
      .map(identity).join('\n'));
    scratch = fs.mkdtempSync(path.join(dir, 'types-'));
    const info = path.join(scratch, 'server.tsbuildinfo');
    const previous = read(dir, 'server.json', key);
    if (previous) fs.writeFileSync(info, previous);
    result = spawnSync(process.execPath, [compiler, '-p', config, '--incremental', '--tsBuildInfoFile', info],
      { cwd: root, stdio: ['ignore', 'pipe', 'pipe'], maxBuffer });
    if (result.status === 0) {
      process.stdout.write(result.stdout);
      process.stderr.write(result.stderr);
      if (fs.existsSync(info)) publish(dir, 'server.json', key, fs.readFileSync(info, 'utf8'));
    }
  } catch {
    // A read-only cache, unsupported compiler or bad seed cannot block tsc.
  } finally {
    if (scratch) {
      try { fs.rmSync(scratch, { recursive: true, force: true }); } catch { /* temporary storage disappeared */ }
    }
  }
  if (result?.signal) return 1;
  if (result?.status === 0) return 0;
  // Anything but ordinary diagnostics goes to a run without build info.
  if (!/^\S.*\(\d+,\d+\): error TS\d+: /m.test(result?.stdout?.toString() ?? '')) return null;
  process.stdout.write(result.stdout);
  process.stderr.write(result.stderr);
  return result.status;
}

// These two configs use file-local rules. Ask oxlint itself which files the
// current ignore rules select. Only silent files can skip the next invocation:
// recheck warnings so locations, messages and removals always come from oxlint.
function lintKey(root, cwd, bun, config) {
  const modules = path.join(root, 'node_modules');
  const oxlint = fs.realpathSync(path.join(modules, 'oxlint'));
  const plugins = path.join(root, 'tools/oxlint');
  const installed = path.join(oxlint, '../@oxlint');
  const bindings = fs.readdirSync(installed).filter((name) => name.startsWith('binding-'))
    .flatMap((name) => fs.readdirSync(path.join(installed, name)).filter((file) => file.endsWith('.node')).map((file) => path.join(installed, name, file)));
  if (!bindings.length) throw new Error('Unknown linter binary');
  if (fs.existsSync(path.join(cwd, 'node_modules/.bin/oxlint'))) throw new Error('Workspace linter override');
  const files = [bun, process.execPath, import.meta.filename, config, ...bindings, path.join(root, 'bun.lock'),
    path.join(cwd, 'package.json'), path.join(oxlint, 'package.json'),
    path.join(root, 'package.json'), path.join(modules, '.bin/oxlint'), path.join(modules, '@oxlint/plugins/index.cjs'),
    path.join(modules, '@oxlint/plugins/index.js'), path.join(modules, '@oxlint/plugins/package.json')];
  for (const folder of [plugins, path.join(oxlint, 'dist')]) {
    for (const entry of fs.readdirSync(folder, { recursive: true, withFileTypes: true })) {
      if (entry.isFile()) files.push(path.join(entry.parentPath, entry.name));
    }
  }
  return digest(files.map(identity).join('\n'));
}

export function lintIncrementally(dir, root, cwd, bun, config, targets, name) {
  const args = ['x', 'oxlint', '-c', config, '--report-unused-disable-directives'];
  const run = (extra) => spawnSync(bun, [...args, ...extra], { cwd, encoding: 'utf8', maxBuffer });
  try {
    const key = lintKey(root, cwd, bun, config);
    const selection = run(['--debug=files', ...targets]);
    if (selection.status !== 0 || selection.stderr || !selection.stdout.trim()) return null;
    const files = selection.stdout.replace(/\n$/, '').split('\n');
    if (files.some((file) => !/^(?:src|server|bin)\/[^\r\n]+$/.test(file))) return null;
    const stamp = (file) => identity(path.resolve(cwd, file));
    const clean = new Set(JSON.parse(read(dir, name, key) ?? '[]'));
    const snapshot = new Map(files.map((file) => [file, stamp(file)]));
    const changed = files.filter((file) => !clean.has(snapshot.get(file)));
    if (!changed.length) return 0;
    const partial = changed.length < files.length && Buffer.byteLength(changed.join(' ')) < 96 * 1024;
    const result = run(['-f', 'agent', ...(partial ? changed : targets)]);
    if (result.signal) return 1;
    if (result.status !== 0 && partial) {
      // The rules read one file at a time, so the changed files hold every error.
      const report = run(changed);
      if (report.signal || report.status === 1) {
        process.stdout.write(report.stdout);
        process.stderr.write(report.stderr);
        return 1;
      }
    }
    if (result.status !== 0 || result.stderr) return null;
    const warnings = new Set();
    for (const line of result.stdout.split('\n').filter(Boolean)) {
      const file = /^(.+?):\d+:\d+: warning /.exec(line)?.[1];
      if (!file || !snapshot.has(file)) return null;
      warnings.add(file);
    }
    for (const file of warnings) snapshot.delete(file);
    if (key !== lintKey(root, cwd, bun, config)) return null;
    for (const [file, before] of snapshot) if (stamp(file) !== before) return null;
    publish(dir, name, key, JSON.stringify([...snapshot.values()]));
    const output = name === 'ui.json' ? result.stdout.replace(/^(?=.)/gm, '@openchamber/ui lint: ') : result.stdout;
    process.stdout.write(output);
    return 0;
  } catch {
    return null;
  }
}
