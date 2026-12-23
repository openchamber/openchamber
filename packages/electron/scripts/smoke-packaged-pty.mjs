import assert from 'node:assert/strict';
import fs from 'node:fs';
import http from 'node:http';
import { createRequire } from 'node:module';
import path from 'node:path';
import { setTimeout as wait } from 'node:timers/promises';
import { pathToFileURL } from 'node:url';
import { once } from 'node:events';
import { Worker } from 'node:worker_threads';

const [resources, arch] = process.argv.slice(2);
assert.equal(process.platform, 'win32');
assert.equal(process.arch, arch);
assert.ok(process.versions.electron);
const terminal = path.resolve(resources, 'app.asar/node_modules/@openchamber/web/build/server/lib/terminal');
const { createTerminalRuntime } = await import(pathToFileURL(path.join(terminal, 'runtime.js')));
const runtime = createTerminalRuntime({
  app: { get() {}, post() {}, delete() {} }, server: http.createServer(), fs, path,
  buildAugmentedPath: () => process.env.PATH, searchPathFor: () => process.env.ComSpec,
  isExecutable: fs.existsSync, TERMINAL_INPUT_WS_HEARTBEAT_INTERVAL_MS: 10000,
});
try {
  const id = await runtime.createSession({
    cwd: process.cwd(), shell: 'cmd', mode: 'command', command: 'echo LAST&exit /b 37',
  });
  const deadline = Date.now() + 15000;
  while (runtime.readTerminal(id).status !== 'exited' && Date.now() < deadline) await wait(20);
  const result = runtime.readTerminal(id);
  assert.equal(result.exitCode, 37);
  assert.equal(result.text.trim(), 'LAST');
  const addons = Object.keys(createRequire(import.meta.url).cache).filter(file => file.endsWith('\\conpty.node'));
  assert.deepEqual(addons, [path.join(terminal, `conpty/win32-${arch}/conpty.node`)]);
  const worker = new Worker(`
    const { parentPort, workerData } = require('node:worker_threads');
    const pty = require(workerData).loadWindowsPty().spawn('cmd.exe', ['/d', '/c', 'echo READY & ping -n 2 127.0.0.1 >nul'], {});
    pty.onData(() => {
      parentPort.postMessage(pty.pid);
      Atomics.wait(new Int32Array(new SharedArrayBuffer(4)), 0, 0, 15000);
    });
  `, { eval: true, workerData: path.join(terminal, 'conpty/loader.cjs') });
  try {
    const [pid] = await once(worker, 'message', { signal: AbortSignal.timeout(10000) });
    assert.ok(pid > 0);
    const limit = Date.now() + 10000;
    while (Date.now() < limit) {
      try { process.kill(pid, 0); } catch { break; }
      await wait(20);
    }
    assert.throws(() => process.kill(pid, 0), { code: 'ESRCH' });
  } finally {
    await worker.terminate();
  }
  console.log(`Windows ${arch} terminal passed: ${addons[0]}`);
} finally {
  await runtime.shutdown();
}
