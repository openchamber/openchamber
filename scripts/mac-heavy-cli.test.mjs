import assert from 'node:assert/strict';
import { spawn } from 'node:child_process';
import { once } from 'node:events';
import { mkdtempSync, readdirSync, rmSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import test from 'node:test';
import { tryMacLock } from './lib/mac-check-coordination.mjs';

// Isolate Darwin's per-user temp directory without adding a production override.
// Even if a command skips the lock, it must fail before starting a real workload.
const preload = `data:text/javascript,${encodeURIComponent(`
  import cp from 'node:child_process';
  import { syncBuiltinESMExports } from 'node:module';
  cp.execFileSync = (file) => {
    if (file === '/usr/bin/getconf') return process.env.HOME;
    throw Error('Unexpected command: ' + file);
  };
  syncBuiltinESMExports();
  globalThis.fetch = () => { throw Error('Unexpected network request'); };
`)}`;

test('a running fast check blocks stand preparation and captures but leaves listing available', {
  skip: process.platform !== 'darwin',
}, async (t) => {
  const root = mkdtempSync(join(tmpdir(), 'oc-heavy-cli-'));
  const directory = join(root, 'oc-checks');
  const gate = tryMacLock(directory, 'gate');
  t.after(() => {
    gate.release();
    rmSync(root, { recursive: true, force: true });
  });
  const missing = join(root, 'missing');
  const verify = ['scripts/verify/run.mjs', '--out', join(root, 'output')];
  const run = async (args, onWait) => {
    const child = spawn(process.execPath, ['--import', preload, ...args], {
      cwd: join(import.meta.dirname, '..'),
      env: { PATH: process.env.PATH, HOME: root, TMPDIR: root, OPENCODE_BINARY: '/usr/bin/false' },
      stdio: ['ignore', 'ignore', 'pipe'], timeout: 10_000, killSignal: 'SIGKILL',
    });
    let stderr = '';
    let waited = false;
    child.stderr.on('data', (chunk) => {
      stderr += chunk;
      if (!waited && /Waiting for .*fast check/.test(stderr)) {
        waited = true;
        if (onWait) onWait(child);
        else child.kill('SIGTERM');
      }
    });
    const [code, signal] = await once(child, 'close');
    assert.equal(waited, Boolean(onWait), stderr);
    return { code, signal, stderr };
  };
  assert.equal((await run([...verify, '--list'])).code, 0);
  for (const args of [[...verify, '--attach', missing], ['tools/react-lab/lab.mjs', 'app', '--out', root, '--keep']]) {
    const result = await run(args, child => child.kill('SIGTERM'));
    assert.equal(result.signal, 'SIGTERM', result.stderr);
    assert.deepEqual(readdirSync(root), ['oc-checks']);
  }
  const capture = await run(['scripts/profile-idle.mjs', '--chrome', missing], () => gate.release());
  assert.match(capture.stderr, /Chrome executable not found/);
  assert.deepEqual(readdirSync(directory), ['gate']);
});
