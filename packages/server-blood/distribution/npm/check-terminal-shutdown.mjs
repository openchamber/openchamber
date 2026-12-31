import assert from 'node:assert/strict';
import { spawn } from 'node:child_process';
import { once } from 'node:events';
import { readFile } from 'node:fs/promises';
import { createRequire } from 'node:module';
import { join, resolve } from 'node:path';
import { pathToFileURL } from 'node:url';

const [consumer, reference] = process.argv.slice(2);
const require = createRequire(join(resolve(consumer), 'consumer.mjs'));
const file = 'lib/terminal/shutdown.js';
const installed = require.resolve(`@openchamber/web/server/${file}`);
async function exercise(source, force) {
  const { shutdownTerminalProcesses } = await import(pathToFileURL(source).href);
  const script = force ? 'trap "" HUP TERM; echo ready; while :; do :; done' :
    'trap "exit 0" HUP; sleep 60 & job=$!; echo ready; wait "$job"; while :; do :; done';
  const shell = spawn('/bin/sh', ['-c', script], { detached: true, stdio: ['ignore', 'pipe', 'ignore'] });
  const exit = once(shell, 'exit');
  const calls = [];
  try {
    await once(shell.stdout, 'data');
    const shellExecutable = (await readFile(`/proc/${shell.pid}/comm`, 'utf8')).trim();
    const processHandle = { pid: shell.pid, kill(signal) {
      assert.equal(this, processHandle);
      calls.push(signal);
      shell.kill(signal);
    } };
    await shutdownTerminalProcesses([{ process: processHandle, shellExecutable }], { limitMs: force ? 0 : 4000 });
    const result = await exit;
    assert.deepEqual(result, force ? [null, 'SIGKILL'] : [0, null]);
    assert.deepEqual(calls, ['SIGHUP']);
    return result;
  } finally {
    if (shell.exitCode === null && shell.signalCode === null && shell.pid) {
      process.kill(-shell.pid, 'SIGKILL');
      await exit;
    }
  }
}
for (const force of [false, true]) {
  assert.deepEqual(await exercise(installed, force), await exercise(resolve(reference, file), force));
}
console.log('Real terminal jobs stop before their shell; deadline forces the detached group to exit');
