import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import fs from 'node:fs/promises';
import os from 'node:os';
import path from 'node:path';
import { execFileSync, spawn } from 'node:child_process';
import { once } from 'node:events';

import { createManagedProcessRegistry } from './managed-process-registry.js';
import { linuxManagedProcessRecovery } from './linux-managed-process.js';
import { managedLaunchFingerprint } from './managed-process-adoption.js';

// The registry takes its filesystem and child-process helpers as dependencies,
// so these tests inject fakes instead of mocking node builtins.
const readdirMock = vi.fn();
const readFileMock = vi.fn();
const rmMock = vi.fn();
const mkdirMock = vi.fn();
const writeFileMock = vi.fn();
const renameMock = vi.fn();

// `execFileImpl` is the swappable per-test implementation, called with the same
// (cmd, args, opts, cb) shape the callback-style `execFile` uses; the injected
// `execFileAsync` adapts it to the `{ stdout, stderr }` promise the module awaits.
const execFileImpl = vi.fn();

const registryDirectory = path.resolve('/test/managed-opencode');
const scopedEntry = (entry) => JSON.stringify({ ...entry, scope: registryDirectory });
const { registerManagedProcess, unregisterManagedProcess, reapOrphanedProcesses } = createManagedProcessRegistry({
  directory: registryDirectory,
  fs: {
    readdir: readdirMock,
    readFile: readFileMock,
    rm: rmMock,
    mkdir: mkdirMock,
    writeFile: writeFileMock,
    rename: renameMock,
  },
  execFileAsync: (cmd, args, opts) =>
    new Promise((resolve, reject) => {
      execFileImpl(cmd, args, opts, (err, stdout, stderr) =>
        err ? reject(err) : resolve({ stdout: stdout ?? '', stderr: stderr ?? '' }));
    }),
});

const ORIGINAL_PLATFORM = Object.getOwnPropertyDescriptor(process, 'platform');
const ORIGINAL_KILL = process.kill;
const killMock = vi.fn();

const setPlatform = (platform) => {
  Object.defineProperty(process, 'platform', { value: platform, configurable: true });
};

const restorePlatform = () => {
  if (ORIGINAL_PLATFORM) {
    Object.defineProperty(process, 'platform', ORIGINAL_PLATFORM);
  }
};

const installKillMock = () => {
  Object.defineProperty(process, 'kill', { value: killMock, configurable: true });
};

const restoreKill = () => {
  Object.defineProperty(process, 'kill', { value: ORIGINAL_KILL, configurable: true });
};

// Helper to make given pids look alive on signal-0 (returns true); any other
// pid throws ESRCH (dead). Non-zero signals always "succeed" so `killOrphan`'s
// signalTree is inert under test.
const killAliveFor = (alivePids) =>
  killMock.mockImplementation((pid, signal) => {
    if (signal === 0 || signal === undefined) {
      if (alivePids.includes(pid)) return true;
      const error = new Error('ESRCH');
      error.code = 'ESRCH';
      throw error;
    }
    return true;
  });

// Configure `execFileImpl` with a (cmd, args, opts, cb) dispatcher.
const execFileYields = (dispatch) =>
  execFileImpl.mockImplementation((cmd, args, opts, cb) => dispatch(cmd, args, opts, cb));

beforeEach(() => {
  readdirMock.mockReset();
  readFileMock.mockReset();
  rmMock.mockReset();
  mkdirMock.mockReset();
  writeFileMock.mockReset();
  renameMock.mockReset();
  execFileImpl.mockReset();
  execFileImpl.mockImplementation((_cmd, _args, _opts, cb) => cb(new Error('no process tool answers in this test')));
  killMock.mockReset();
  installKillMock();
});

afterEach(() => {
  restoreKill();
  restorePlatform();
});

describe('reapOrphanedProcesses', () => {
  it('leaves a foreign data directory alone and lets the owner reap after restart', async () => {
    setPlatform('darwin');
    const root = await fs.mkdtemp(path.join(os.tmpdir(), 'oc-registry-scope-'));
    const ownerDirectory = path.join(root, 'owner', 'managed-opencode', 'desktop');
    const otherDirectory = path.join(root, 'other', 'managed-opencode', 'vscode');
    const execFileAsync = vi.fn(async (_file, args) => ({
      stdout: args.includes('lstart=') ? 'Mon Dec 14 10:00:01 2026' : '1 777 /opencode serve --port 4096',
      stderr: '',
    }));
    const owner = createManagedProcessRegistry({ directory: ownerDirectory, execFileAsync });
    const other = createManagedProcessRegistry({ directory: otherDirectory, execFileAsync });
    try {
      await owner.registerManagedProcess({ pid: 777, ownerPid: 12345, port: 4096, runtime: 'desktop' });
      expect(await other.reapOrphanedProcesses()).toEqual({ inspected: 0, reaped: 0 });
      await fs.mkdir(otherDirectory, { recursive: true });
      const [recorded] = await fs.readdir(ownerDirectory);
      await fs.copyFile(path.join(ownerDirectory, recorded), path.join(otherDirectory, recorded));
      await fs.writeFile(path.join(otherDirectory, '888.json'), JSON.stringify({ pid: 888, ownerPid: 12345, port: 4097 }));
      expect(await other.reapOrphanedProcesses()).toEqual({ inspected: 0, reaped: 0 });
      expect(killMock).not.toHaveBeenCalled();
      const restarted = createManagedProcessRegistry({ directory: ownerDirectory, execFileAsync });
      killMock.mockImplementation((pid, signal) => {
        if (pid === 777 && signal === 'SIGTERM') {
          killAliveFor([]);
          return true;
        }
        if (pid === 777 && signal === 0) return true;
        if (signal !== 0) return true;
        throw Object.assign(new Error('ESRCH'), { code: 'ESRCH' });
      });
      expect(await restarted.reapOrphanedProcesses()).toEqual({ inspected: 1, reaped: 1 });
      expect(killMock).toHaveBeenCalledWith(777, 'SIGTERM');
      expect(await fs.readdir(ownerDirectory)).toEqual([]);
    } finally {
      await fs.rm(root, { recursive: true, force: true });
    }
  });

  it('returns zero counts when the registry directory is missing', async () => {
    readdirMock.mockRejectedValue(Object.assign(new Error('ENOENT'), { code: 'ENOENT' }));

    const result = await reapOrphanedProcesses();

    expect(result).toEqual({ inspected: 0, reaped: 0 });
    expect(execFileImpl).not.toHaveBeenCalled();
  });

  it('drops registry entries whose pid is already dead, without spawning anything', async () => {
    const directory = await fs.mkdtemp(path.join(os.tmpdir(), 'oc-registry-dead-'));
    try {
      await fs.writeFile(path.join(directory, '99999.json'), JSON.stringify({ pid: 99999, scope: directory, ownerPid: 12345, port: 4096, binary: '/opencode', runtime: 'web' }));
      killAliveFor([]);
      const execFileAsync = vi.fn();

      expect(await createManagedProcessRegistry({ directory, execFileAsync }).reapOrphanedProcesses()).toEqual({ inspected: 1, reaped: 0 });
      expect(await fs.readdir(directory)).toEqual([]);
      expect(execFileAsync).not.toHaveBeenCalled();
    } finally {
      await fs.rm(directory, { recursive: true, force: true });
    }
  });

  describe('on Windows', () => {
    const CREATED = '134096832010000000';
    const STARTED_AT = '2026-12-14T10:00:01.000Z';
    let directory;
    beforeEach(async () => {
      setPlatform('win32');
      directory = await fs.mkdtemp(path.join(os.tmpdir(), 'oc-registry-win-'));
      killAliveFor([777]);
    });
    afterEach(() => fs.rm(directory, { recursive: true, force: true }));

    const recordPath = (startedAt = STARTED_AT) => path.join(directory, `777-${Date.parse(startedAt)}.json`);
    const notePath = (kind, startedAt = STARTED_AT) => path.join(directory, `777-${Date.parse(startedAt)}.${kind}`);
    const record = (startedAt = STARTED_AT, binary = 'opencode.exe') => JSON.stringify({ pid: 777, scope: directory, ownerPid: 12345, port: 4096, binary, runtime: 'desktop', startedAt });
    // A record and the creation time its host read when it spawned the process.
    const seed = async ({ created = CREATED, startedAt = STARTED_AT, binary } = {}) => {
      await fs.writeFile(recordPath(startedAt), record(startedAt, binary));
      if (created) await fs.writeFile(notePath('created', startedAt), created);
    };
    const windows = ({ image = 'opencode.exe', check = async () => 'stopped', capture = async () => CREATED, registryFs = fs } = {}) => {
      const checks = [];
      const registry = createManagedProcessRegistry({
        directory,
        fs: registryFs,
        execFileAsync: async (file, args) => {
          if (/tasklist\.exe$/i.test(file)) return { stdout: `"${image}","777","Console","1","12,345 K"\r\n`, stderr: '' };
          if (args.includes('-Command')) return { stdout: `${await capture()}\r\n`, stderr: '' };
          const script = Buffer.from(args.at(-1), 'base64').toString('utf16le');
          checks.push(script);
          return { stdout: `${await check(script)}\r\n`, stderr: '' };
        },
      });
      return { ...registry, checks };
    };
    const register = (registry, child = { pid: 777, exitCode: null, signalCode: null }) => registry.registerManagedProcess({ child, ownerPid: 12345, port: 4096, binary: 'opencode.exe', runtime: 'desktop' });

    it('keeps a replacement with the same PID, image and creation time after clock rollback', async () => {
      await seed();
      const registry = windows();
      const log = vi.fn();
      expect(await registry.reapOrphanedProcesses({ log })).toEqual({ inspected: 1, reaped: 0 });
      expect(registry.checks).toEqual([]);
      expect(await fs.readFile(recordPath(), 'utf8')).toBe(record());
      expect(log).toHaveBeenCalledWith(expect.stringContaining('cannot verify'));
    });

    it('keeps the record of a process that holds a reused PID', async () => {
      await seed();
      const registry = windows({ check: async () => 'reused' });

      expect(await registry.reapOrphanedProcesses()).toEqual({ inspected: 1, reaped: 0 });
      expect(await fs.readFile(recordPath(), 'utf8')).toBe(record());
    });

    it('starts no check for a record without a creation time, written before it was read or by an older OpenChamber', async () => {
      await seed({ created: null });
      const registry = windows();

      expect(await registry.reapOrphanedProcesses()).toEqual({ inspected: 1, reaped: 0 });
      expect(registry.checks).toEqual([]);
      expect(await fs.readdir(directory)).toEqual([path.basename(recordPath())]);
    });

    it('records the child without starting a timestamp probe', async () => {
      const capture = vi.fn();
      await register(windows({ capture }));
      expect(capture).not.toHaveBeenCalled();
      expect(await fs.readdir(directory)).toEqual([expect.stringMatching(/^777-[0-9a-f-]+\.json$/)]);
    });

    it('retains an unreadable record for a later sweep', async () => {
      await seed();
      const registry = windows({ registryFs: {
        ...fs,
        readFile: async (file, ...options) => {
          if (file === recordPath()) throw Object.assign(new Error('access denied'), { code: 'EACCES' });
          return fs.readFile(file, ...options);
        },
      } });
      expect(await registry.reapOrphanedProcesses()).toEqual({ inspected: 0, reaped: 0 });
      expect(await fs.readFile(recordPath(), 'utf8')).toBe(record());
    });

    it('starts no PowerShell for a PID whose image is not OpenCode', async () => {
      await seed();
      const registry = windows({ image: 'chrome.exe' });

      expect(await registry.reapOrphanedProcesses()).toEqual({ inspected: 1, reaped: 0 });
      expect(registry.checks).toEqual([]);
      expect(await fs.readFile(recordPath(), 'utf8')).toBe(record());
    });

    it('cannot infer the identity of a leftover started through node from its binary', async () => {
      await seed({ binary: 'C:\\nodejs\\node.exe' });

      expect(await windows({ image: 'node.exe' }).reapOrphanedProcesses({ log: () => {} })).toEqual({ inspected: 1, reaped: 0 });
    });

    it('keeps unprocessed records when a sweep is cancelled after removing a gone PID', async () => {
      await seed();
      const remaining = path.join(directory, '888.json');
      await fs.writeFile(remaining, JSON.stringify({ ...JSON.parse(record()), pid: 888 }));
      killAliveFor([888]);
      const startup = new AbortController();
      const registry = windows({ registryFs: {
        ...fs,
        readdir: async () => [path.basename(recordPath()), '888.json'],
        rm: async (file, options) => {
          await fs.rm(file, options);
          startup.abort();
        },
      } });
      expect((await registry.reapOrphanedProcesses({ signal: startup.signal })).reaped).toBe(0);
      expect(startup.signal.aborted).toBe(true);
      expect(await fs.readFile(remaining, 'utf8')).toContain('"pid":888');
      expect(registry.checks).toEqual([]);
    });

    it('returns on the overall deadline even if reading the directory has not settled', async () => {
      await seed();
      const deadline = new AbortController();
      const held = Promise.withResolvers();
      const timer = vi.spyOn(AbortSignal, 'timeout').mockReturnValue(deadline.signal);
      const registry = windows({ registryFs: { ...fs, readdir: () => held.promise } });
      try {
        const sweep = registry.reapOrphanedProcesses();
        expect(timer).toHaveBeenCalledWith(10_000);
        deadline.abort();
        expect(await sweep).toEqual({ inspected: 0, reaped: 0 });
        held.resolve(['777.json']);
        await held.promise;
        expect(await fs.readFile(recordPath(), 'utf8')).toBe(record());
        expect(registry.checks).toEqual([]);
      } finally {
        held.resolve([]);
        timer.mockRestore();
      }
    });

    for (const problem of ['unreadable file', 'unreadable JSON', 'invalid start time']) {
      it(`keeps the captured creation time through an ${problem}`, async () => {
        await seed();
        const registryFs = { ...fs, readFile: async (file, options) => {
          if (file === recordPath()) {
            if (problem === 'unreadable file') throw Object.assign(new Error('access denied'), { code: 'EACCES' });
            return problem === 'unreadable JSON' ? '{' : record('unknown');
          }
          return fs.readFile(file, options);
        } };

        expect((await windows({ registryFs }).reapOrphanedProcesses()).reaped).toBe(0);
        expect(await fs.readFile(notePath('created'), 'utf8')).toBe(CREATED);
        await fs.writeFile(recordPath(), record());
        expect((await windows().reapOrphanedProcesses()).reaped).toBe(0);
      });
    }

    it('starts no check while the owner runs', async () => {
      await seed();
      killAliveFor([777, 12345]);
      const registry = windows();

      expect(await registry.reapOrphanedProcesses()).toEqual({ inspected: 1, reaped: 0 });
      expect(registry.checks).toEqual([]);
    });
  });

  describe('on macOS without the process probe', () => {
    beforeEach(() => setPlatform('darwin'));

    const started = 'Mon Dec 14 10:00:01 2026';
    const recorded = (entry = {}) => scopedEntry({ pid: 777, ownerPid: 12345, port: 4096, binary: '/opencode', runtime: 'web', identity: started, ...entry });
    const psAnswers = ({ lstart = started, info = '1 777 /usr/bin/opencode serve --port 4096' } = {}) => execFileYields((cmd, args, _opts, cb) => {
      if (cmd !== 'ps') return cb(new Error(`unexpected cmd: ${cmd}`));
      cb(null, `${args.includes('lstart=') ? lstart : info}\n`, '');
    });
    const signalsSent = () => killMock.mock.calls.filter(([, signal]) => signal !== 0 && signal !== undefined);

    it('retains a leased record after supervisor exit because detached cleanup is unverified', async () => {
      readdirMock.mockResolvedValue(['777.json']);
      readFileMock.mockResolvedValue(recorded({ darwinLease: true }));
      killAliveFor([777]);
      const cleanup = reapOrphanedProcesses();
      await vi.waitFor(() => expect(killMock).toHaveBeenCalledWith(12345, 0));
      killAliveFor([]);
      expect(await cleanup).toEqual({ inspected: 1, reaped: 0 });
      expect(rmMock).not.toHaveBeenCalled();
      expect(signalsSent()).toEqual([]);
    });

    it('keeps a leased record after the shared deadline without signaling a possible replacement PID', async () => {
      readdirMock.mockResolvedValue(['777.json']);
      readFileMock.mockResolvedValue(recorded({ darwinLease: true }));
      killAliveFor([777]);
      const deadline = new AbortController();
      const cleanup = reapOrphanedProcesses({ signal: deadline.signal });
      await vi.waitFor(() => expect(killMock).toHaveBeenCalledWith(12345, 0));
      deadline.abort();
      expect(await cleanup).toEqual({ inspected: 1, reaped: 0 });
      expect(rmMock).not.toHaveBeenCalled();
      expect(signalsSent()).toEqual([]);
    });

    it('leaves a same-second replacement using the same port and command alone', async () => {
      readdirMock.mockResolvedValue(['777.json']);
      readFileMock.mockResolvedValue(recorded());
      killAliveFor([777]);
      const kill = killMock.getMockImplementation();
      killMock.mockImplementation((pid, signal) => {
        if (signal === 'SIGTERM') killAliveFor([]);
        return kill(pid, signal);
      });
      psAnswers();
      renameMock.mockResolvedValue();
      rmMock.mockResolvedValue();

      const result = await reapOrphanedProcesses({ log: () => {} });

      expect(result).toEqual({ inspected: 1, reaped: 0 });
      expect(signalsSent()).toEqual([]);
      expect(rmMock).not.toHaveBeenCalled();
    });

    it('does not signal an unverifiable PID that does not lead its own group either', async () => {
      readdirMock.mockResolvedValue(['777.json']);
      readFileMock.mockResolvedValue(recorded());
      killAliveFor([777]);
      const kill = killMock.getMockImplementation();
      killMock.mockImplementation((pid, signal) => {
        if (pid === 777 && signal === 'SIGTERM') killAliveFor([]);
        return kill(pid, signal);
      });
      psAnswers({ info: '1 42 /usr/bin/opencode serve --port 4096' });

      expect(await reapOrphanedProcesses()).toEqual({ inspected: 1, reaped: 0 });
      expect(signalsSent()).toEqual([]);
    });

    it('leaves a recorded PID alone when the process holding it started at another time', async () => {
      readdirMock.mockResolvedValue(['777.json']);
      readFileMock.mockResolvedValue(recorded());
      killAliveFor([777]);
      psAnswers({ lstart: 'Mon Dec 14 10:00:02 2026' });

      const result = await reapOrphanedProcesses({ log: () => {} });

      expect(result).toEqual({ inspected: 1, reaped: 0 });
      expect(signalsSent()).toEqual([]);
      expect(rmMock).not.toHaveBeenCalled();
    });

    it('leaves a process whose command is not our opencode serve', async () => {
      readdirMock.mockResolvedValue(['777.json']);
      readFileMock.mockResolvedValue(recorded());
      killAliveFor([777]);
      psAnswers({ info: '1 777 /some/other/binary serve' });

      const result = await reapOrphanedProcesses({ log: () => {} });

      expect(result).toEqual({ inspected: 1, reaped: 0 });
    });

    it('leaves a process still owned by a live owner (not reparented)', async () => {
      readdirMock.mockResolvedValue(['777.json']);
      readFileMock.mockResolvedValue(recorded());
      killAliveFor([777, 12345]);
      psAnswers({ info: '12345 777 /usr/bin/opencode serve --port 4096' });

      const result = await reapOrphanedProcesses({ log: () => {} });

      expect(result).toEqual({ inspected: 1, reaped: 0 });
    });
  });
});

describe('registerManagedProcess', () => {
  it('writes an entry file atomically via tmp + rename', async () => {
    mkdirMock.mockResolvedValue();
    writeFileMock.mockResolvedValue();
    renameMock.mockResolvedValue();

    await registerManagedProcess({ pid: 4242, ownerPid: 12345, port: 4096, binary: '/opencode', runtime: 'desktop' });

    expect(mkdirMock).toHaveBeenCalledWith(expect.any(String), { recursive: true });
    expect(writeFileMock).toHaveBeenCalledWith(
      expect.stringMatching(/4242-[0-9a-f-]+\.json\.tmp-/),
      expect.any(String),
    );
    expect(renameMock).toHaveBeenCalledWith(
      expect.stringMatching(/4242-[0-9a-f-]+\.json\.tmp-/),
      expect.stringMatching(/4242-[0-9a-f-]+\.json$/),
    );
  });

  it('removes its temp file when the rename fails', async () => {
    mkdirMock.mockResolvedValue();
    writeFileMock.mockResolvedValue();
    renameMock.mockRejectedValue(Object.assign(new Error('EPERM'), { code: 'EPERM' }));
    rmMock.mockResolvedValue();

    await registerManagedProcess({ pid: 4242, ownerPid: 12345, port: 4096, binary: '/opencode', runtime: 'desktop' });

    expect(rmMock).toHaveBeenCalledWith(writeFileMock.mock.calls[0][0], { force: true });
  });

  it('is a no-op for a non-integer pid', async () => {
    await registerManagedProcess({ pid: 'not-a-pid' });

    expect(writeFileMock).not.toHaveBeenCalled();
  });
});

describe('unregisterManagedProcess', () => {
  it('removes only the exited launch when two children share a PID and wall time', async () => {
    vi.useFakeTimers({ toFake: ['Date'] });
    try {
      mkdirMock.mockResolvedValue();
      writeFileMock.mockResolvedValue();
      renameMock.mockResolvedValue();
      rmMock.mockResolvedValue();
      const first = { pid: 4242, exitCode: null, signalCode: null };
      const second = { ...first };
      await registerManagedProcess({ child: first });
      await registerManagedProcess({ child: second });
      const [, firstPath] = renameMock.mock.calls[0];
      const [, secondPath] = renameMock.mock.calls[1];

      expect(firstPath).not.toBe(secondPath);
      await unregisterManagedProcess(first.pid, first);
      expect(rmMock.mock.calls).toEqual([[firstPath, { force: true }]]);
    } finally {
      vi.useRealTimers();
    }
  });

  it('removes the file it registered', async () => {
    mkdirMock.mockResolvedValue();
    writeFileMock.mockResolvedValue();
    renameMock.mockResolvedValue();
    rmMock.mockResolvedValue();
    await registerManagedProcess({ pid: 4242, ownerPid: 12345, port: 4096, binary: '/opencode', runtime: 'desktop' });

    await unregisterManagedProcess(4242);

    expect(rmMock).toHaveBeenCalledWith(renameMock.mock.calls[0][1], { force: true });
  });

  it('is a no-op for a non-integer pid', async () => {
    await unregisterManagedProcess(undefined);

    expect(rmMock).not.toHaveBeenCalled();
  });
});

it('returns when the native recovery deadline expires while waiting for the registry lock', async () => {
  const directory = await fs.mkdtemp(path.join(os.tmpdir(), 'oc-native-reap-deadline-'));
  const deadline = new AbortController();
  const entered = Promise.withResolvers();
  const unlocked = Promise.withResolvers();
  const completed = Promise.withResolvers();
  try {
    const file = path.join(directory, '4242.json');
    const record = JSON.stringify({ pid: 4242, scope: directory });
    await fs.writeFile(file, record);
    const registry = createManagedProcessRegistry({
      directory,
      recovery: {
        platform: 'darwin',
        readIdentity: async () => { throw new Error('must not read an identity after the deadline'); },
        readWorker: async () => { throw new Error('must not inspect a worker after the deadline'); },
        withLock: async (_directory, run) => {
          entered.resolve();
          await unlocked.promise;
          try { return await run(); }
          finally { completed.resolve(); }
        },
      },
    });
    const result = registry.reapOrphanedProcesses({ signal: deadline.signal });
    await entered.promise;
    deadline.abort();
    expect(await result).toEqual({ inspected: 0, reaped: 0 });
    unlocked.resolve();
    await completed.promise;
    expect(await fs.readFile(file, 'utf8')).toBe(record);
  } finally {
    unlocked.resolve();
    await fs.rm(directory, { recursive: true, force: true });
  }
});

it('times out a blocked ownership rename, then restores the original owner before another claim', async () => {
  const pid = 4242;
  const ownerPid = 4747;
  const original = { pid, scope: registryDirectory, ownerPid, ownerIdentity: 'old', identity: 'worker', port: 4096, binary: '/opencode', launchFingerprint: 'fixture' };
  let record = JSON.stringify(original);
  const enteredRename = Promise.withResolvers();
  const finishRename = Promise.withResolvers();
  const lockReleased = Promise.withResolvers();
  const deadline = new AbortController();
  killAliveFor([pid]);
  readdirMock.mockResolvedValue([`${pid}.json`]);
  readFileMock.mockImplementation(async () => record);
  mkdirMock.mockResolvedValue();
  let staged;
  writeFileMock.mockImplementation(async (_file, data) => { staged = data; });
  renameMock.mockImplementationOnce(async () => {
    enteredRename.resolve();
    await finishRename.promise;
    record = staged;
  }).mockImplementation(async () => { record = staged; });
  const registry = createManagedProcessRegistry({
    directory: registryDirectory,
    fs: { ...fs, readdir: readdirMock, readFile: readFileMock, mkdir: mkdirMock, writeFile: writeFileMock, rename: renameMock },
    recovery: {
      platform: 'linux',
      readIdentity: (id) => id === ownerPid ? null : { id: id === pid ? 'worker' : 'new-owner', exited: false },
      withLock: async (_dir, run) => {
        try { return await run(); }
        finally { lockReleased.resolve(); }
      },
    },
  });
  const accept = vi.fn(async () => true);
  const result = registry.recoverOrphanedProcess(accept, { signal: deadline.signal });
  await enteredRename.promise;
  try {
    deadline.abort();
    const outcome = await Promise.race([result, new Promise((resolve) => setImmediate(() => resolve('blocked')))]);
    expect(outcome).toMatchObject({ adopted: null, timedOut: true });
    await expect(registry.recoverOrphanedProcess(accept)).rejects.toThrow('still settling');
    expect(accept).toHaveBeenCalledTimes(1);
  } finally {
    finishRename.resolve();
    await lockReleased.promise;
  }
  expect(JSON.parse(record)).toEqual(original);
  expect((await registry.recoverOrphanedProcess(accept)).adopted?.pid).toBe(pid);
});

it.skipIf(process.platform !== 'linux')('separates a successful claim and stop from failed registry writes and cleanup', async () => {
  restoreKill();
  const directory = await fs.mkdtemp(path.join(os.tmpdir(), 'oc-claim-'));
  const owner = spawn(process.execPath, ['-e', 'setInterval(() => {}, 1000)'], { stdio: 'ignore' });
  const worker = spawn(process.execPath, ['-e', 'setInterval(() => {}, 1000)'], { stdio: 'ignore' });
  const ownerExit = once(owner, 'exit');
  const workerExit = once(worker, 'exit');
  try {
    let failCleanup = false;
    const recovery = {
      ...linuxManagedProcessRecovery,
      withLock: (dir, run) => {
        if (failCleanup) return Promise.reject(new Error('registry unavailable'));
        return linuxManagedProcessRecovery.withLock(dir, run);
      },
    };
    const registry = createManagedProcessRegistry({ directory, recovery });
    await registry.registerManagedProcess({
      pid: worker.pid, ownerPid: owner.pid, port: 4096, binary: process.execPath, launchFingerprint: 'fixture',
    });
    owner.kill('SIGKILL');
    await ownerExit;
    const interrupted = createManagedProcessRegistry({
      directory, recovery: linuxManagedProcessRecovery,
      fs: { ...fs, rename: async () => { throw new Error('read-only registry'); } },
    });
    await expect(interrupted.recoverOrphanedProcess(async () => true)).rejects.toThrow('Could not claim');
    expect(process.kill(worker.pid, 0)).toBe(true);
    const { adopted } = await registry.recoverOrphanedProcess(async () => true);
    expect(adopted.pid).toBe(worker.pid);
    failCleanup = true;
    await adopted.close();
    await workerExit;
  } finally {
    worker.kill('SIGKILL');
    owner.kill('SIGKILL');
    await Promise.all([ownerExit, workerExit]);
    await fs.rm(directory, { force: true, recursive: true });
  }
});

it.skipIf(process.platform !== 'linux')('recognizes a fresh mount of the same AppImage and rejects a replaced AppImage', async () => {
  const directory = await fs.mkdtemp(path.join(os.tmpdir(), 'oc-appimage-'));
  try {
    const image = path.join(directory, 'OpenChamber.AppImage');
    await fs.writeFile(image, 'original archive');
    vi.stubEnv('APPIMAGE', image);
    const fingerprint = async (mount) => {
      const appDir = path.join(directory, mount);
      vi.stubEnv('APPDIR', appDir);
      return managedLaunchFingerprint(path.join(appDir, 'openchamber'), [path.join(appDir, 'resources', 'serve.mjs'), 'serve']);
    };
    const previous = await fingerprint('old-mount');
    expect(await fingerprint('new-mount')).toBe(previous);
    await fs.writeFile(image, 'replacement archive');
    expect(await fingerprint('new-mount')).not.toBe(previous);
  } finally {
    vi.unstubAllEnvs();
    await fs.rm(directory, { force: true, recursive: true });
  }
});

it.skipIf(process.platform !== 'linux')('stops a leftover it registered and leaves a recorded PID it cannot tie to that start running', async () => {
  restoreKill();
  const directory = await fs.mkdtemp(path.join(os.tmpdir(), 'oc-registry-proof-'));
  const deadOwner = spawn(process.execPath, ['-e', '']);
  await once(deadOwner, 'exit');
  const serve = (port) => spawn(process.execPath, ['-e', 'setInterval(() => {}, 1000)', 'opencode', 'serve', '--port', String(port)], { detached: true, stdio: 'ignore' });
  const leftover = serve(45991);
  const foreign = serve(45992);
  const alive = (child) => { try { return process.kill(child.pid, 0); } catch { return false; } };
  try {
    const registry = createManagedProcessRegistry({ directory });
    await registry.registerManagedProcess({ pid: leftover.pid, ownerPid: deadOwner.pid, port: 45991, binary: 'opencode', runtime: 'vscode' });
    // An older OpenChamber wrote the record; the process now holding that PID is not the one it started.
    await fs.writeFile(path.join(directory, `${foreign.pid}.json`), JSON.stringify({
      pid: foreign.pid, scope: directory, ownerPid: deadOwner.pid, port: 45992, binary: 'opencode', runtime: 'vscode', startedAt: new Date().toISOString(),
    }));

    const leftoverExit = once(leftover, 'exit');
    expect(await registry.reapOrphanedProcesses()).toEqual({ inspected: 2, reaped: 1 });
    await leftoverExit;
    expect(alive(foreign)).toBe(true);
  } finally {
    for (const child of [leftover, foreign]) if (alive(child)) process.kill(-child.pid, 'SIGKILL');
    await fs.rm(directory, { force: true, recursive: true });
  }
});

const alive = (pid) => { try { return process.kill(pid, 0); } catch { return false; } };

it.skipIf(process.platform !== 'win32')('on Windows leaves an unverifiable hung leftover and its child alone', async () => {
  restoreKill();
  const directory = await fs.mkdtemp(path.join(os.tmpdir(), 'oc-registry-windows-'));
  const opencode = path.join(directory, 'opencode.exe');
  await fs.copyFile(process.execPath, opencode);
  const deadOwner = spawn(process.execPath, ['-e', '']);
  await once(deadOwner, 'exit');
  // Ignores its stdin as a hung OpenCode does; its child is detached, so only a stop of the tree ends it.
  const hung = "const child = require('node:child_process').spawn(process.execPath, ['-e', 'setInterval(() => {}, 1000)'], { detached: true, stdio: 'ignore' }); process.stdout.write(String(child.pid)); setInterval(() => {}, 1000);";
  const leftover = spawn(opencode, ['-e', hung], { stdio: ['ignore', 'pipe', 'ignore'], windowsHide: true });
  const child = Number((await once(leftover.stdout, 'data'))[0]);
  const registry = createManagedProcessRegistry({ directory });
  try {
    await registry.registerManagedProcess({ child: leftover, ownerPid: deadOwner.pid, port: 45991, binary: 'opencode', runtime: 'web' });
    expect(alive(child)).toBe(true);

    expect(await registry.reapOrphanedProcesses()).toEqual({ inspected: 1, reaped: 0 });
    expect([alive(leftover.pid), alive(child)]).toEqual([true, true]);
  } finally {
    if (alive(child)) process.kill(child);
    if (leftover.kill()) await once(leftover, 'exit');
    await fs.rm(directory, { force: true, recursive: true }).catch(() => {});
  }
}, 60_000);

it.skipIf(process.platform !== 'win32')('on Windows leaves the same program and command running under a record whose creation time differs or is missing', async () => {
  restoreKill();
  const directory = await fs.mkdtemp(path.join(os.tmpdir(), 'oc-registry-windows-'));
  const opencode = path.join(directory, 'opencode.exe');
  await fs.copyFile(process.execPath, opencode);
  const deadOwner = spawn(process.execPath, ['-e', '']);
  await once(deadOwner, 'exit');
  const start = () => spawn(opencode, ['-e', 'setInterval(() => {}, 1000)'], { stdio: 'ignore', windowsHide: true });
  const powershell = path.win32.join(process.env.SystemRoot || 'C:\\Windows', 'System32', 'WindowsPowerShell', 'v1.0', 'powershell.exe');
  // Each record says the process started when Windows created it, to the millisecond, so a check by start time alone
  // takes every one for the process it recorded; only the creation time read at spawn tells them apart.
  const record = async (process_, port, shift) => {
    const created = BigInt(execFileSync(powershell, ['-NoProfile', '-NonInteractive', '-Command', `(Get-Process -Id ${process_.pid}).StartTime.ToFileTimeUtc()`], { encoding: 'utf8' }).trim());
    const startedAt = Number(created / 10_000n - 11_644_473_600_000n);
    await fs.writeFile(path.join(directory, `${process_.pid}-${startedAt}.json`), JSON.stringify({
      pid: process_.pid, scope: directory, ownerPid: deadOwner.pid, port, binary: 'opencode', runtime: 'web', startedAt: new Date(startedAt).toISOString(),
    }));
    if (shift !== null) await fs.writeFile(path.join(directory, `${process_.pid}-${startedAt}.created`), String(created + shift));
  };
  // A PID Windows gave to a process created a second after the recorded one, a process a clock set back makes look a
  // second older than its record, and a record without a creation time, as an older OpenChamber wrote it.
  const [newer, older, unread] = [start(), start(), start()];
  try {
    await record(newer, 45992, -10_000_000n);
    await record(older, 45993, 10_000_000n);
    await record(unread, 45994, null);

    expect(await createManagedProcessRegistry({ directory }).reapOrphanedProcesses()).toEqual({ inspected: 3, reaped: 0 });
    expect([newer, older, unread].map((process_) => alive(process_.pid))).toEqual([true, true, true]);
  } finally {
    await Promise.all([newer, older, unread].map((process_) => process_.kill() ? once(process_, 'exit') : null));
    await fs.rm(directory, { force: true, recursive: true }).catch(() => {});
  }
}, 60_000);
