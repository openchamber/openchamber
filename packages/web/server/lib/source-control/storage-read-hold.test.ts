import { spawn } from 'node:child_process';
import { once } from 'node:events';
import { expect, it } from 'vitest';
import { connectStorageFixture, READ_HOLD_STDIO, startStorageFixturePair } from './storage-read-hold.test-support.js';

function fixture(source: string) {
  return spawn(process.execPath, ['-e', source], { stdio: READ_HOLD_STDIO });
}

it('stops a live process when it never sends ready before the startup deadline', async () => {
  const child = fixture("process.on('message', () => {})");
  const deadline = new AbortController();
  const connected = connectStorageFixture(child, deadline.signal);
  await once(child, 'spawn');
  deadline.abort();
  await expect(connected).rejects.toThrow('Storage fixture startup timed out');
  expect(child.signalCode).toBe('SIGKILL');
});

it('stops the ready peer when the other fixture exits before ready', async () => {
  const peer = fixture("process.on('message', () => {}); process.send({ event: 'ready' })");
  const failed = fixture('process.exit(23)');
  await expect(startStorageFixturePair(connectStorageFixture(peer), connectStorageFixture(failed)))
    .rejects.toThrow('Storage fixture exited (23)');
  expect(peer.signalCode).toBe('SIGKILL');
});
