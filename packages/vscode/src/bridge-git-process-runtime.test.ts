import assert from 'node:assert/strict';
import { test } from 'node:test';
import fs from 'node:fs/promises';
import os from 'node:os';
import path from 'node:path';
import { execGit, stopGitProcesses } from './bridge-git-process-runtime';

const alive = (pid: number) => {
  try { process.kill(pid, 0); return true; } catch { return false; }
};

const readPids = async (marker: string) => (await fs.readFile(marker, 'utf8').catch(() => ''))
  .trim().split('\n').filter(Boolean).map(Number);

const waitForPids = async (marker: string, count: number) => {
  for (let attempt = 0; attempt < 200; attempt++) {
    const pids = await readPids(marker);
    if (pids.length === count) return pids;
    await new Promise((resolve) => setTimeout(resolve, 10));
  }
  throw new Error('Fixture processes did not start');
};

// Windows keeps a killed process's working directory busy until it has fully exited. Bun ignores
// the `maxRetries` option of `fs.rm`, so the retry is spelled out.
const removeWhenReleased = async (directory: string) => {
  for (let attempt = 0; ; attempt++) {
    try {
      await fs.rm(directory, { recursive: true, force: true });
      return;
    } catch (error) {
      if (attempt >= 50 || !(error instanceof Error && 'code' in error && error.code === 'EBUSY')) throw error;
      await new Promise((resolve) => setTimeout(resolve, 100));
    }
  }
};

const holdingCommand = (marker: string) => `
  process.on('SIGTERM', () => {});
  require('node:fs').appendFileSync(${JSON.stringify(marker)}, process.pid + '\\n');
  setInterval(() => {}, 1000);
`;

test('a Git process terminated by a signal is never reported as successful', { skip: process.platform === 'win32' }, async () => {
  const cwd = await fs.mkdtemp(path.join(os.tmpdir(), 'oc-vscode-git-'));
  try {
    const result = await execGit(['-c', 'alias.oc-interrupt=!kill -TERM "$PPID"', 'oc-interrupt'], cwd, { local: true });
    assert.equal(result.stderr, 'Git terminated by SIGTERM');
    assert.notEqual(result.exitCode, 0);
  } finally {
    await fs.rm(cwd, { recursive: true, force: true });
  }
});

// Twelve processes, a 1.5 s deadline and a tree kill each take about 4.5 s on Windows, too close to
// Bun's 5 s default under a parallel run.
test('repeated read deadlines and a cancel terminate the processes, not just the waiters', { timeout: 30_000 }, async () => {
  const cwd = await fs.mkdtemp(path.join(os.tmpdir(), 'oc-vscode-deadlines-'));
  const marker = path.join(cwd, 'pids');
  try {
    const cancel = new AbortController();
    const cancelled = execGit(['-e', holdingCommand(marker)], cwd, { binary: process.execPath, signal: cancel.signal, timeoutMs: 5000 });
    const [held] = await waitForPids(marker, 1);
    cancel.abort();
    assert.ok((await cancelled).stderr.includes('cancelled'));
    assert.equal(alive(held), false);
    await fs.rm(marker);
    const requests = Array.from({ length: 12 }, () => execGit(['-e', holdingCommand(marker)], cwd, {
      binary: process.execPath, timeoutMs: 1500,
    }));
    const pids = await waitForPids(marker, 12);
    assert.ok(pids.every(alive), 'all twelve commands must actually run');
    const results = await Promise.all(requests);
    assert.ok(results.every((result) => result.exitCode !== 0 && result.stderr.includes('timed out')));
    assert.deepEqual(pids.filter(alive), []);
  } finally {
    for (const pid of await readPids(marker)) if (alive(pid)) process.kill(pid, 'SIGKILL');
    await removeWhenReleased(cwd);
  }
});

test('a read deadline counts the SSH agent lookup and starts no Git after it', { skip: process.platform === 'win32' }, async () => {
  const cwd = await fs.mkdtemp(path.join(os.tmpdir(), 'oc-vscode-slow-setup-'));
  const marker = path.join(cwd, 'pids');
  const saved = { PATH: process.env.PATH, HOME: process.env.HOME, SSH_AUTH_SOCK: process.env.SSH_AUTH_SOCK };
  try {
    await fs.mkdir(path.join(cwd, 'bin'));
    await fs.writeFile(path.join(cwd, 'bin/gpgconf'), '#!/bin/sh\nsleep 0.8\n', { mode: 0o755 });
    Object.assign(process.env, { PATH: `${path.join(cwd, 'bin')}:${process.env.PATH}`, HOME: cwd });
    delete process.env.SSH_AUTH_SOCK;
    const late = await execGit(['-e', holdingCommand(marker)], cwd, { binary: process.execPath, timeoutMs: 100 });
    assert.ok(late.exitCode !== 0 && late.stderr.includes('timed out'));
    assert.deepEqual(await readPids(marker), []);
    const started = Date.now();
    const waiting = `require('node:fs').appendFileSync(${JSON.stringify(marker)}, process.pid + '\\n'); setInterval(() => {}, 1000);`;
    const inTime = await execGit(['-e', waiting], cwd, { binary: process.execPath, timeoutMs: 1500 });
    assert.ok(inTime.exitCode !== 0 && inTime.stderr.includes('timed out'));
    assert.equal((await readPids(marker)).length, 1);
    assert.ok(Date.now() - started < 2000, 'the child gets only the time the lookup left');
  } finally {
    for (const [name, value] of Object.entries(saved)) if (value === undefined) delete process.env[name]; else process.env[name] = value;
    for (const pid of await readPids(marker)) if (alive(pid)) process.kill(pid, 'SIGKILL');
    await removeWhenReleased(cwd);
  }
});

test('decodes a character whose bytes arrive in two reads', async () => {
  const result = await execGit(['-e', 'process.stdout.write(Buffer.from([0xc3])); setTimeout(() => process.stdout.write(Buffer.from([0xa9])), 100);'], os.tmpdir(), {
    binary: process.execPath, timeoutMs: 3000,
  });
  assert.equal(result.stdout, 'é');
});

test('drains verbose stderr and sends EOF to non-interactive command stdin', async () => {
  const result = await execGit(['-e', `
    const fs = require('node:fs');
    for (let i = 0; i < 32; i++) fs.writeSync(2, Buffer.alloc(65536, 'x'));
    process.stdin.on('end', () => process.stdout.write('eof'));
    process.stdin.resume();
  `], os.tmpdir(), { binary: process.execPath, timeoutMs: 3000 });
  assert.equal(result.exitCode, 0);
  assert.equal(result.stdout, 'eof');
  assert.equal(result.stderr.length, 2 * 1024 * 1024);
});

test('sends NUL-delimited Unicode input and closes stdin', async () => {
  const input = '.ігнор.ts\0.line\nignored.ts\0 space.ts \0';
  const result = await execGit(['-e', 'process.stdin.pipe(process.stdout)'], os.tmpdir(), {
    binary: process.execPath, timeoutMs: 3000, input,
  });
  assert.equal(result.exitCode, 0);
  assert.equal(result.stdout, input);
});

test('deactivation terminates outstanding Git work and rejects new launches', async () => {
  const cwd = await fs.mkdtemp(path.join(os.tmpdir(), 'oc-vscode-stop-'));
  const marker = path.join(cwd, 'pids');
  try {
    const pending = execGit(['-e', holdingCommand(marker)], cwd, { binary: process.execPath });
    const pids = await waitForPids(marker, 1);
    await stopGitProcesses();
    assert.notEqual((await pending).exitCode, 0);
    assert.deepEqual(pids.filter(alive), []);
    const after = await execGit(['-e', holdingCommand(marker)], cwd, { binary: process.execPath });
    assert.notEqual(after.exitCode, 0);
    assert.equal((await readPids(marker)).length, 1);
  } finally {
    for (const pid of await readPids(marker)) if (alive(pid)) process.kill(pid, 'SIGKILL');
    await fs.rm(cwd, { recursive: true, force: true });
  }
});
