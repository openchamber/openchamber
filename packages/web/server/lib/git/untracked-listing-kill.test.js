import { EventEmitter } from 'node:events';
import childProcess, { execFileSync } from 'node:child_process';
import fs from 'node:fs';
import { syncBuiltinESMExports } from 'node:module';
import os from 'node:os';
import path from 'node:path';
import { PassThrough } from 'node:stream';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { GitProcessHost } from '../git-process/index.js';
import { getStatus } from './service.js';

const startGit = GitProcessHost.prototype.spawn;

const STALL_MS = 60_000;
const OVER_LIMIT = Array.from({ length: 1001 }, (_, index) => `untracked/${index}\0`).join('');

const onPlatform = (platform, run) => {
  const original = Object.getOwnPropertyDescriptor(process, 'platform');
  Object.defineProperty(process, 'platform', { ...original, value: platform });
  try {
    run();
  } finally {
    Object.defineProperty(process, 'platform', original);
  }
};

const createChild = (state = {}) => Object.assign(new EventEmitter(), {
  pid: 4242,
  exitCode: null,
  signalCode: null,
  stdout: new PassThrough(),
  kill: vi.fn(() => true),
}, state);

describe('untracked listing process cleanup', () => {
  let repo;
  let child;
  let started;
  let taskkills;

  beforeEach(() => {
    repo = fs.mkdtempSync(path.join(os.tmpdir(), 'openchamber-untracked-kill-'));
    execFileSync('git', ['init', '--quiet'], { cwd: repo });
    fs.mkdirSync(path.join(repo, 'untracked'));
    fs.writeFileSync(path.join(repo, 'untracked', 'one.txt'), 'one\n');
    taskkills = [];
    const spawn = childProcess.spawn;
    vi.spyOn(childProcess, 'spawn').mockImplementation((command, args, options) => {
      if (command !== 'taskkill') return spawn(command, args, options);
      taskkills.push(args);
      return new EventEmitter();
    });
    syncBuiltinESMExports();
  });

  afterEach(() => {
    vi.useRealTimers();
    vi.restoreAllMocks();
    syncBuiltinESMExports();
    fs.rmSync(repo, { recursive: true, force: true });
  });

  const startListing = async (state) => {
    child = createChild(state);
    const listing = new Promise((resolve) => {
      vi.spyOn(GitProcessHost.prototype, 'spawn').mockImplementation(function spawn(file, args, options) {
        if (!args.includes('--others') || !args.includes('untracked/')) return startGit.call(this, file, args, options);
        vi.useFakeTimers({ toFake: ['setTimeout', 'clearTimeout'] });
        queueMicrotask(resolve);
        return child;
      });
    });
    started = getStatus(repo);
    await listing;
  };

  const emit = (platform, chunk) => onPlatform(platform, () => child.stdout.emit('data', Buffer.from(chunk)));

  for (const platform of ['win32', 'linux']) {
    const killCount = () => (platform === 'win32' ? taskkills.length : child.kill.mock.calls.length);

    it(`ends a running git once when the listing passes the limit (${platform})`, async () => {
      await startListing();

      emit(platform, OVER_LIMIT);
      emit(platform, 'untracked/late\0');
      expect(vi.getTimerCount()).toBe(0);
      onPlatform(platform, () => vi.advanceTimersByTime(STALL_MS * 2));

      expect(killCount()).toBe(1);
      vi.useRealTimers();
      expect((await started).files.map((file) => file.path)).toEqual(['untracked/']);
    });

    for (const [how, state] of [['exited', { exitCode: 0 }], ['been signalled', { signalCode: 'SIGKILL' }]]) {
      it(`leaves the process id alone once git has ${how} (${platform})`, async () => {
        await startListing(state);

        emit(platform, OVER_LIMIT);

        expect(killCount()).toBe(0);
        vi.useRealTimers();
        await started;
      });
    }

    it(`ends a running git that stops producing output (${platform})`, async () => {
      vi.spyOn(console, 'warn').mockImplementation(() => {});
      await startListing();

      emit(platform, 'untracked/one.txt\0');
      onPlatform(platform, () => vi.advanceTimersByTime(STALL_MS));
      vi.useRealTimers();

      expect(killCount()).toBe(1);
      expect((await started).files.map((file) => file.path)).toEqual(['untracked/']);
    });
  }
});
