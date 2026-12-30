import { spawn } from 'node:child_process';
import { once } from 'node:events';
import fs from 'node:fs';
import { createRequire } from 'node:module';
import os from 'node:os';
import path from 'node:path';
import { describe, expect, it, vi } from 'vitest';
import { findInotifyShortage, guardNativeWatcher } from './inotify.js';

const shortage = { missing: 'instances', limit: 128 };

const createNative = () => {
  const subscribe = vi.fn(async () => undefined);
  const unsubscribe = vi.fn(async () => undefined);
  return { subscribe, unsubscribe, binding: { subscribe, unsubscribe } };
};

describe('inotify guard', () => {
  it.runIf(process.platform === 'linux')('goes on without an answer when the check itself never ends', async () => {
    expect(await findInotifyShortage('linux', 200, 'setInterval(() => {}, 1000)')).toBeNull();
  });

  it('never enters the native watcher while no instance is free, and recovers once one is', async () => {
    const { subscribe, binding } = createNative();
    let missing = shortage;
    const find = vi.fn(async () => missing);
    guardNativeWatcher(binding, '/anchor', find);
    await expect(binding.subscribe('/project', () => {}, {})).rejects.toThrow('fs.inotify.max_user_instances is 128');
    expect(subscribe).not.toHaveBeenCalled();

    missing = null;
    await Promise.all([binding.subscribe('/project', () => {}, {}), binding.subscribe('/other', () => {}, {})]);
    expect(subscribe.mock.calls.map(([directory]) => directory)).toEqual(['/anchor', '/project', '/other']);
    const checks = find.mock.calls.length;
    await binding.subscribe('/third', () => {}, {});
    expect(find).toHaveBeenCalledTimes(checks);
  });

  it('checks again after the native watcher broke down', async () => {
    const { subscribe, binding } = createNative();
    let missing = null;
    guardNativeWatcher(binding, '/anchor', async () => missing);
    await binding.subscribe('/project', () => {}, {});
    missing = shortage;
    subscribe.mock.calls[0][1](new Error('Unable to poll'));
    await expect(binding.subscribe('/other', () => {}, {})).rejects.toThrow('all inotify instances');
  });

  it('lets go of its own watch before the process ends', async () => {
    const { subscribe, unsubscribe, binding } = createNative();
    const release = guardNativeWatcher(binding, '/anchor', async () => null);
    await release();
    expect(unsubscribe).toHaveBeenCalledWith(...subscribe.mock.calls[0]);
    await expect(binding.subscribe('/project', () => {}, {})).rejects.toThrow('closed');
  });

  it('starts no watch once the process is ending, even one that was waiting', async () => {
    const { subscribe, binding } = createNative();
    const answer = Promise.withResolvers();
    const release = guardNativeWatcher(binding, '/anchor', () => answer.promise);
    const waiting = expect(binding.subscribe('/project', () => {}, {})).rejects.toThrow('closed');
    const released = release();
    answer.resolve(null);
    await Promise.all([waiting, released]);
    expect(subscribe.mock.calls.map(([directory]) => directory)).toEqual(['/anchor']);
  });

  it.runIf(process.platform === 'linux')('finds a free instance', async () => {
    expect(await findInotifyShortage()).toBeNull();
  });

  // Running out of file handles stops the native watcher at the same place as running out of inotify
  // instances, and unlike those it can be limited to one process.
  it.runIf(process.platform === 'linux')('keeps the real native watcher from freezing the process', async () => {
    const require = createRequire(createRequire(import.meta.url).resolve('@parcel/watcher/package.json'));
    const musl = !process.report.getReport().header.glibcVersionRuntime;
    const binding = path.join(path.dirname(require.resolve(`@parcel/watcher-linux-${process.arch}-${musl ? 'musl' : 'glibc'}/package.json`)), 'watcher.node');
    const directory = fs.mkdtempSync(path.join(os.tmpdir(), 'inotify-guard-'));
    const child = spawn('/bin/sh', ['-c', 'ulimit -n 64; exec "$0" "$@"', process.execPath, '--input-type=module', '-e', `
      import fs from 'node:fs';
      import { createRequire } from 'node:module';
      const { guardOpenCodeWatcher } = await import(${JSON.stringify(new URL('./inotify.ts', import.meta.url).href)});
      const native = createRequire(import.meta.url)(${JSON.stringify(binding)});
      const taken = [];
      try { for (;;) taken.push(fs.openSync('/dev/null', 'r')); } catch {}
      guardOpenCodeWatcher(${JSON.stringify(binding)});
      const outcome = await native.subscribe(${JSON.stringify(directory)}, () => {}, { backend: 'inotify' }).then(() => 'subscribed', (error) => error.message);
      for (const file of taken) fs.closeSync(file);
      process.stdout.write(outcome);
    `], { stdio: ['ignore', 'pipe', 'inherit'] });
    let output = '';
    child.stdout.on('data', (chunk) => { output += chunk; });
    try {
      expect(await once(child, 'close', { signal: AbortSignal.timeout(10_000) })).toEqual([0, null]);
      expect(output).toBe('no free file handle is left to watch folders with');
    } finally {
      child.kill('SIGKILL');
      fs.rmSync(directory, { recursive: true, force: true });
    }
  }, 15_000);
});
