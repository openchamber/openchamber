import { spawn } from 'node:child_process';
import { once } from 'node:events';
import { mkdtempSync, readFileSync, realpathSync, rmSync, writeFileSync } from 'node:fs';
import { availableParallelism, tmpdir } from 'node:os';
import path from 'node:path';

import { resolveBunExecutable } from './lib/bun-executable.mjs';

export function workspaceCheckArgs({ env, parallelism, args }) {
  const overridden = args.some((arg) => arg === '--threads' || arg.startsWith('--threads='));
  const limit = env.OPENCHAMBER_FAST_GATE === '1' && parallelism > 6 && !overridden ? ['--threads', '6'] : [];
  return ['check', '-b', ...args, ...limit];
}

// Keep every reference edge in one build. Only roots with no incoming or
// outgoing project references can move to the independent build.
export function workspaceGroups(root) {
  try {
    const config = JSON.parse(readFileSync(root, 'utf8'));
    if (!Array.isArray(config.files) || config.files.length || 'extends' in config || 'include' in config) return null;
    const visited = new Set();
    const visiting = new Set();
    const connected = new Set();
    const visit = (parent, ref) => {
      const file = path.resolve(path.dirname(parent), ref.path);
      if (!file.endsWith('.json') || file === root || visiting.has(file) || realpathSync(file) !== file) {
        throw new Error('Ambiguous project reference');
      }
      if (parent !== root) {
        connected.add(parent);
        connected.add(file);
      }
      if (!visited.has(file)) {
        visiting.add(file);
        const project = JSON.parse(readFileSync(file, 'utf8'));
        for (const child of project.references ?? []) visit(file, child);
        visiting.delete(file);
        visited.add(file);
      }
      return { ...ref, path: file };
    };
    const roots = config.references.map((ref) => visit(root, ref));
    if (new Set(roots.map((ref) => ref.path)).size !== roots.length) return null;
    const linked = roots.filter((ref) => connected.has(ref.path));
    const independent = roots.filter((ref) => !connected.has(ref.path));
    return linked.length && independent.length ? [linked, independent] : null;
  } catch {
    // Let Bun diagnose an unreadable graph or handle config syntax beyond JSON.
    return null;
  }
}

async function check(bun, args) {
  const child = spawn(bun, args, { stdio: 'inherit', windowsHide: true });
  const forward = (signal) => child.kill(signal);
  const signals = ['SIGINT', 'SIGTERM', 'SIGHUP'];
  for (const signal of signals) process.on(signal, forward);
  try {
    return await once(child, 'exit');
  } finally {
    for (const name of signals) process.off(name, forward);
  }
}

async function runWorkspace(bun, args, groups, root) {
  if (!groups) {
    if (process.platform !== 'win32' && path.isAbsolute(bun) && process.execve) {
      process.execve(bun, [bun, ...args], process.env);
    }
    return check(bun, args);
  }
  const dir = mkdtempSync(path.join(tmpdir(), 'oc-workspace-'));
  try {
    let status = 0;
    for (const [index, references] of groups.entries()) {
      const file = path.join(dir, `group-${index}.json`);
      writeFileSync(file, JSON.stringify({ extends: root, files: [], references }));
      const [code, signal] = await check(bun, [...args, '-p', file]);
      if (signal) return [code, signal];
      status ||= code;
    }
    return [status, null];
  } finally {
    rmSync(dir, { recursive: true, force: true });
  }
}

if (import.meta.main) {
  const args = workspaceCheckArgs({
    env: process.env, parallelism: availableParallelism(), args: process.argv.slice(2),
  });
  const root = path.resolve('tsconfig.json');
  const split = process.env.OPENCHAMBER_FAST_GATE === '1' && process.argv.length === 2;
  const [code, signal] = await runWorkspace(resolveBunExecutable(), args, split ? workspaceGroups(root) : null, root);
  if (signal) process.kill(process.pid, signal);
  else process.exitCode = code;
}
