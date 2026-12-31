import assert from 'node:assert/strict';
import { test } from 'node:test';
import fs from 'node:fs/promises';
import path from 'node:path';
import os from 'node:os';
import { spawnManagedOpenCodeProcess } from './managed-opencode-process';
import { createManagedProcessRegistry } from './opencodeProcessRegistry';
import { linuxManagedProcessRecovery } from '../../host-shared/lib/opencode/linux-managed-process.js';

const alive = (pid: number) => {
  if (process.platform === 'linux' && linuxManagedProcessRecovery.readIdentity(pid)?.exited) return false;
  try { process.kill(pid, 0); return true; } catch { return false; }
};
const readLines = async (file: string) => (await fs.readFile(file, 'utf8').catch(() => '')).trim().split('\n').filter(Boolean);
const readPids = async (marker: string) => (await readLines(marker)).map(Number);
const until = async (check: () => boolean | Promise<boolean>, attempts = 100) => {
  for (let attempt = 0; attempt < attempts && !await check(); attempt++) {
    await new Promise((resolve) => setTimeout(resolve, 10));
  }
};

for (const mode of ['timeout', 'malformed', 'abort', 'ready', 'ready-stdio', 'exit-after-ready']) {
  const exitsAfterReady = mode === 'exit-after-ready';
  test(`managed ${mode} reaps parent and SIGTERM-resistant descendant`, { skip: process.platform === 'win32' && exitsAfterReady }, async () => {
    const cwd = await fs.mkdtemp(path.join(os.tmpdir(), 'oc-vscode-managed-'));
    const marker = path.join(cwd, 'pids');
    const signals = path.join(cwd, 'signals');
    const registry = path.join(cwd, 'registry');
    const handlers = exitsAfterReady
      ? `const log = (line) => require('node:fs').appendFileSync(${JSON.stringify(signals)}, line + '\\n'); process.on('SIGTERM', () => log('term')); process.on('SIGUSR2', () => log('usr2'));`
      : "process.on('SIGTERM', () => {});";
    const descendant = `${handlers} require('node:fs').appendFileSync(${JSON.stringify(marker)}, process.pid + '\\n'); process.stdout.write('ready'); setInterval(() => {}, 1000);`;
    let message = '';
    // OpenCode 2.x prints the line without the `opencode ` prefix.
    if (mode === 'malformed') message = 'server listening without URL\n';
    if (mode === 'ready' || exitsAfterReady) message = 'server listening on http://127.0.0.1:45678\n';
    // `serve --stdio`, used on Windows, prints only the URL as JSON.
    if (mode === 'ready-stdio') message = '{"url":"http://127.0.0.1:45678"}\n';
    // After the exit the descendant keeps the child's stderr open, as an MCP server with inherited stderr does.
    const script = `
      require('node:fs').appendFileSync(${JSON.stringify(marker)}, process.pid + '\\n');
      const child = require('node:child_process').spawn(process.execPath, ['-e', ${JSON.stringify(descendant)}], { stdio: ['ignore', 'pipe', ${exitsAfterReady ? "'inherit'" : "'ignore'"}] });
      child.stdout.once('data', () => process.stdout.write(${JSON.stringify(message)}, ${exitsAfterReady ? '() => process.exit(3)' : 'undefined'}));
      setInterval(() => {}, 1000);
    `;
    const controller = new AbortController();
    const server = await spawnManagedOpenCodeProcess(process.execPath, ['-e', script], {
      registry: createManagedProcessRegistry({ directory: registry }),
      cwd, env: process.env, port: 45678, timeoutMs: 1500,
      signal: controller.signal, sourceBinary: process.execPath, appBundleHint: '',
    });
    const result = server.ready.then(() => null, (error: Error) => error);
    try {
      await until(async () => (await readPids(marker)).length === 2, 150);
      const pids = await readPids(marker);
      assert.equal(pids.length, 2, 'both fixture processes must run');
      if (mode === 'abort' || mode === 'timeout') {
        assert.equal(server.url, null);
        const records = await fs.readdir(registry);
        assert.equal(records.length, 1, 'ownership must exist before readiness');
        const record = JSON.parse(await fs.readFile(path.join(registry, records[0]), 'utf8'));
        assert.match(record.launchId, /^[0-9a-f]{8}(?:-[0-9a-f]{4}){3}-[0-9a-f]{12}$/);
        assert.equal(records[0], `${record.pid}-${record.launchId}.json`);
        if (process.platform === 'darwin') assert.equal(record.darwinLease, true);
        else assert.equal(record.pid, pids[0]);
      }
      if (mode === 'abort') controller.abort();
      const error = await result;
      if (mode === 'ready' || mode === 'ready-stdio') {
        assert.equal(error, null);
        assert.equal(server.url, 'http://127.0.0.1:45678');
        await Promise.all([server.close(), server.close()]);
        assert.equal(await server.unexpectedExit, null);
      } else if (exitsAfterReady) {
        assert.equal(error, null);
        assert.deepEqual(await server.unexpectedExit, { code: 3 });
        assert.equal(server.exited, true);
        if (process.platform !== 'darwin') {
          process.kill(pids[1], 'SIGUSR2');
          await until(async () => (await readLines(signals)).includes('usr2'));
          assert.deepEqual(await readLines(signals), ['usr2'], 'nothing may signal the group before a stop or restart');
        }
        await server.close();
      } else {
        assert.ok(error);
      }
      await until(() => !pids.some(alive));
      assert.deepEqual(pids.filter(alive), []);
      const records = await fs.readdir(registry);
      if (process.platform === 'darwin') assert.equal(records.length, 1, 'detached cleanup is unverified');
      else assert.deepEqual(records, []);
    } finally {
      await server.close().catch(() => {});
      for (const pid of await readPids(marker)) if (alive(pid)) process.kill(pid, 'SIGKILL');
      await fs.rm(cwd, { recursive: true, force: true });
    }
  });
}
