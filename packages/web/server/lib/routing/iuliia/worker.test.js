import { EventEmitter } from 'node:events';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { afterEach, describe, expect, it, vi } from 'vitest';

import { createSafetyModelClient } from './worker-client.js';

const action = { type: 'bash', metadata: { command: 'ls' } };
const score = { score: 0.1, kind: 'read_only', hold: false, tokens: 3, version: 'test' };

const standInWorker = () => {
  const worker = Object.assign(new EventEmitter(), {
    connected: true,
    sent: [],
    stderr: new EventEmitter(),
    send(message, done) { worker.sent.push(message); done?.(null); },
    disconnect() { worker.connected = false; },
  });
  return worker;
};

describe('the client of the safety model process', () => {
  afterEach(() => vi.useRealTimers());

  it('starts the process on the first action and gives each action its own answer', async () => {
    const workers = [];
    const client = createSafetyModelClient({ modelDir: '/model', forkWorker: () => { workers.push(standInWorker()); return workers.at(-1); }, now: () => 1000 });
    const first = client.judge(action);
    const second = client.judge({ type: 'webfetch', metadata: { url: 'https://example.com' } });
    expect(workers).toHaveLength(1);
    const [one, two] = workers[0].sent;
    expect(one).toMatchObject({ modelDir: '/model', deadline: 5000, action });
    workers[0].emit('message', { requestId: two.requestId, ok: true, result: { ...score, kind: 'external_side_effect' } });
    workers[0].emit('message', { requestId: one.requestId, ok: true, result: score });
    expect(await first).toEqual(score);
    expect((await second).kind).toBe('external_side_effect');
    client.close();
  });

  it('gives up on an action the process does not answer in time and ignores a late or malformed answer', async () => {
    vi.useFakeTimers();
    const worker = standInWorker();
    const client = createSafetyModelClient({ modelDir: '/model', forkWorker: () => worker, requestTimeoutMs: 4000 });
    const late = client.judge(action);
    const refused = expect(late).rejects.toThrow('did not answer in time');
    await vi.advanceTimersByTimeAsync(4000);
    await refused;
    worker.emit('message', { requestId: worker.sent[0].requestId, ok: true, result: score });
    worker.emit('message', { requestId: 7 });
    const failed = client.judge(action);
    worker.emit('message', { requestId: worker.sent[1].requestId, ok: false, error: 'model files are missing' });
    await expect(failed).rejects.toThrow('model files are missing');
    client.close();
  });

  it('fails the waiting actions when the process dies, with its last words, and starts a new one for the next action', async () => {
    const workers = [];
    const client = createSafetyModelClient({ modelDir: '/model', forkWorker: () => { workers.push(standInWorker()); return workers.at(-1); } });
    const waiting = client.judge(action);
    workers[0].stderr.emit('data', 'Error: cannot load onnxruntime\n');
    workers[0].emit('disconnect');
    await expect(waiting).rejects.toThrow('lost its channel: Error: cannot load onnxruntime');
    const next = client.judge(action);
    expect(workers).toHaveLength(2);
    workers[0].emit('close', 1, null);
    workers[1].emit('message', { requestId: workers[1].sent[0].requestId, ok: true, result: score });
    expect(await next).toEqual(score);
    client.close();
  });

  it('lets the process go after it sat idle, and not while an action waits', async () => {
    vi.useFakeTimers();
    const workers = [];
    const client = createSafetyModelClient({ modelDir: '/model', idleTtlMs: 1000, requestTimeoutMs: 60_000, forkWorker: () => { workers.push(standInWorker()); return workers.at(-1); } });
    const waiting = client.judge(action);
    await vi.advanceTimersByTimeAsync(5000);
    expect(workers[0].connected).toBe(true);
    workers[0].emit('message', { requestId: workers[0].sent[0].requestId, ok: true, result: score });
    await waiting;
    await vi.advanceTimersByTimeAsync(1000);
    expect(workers[0].connected).toBe(false);
    void client.judge(action).catch(() => undefined);
    expect(workers).toHaveLength(2);
    client.close();
  });
});

describe('the safety model process itself', () => {
  it('answers an action with an error when the model files or the runtime beside them are not there, and stays up for the next one', async () => {
    const empty = fs.mkdtempSync(path.join(os.tmpdir(), 'oc-safety-model-'));
    const client = createSafetyModelClient({ modelDir: empty, requestTimeoutMs: 20_000 });
    try {
      await expect(client.judge(action)).rejects.toThrow('manifest.json');
      await expect(client.judge(action)).rejects.toThrow('manifest.json');
      fs.writeFileSync(path.join(empty, 'manifest.json'), JSON.stringify({ version: 'test', threshold: 0.5 }));
      await expect(client.judge(action)).rejects.toThrow(path.join(empty, 'runtime', 'node_modules', 'onnxruntime-node'));
    } finally {
      client.close();
      fs.rmSync(empty, { recursive: true, force: true });
    }
  }, 30_000);

  it('refuses an action that waited past its deadline without loading anything', async () => {
    const client = createSafetyModelClient({ modelDir: '/nowhere', requestTimeoutMs: 20_000, now: () => 0 });
    try {
      await expect(client.judge(action)).rejects.toThrow('waited past its deadline');
    } finally {
      client.close();
    }
  }, 30_000);
});
