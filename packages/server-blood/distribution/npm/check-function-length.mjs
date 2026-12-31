import assert from 'node:assert/strict';
import { globSync } from 'node:fs';
import { join, resolve } from 'node:path';
import { fileURLToPath, pathToFileURL } from 'node:url';

const reference = resolve(process.argv[2]);
const installed = fileURLToPath(new URL('./build/server/', import.meta.resolve('@openchamber/web/package.json')));
const importRunsProgram = /^lib\/git\/(?:(?:repository-)?credential-helper|ssh-wrapper)(?:-runtime)?\.js$/;
const paths = new Set(globSync('**/*.js', { cwd: reference }));
const wrong = [];
let compared = 0;
process.exitCode = 1;
for (const path of globSync('**/*.js', { cwd: installed }).sort()) {
  if (!paths.has(path) || importRunsProgram.test(path)) continue;
  const [expected, actual] = await Promise.all([reference, installed].map(root =>
    import(pathToFileURL(join(root, path))).catch(error => ({ error }))));
  if (expected.error) continue;
  if (actual.error) {
    wrong.push(`${path}: ${actual.error.message}`);
    continue;
  }
  for (const [name, value] of Object.entries(actual)) {
    if (!(value instanceof Function && expected[name] instanceof Function)) continue;
    compared++;
    if (value.length !== expected[name].length) wrong.push(`${path} ${name}: ${value.length}, npm has ${expected[name].length}`);
  }
}
assert(compared > 0);
assert.deepEqual(wrong, []);
console.log(`Function.length: ${compared} exports match npm`);
process.exit(0);
