import assert from 'node:assert/strict';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { execFileSync } from 'node:child_process';
import test from 'node:test';

test('the cache is saved after the start, older versions go and the variable stays out of children', () => {
  const home = fs.mkdtempSync(path.join(os.tmpdir(), 'core-cache-'));
  try {
    const root = path.join(home, '.cache', 'openchamber', 'v8-compile-cache', 'opencode');
    fs.mkdirSync(path.join(root, '1.0.0'), { recursive: true });
    fs.writeFileSync(path.join(home, 'probe.mjs'), 'export const value = 42;');
    const script = `
      const { enableCoreCompileCache } = await import(${JSON.stringify(new URL('./compile-cache.mjs', import.meta.url).href)});
      const settle = enableCoreCompileCache('2.0.0', { delayMs: 0 });
      await import(${JSON.stringify(path.join(home, 'probe.mjs'))});
      settle();
      await new Promise((resolve) => setTimeout(resolve, 200));
      console.log(process.env.NODE_COMPILE_CACHE ?? 'none');`;
    const env = { HOME: home, USERPROFILE: home, PATH: process.env.PATH, ...(process.platform === 'win32' && { LOCALAPPDATA: path.join(home, '.cache') }) };
    assert.equal(execFileSync(process.execPath, ['--input-type=module', '-e', script], { env, encoding: 'utf8' }).trim(), 'none');
    assert.deepEqual(fs.readdirSync(root), ['2.0.0']);
    assert.ok(fs.readdirSync(path.join(root, '2.0.0'), { recursive: true }).length > 1);
  } finally {
    fs.rmSync(home, { recursive: true, force: true });
  }
});
