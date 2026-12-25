// The gate's lint step: every workspace's own lint script, with the UI package
// linted incrementally when its script is the exact command we can reproduce.
import { spawn, spawnSync } from 'node:child_process';
import { readFileSync } from 'node:fs';
import path from 'node:path';

import { resolveBunExecutable } from './bun-executable.mjs';
import { gateCache, lintIncrementally } from './fast-gate.mjs';

const root = path.resolve(import.meta.dirname, '../..');
const ui = path.join(root, 'packages/ui');
const bun = resolveBunExecutable();

function canSplitLint() {
  const manifest = (dir) => JSON.parse(readFileSync(path.join(dir, 'package.json'), 'utf8'));
  // Only split the exact scripts we can reproduce. Bun still discovers all
  // other workspaces, including ones added after this optimization.
  try {
    const scripts = manifest(root).scripts;
    const pkg = manifest(ui);
    return scripts.lint === "bun run --filter '*' lint" && !scripts.prelint && !scripts.postlint
      && pkg.name === '@openchamber/ui' && !pkg.scripts.prelint && !pkg.scripts.postlint
      && pkg.scripts.lint === 'oxlint -c ../../oxlint.config.ts --report-unused-disable-directives src';
  } catch {
    return false;
  }
}

const run = (args) => {
  const result = spawnSync(bun, args, { cwd: root, stdio: 'inherit', windowsHide: true });
  if (result.error) console.error(result.error.message);
  return result.status === 0;
};

async function lint() {
  const cache = gateCache(root);
  if (!cache || !canSplitLint()) return run(['run', 'lint']);
  const rest = spawn(bun, ['run', '--filter', '*', '--filter', '!@openchamber/ui', 'lint'], { cwd: root, stdio: 'inherit' });
  const finished = new Promise((resolve) => {
    rest.once('error', (error) => { console.error(error.message); resolve(false); });
    rest.once('exit', (code) => resolve(code === 0));
  });
  const status = lintIncrementally(cache, root, ui, bun, path.join(root, 'oxlint.config.ts'), ['src'], 'ui.json');
  const passed = status === null ? run(['run', '--cwd', ui, 'lint']) : status === 0;
  return await finished && passed;
}

process.exitCode = await lint() ? 0 : 1;
