import { afterEach, beforeEach, describe, expect, test } from 'bun:test';
import { spawn } from 'node:child_process';
import { createHash } from 'node:crypto';
import { once } from 'node:events';
import fs from 'node:fs/promises';
import os from 'node:os';
import path from 'node:path';
import { pathToFileURL } from 'node:url';
import { onTestFinished, vi } from 'vitest';
import { shortenTimer } from '../../../test/short-deadlines.js';
import { linuxManagedProcessRecovery } from '../opencode/linux-managed-process.js';

import {
  SERVICE_TOKEN_ENV,
  createGuestServiceRegistry,
  reapOrphanedGuestServices,
  recordGuestService,
  releaseGuestService,
} from './service-registry.js';

const REGISTRY_MODULE = pathToFileURL(path.join(import.meta.dirname, 'service-registry.js')).href;
const TOKEN = 'a'.repeat(48);
const OTHER_TOKEN = 'b'.repeat(48);
const ENTRY = '/fixture/docker/service/main.js';
const recordName = (pid) => expect.stringMatching(new RegExp(`^${pid}-[0-9a-f-]+\\.json$`));

const alive = (pid) => {
  if (process.platform === 'linux' && linuxManagedProcessRecovery.readIdentity(pid)?.exited) return false;
  try {
    process.kill(pid, 0);
    return true;
  } catch {
    return false;
  }
};

let dir;
const spawned = [];

const spawnService = (token) => {
  const child = spawn(process.execPath, ['-e', 'setInterval(() => {}, 1000)', ENTRY], {
    env: { [SERVICE_TOKEN_ENV]: token },
    stdio: 'ignore',
  });
  spawned.push(child.pid);
  return child;
};

/**
 * A host that records a service it spawned and then dies by SIGKILL, so the
 * service is orphaned the way a crash leaves it. `recordedToken` is what the
 * host writes down, `serviceToken` what the service really carries.
 */
const crashHost = async ({ recordedToken = TOKEN, serviceToken = TOKEN, service = 'setInterval(() => {}, 1000)', reportsChild = false } = {}) => {
  // On Windows a child that is not detached ends with its host, so only a detached one is left behind.
  const script = `
    import { spawn } from 'node:child_process';
    import { once } from 'node:events';
    import { recordGuestService } from ${JSON.stringify(REGISTRY_MODULE)};
    const child = spawn(process.execPath, ['-e', ${JSON.stringify(service)}, ${JSON.stringify(ENTRY)}], {
      env: { ${SERVICE_TOKEN_ENV}: ${JSON.stringify(serviceToken)} },
      detached: process.platform === 'win32',
      stdio: ['ignore', 'pipe', 'ignore'],
    });
    const descendant = ${reportsChild} ? String((await once(child.stdout, 'data'))[0]) : '';
    await recordGuestService(${JSON.stringify(dir)}, {
      pid: child.pid, guestId: 'docker', token: ${JSON.stringify(recordedToken)}, entry: ${JSON.stringify(ENTRY)}, execPath: child.spawnfile, child,
    });
    process.stdout.write(child.pid + ' ' + descendant);
    setInterval(() => {}, 1000);
  `;
  const host = spawn(process.execPath, ['--import', new URL('../../../scripts/register-server-sources.mjs', import.meta.url).href, '--input-type=module', '-e', script], { stdio: ['ignore', 'pipe', 'inherit'] });
  spawned.push(host.pid);
  const [servicePid, descendantPid] = await new Promise((resolve, reject) => {
    host.stdout.once('data', (chunk) => resolve(chunk.toString().trim().split(' ').map(Number)));
    host.once('exit', () => reject(new Error('host exited before recording its service')));
  });
  spawned.push(servicePid, ...(descendantPid ? [descendantPid] : []));
  const exited = new Promise((resolve) => host.once('exit', resolve));
  host.kill('SIGKILL');
  await exited;
  return { pid: servicePid, descendant: descendantPid };
};

beforeEach(async () => {
  dir = await fs.mkdtemp(path.join(os.tmpdir(), 'oc-guest-registry-'));
});

afterEach(async () => {
  for (const pid of spawned.splice(0)) {
    try { process.kill(pid, 'SIGKILL'); } catch { /* already exited */ }
  }
  await fs.rm(dir, { recursive: true, force: true });
});

describe('recordGuestService', () => {
  test('writes one owner-only file per pid that holds a digest of the token, never the token', async () => {
    await recordGuestService(dir, { pid: 4242, guestId: 'docker', token: TOKEN, entry: ENTRY, execPath: process.execPath });

    const files = await fs.readdir(dir);
    expect(files).toEqual([recordName(4242)]);
    const text = await fs.readFile(path.join(dir, files[0]), 'utf8');
    expect(text).not.toContain(TOKEN);
    expect(JSON.parse(text)).toMatchObject({ pid: 4242, ownerPid: process.pid, guestId: 'docker', entry: ENTRY });
    if (process.platform !== 'win32') {
      expect((await fs.stat(path.join(dir, files[0]))).mode & 0o777).toBe(0o600);
    }
  });
});

describe('releaseGuestService', () => {
  test('removes only the record it was given, not a later record for the same pid', async () => {
    vi.useFakeTimers({ toFake: ['Date'] });
    try {
      vi.setSystemTime(1_797_000_000_000);
      const first = await recordGuestService(dir, { pid: 4242, guestId: 'docker', token: TOKEN, entry: ENTRY, execPath: process.execPath });
      const second = await recordGuestService(dir, { pid: 4242, guestId: 'other', token: OTHER_TOKEN, entry: ENTRY, execPath: process.execPath });

      expect(first).not.toBe(second);
      await releaseGuestService(first);
      expect(await fs.readdir(dir)).toEqual([path.basename(second)]);
      expect(JSON.parse(await fs.readFile(second, 'utf8')).guestId).toBe('other');
    } finally {
      vi.useRealTimers();
    }
  });
});

describe.skipIf(process.platform === 'win32')('reapOrphanedGuestServices with real processes', () => {
  test('stops a service whose host died and drops its record', async () => {
    const { pid } = await crashHost();
    expect(alive(pid)).toBe(true);

    expect(await reapOrphanedGuestServices(dir)).toEqual({ inspected: 1, reaped: 1 });
    expect(alive(pid)).toBe(false);
    expect(await fs.readdir(dir)).toEqual([]);
  });

  test('keeps both the process and record when the live token does not match', async () => {
    const { pid } = await crashHost({ recordedToken: TOKEN, serviceToken: OTHER_TOKEN });

    expect(await reapOrphanedGuestServices(dir)).toEqual({ inspected: 1, reaped: 0 });
    expect(alive(pid)).toBe(true);
    expect(await fs.readdir(dir)).toEqual([recordName(pid)]);
  });

  test('leaves a service whose host is alive and keeps its record', async () => {
    const child = spawnService(TOKEN);
    await recordGuestService(dir, { pid: child.pid, guestId: 'docker', token: TOKEN, entry: ENTRY, execPath: process.execPath });

    expect(await reapOrphanedGuestServices(dir)).toEqual({ inspected: 1, reaped: 0 });
    expect(alive(child.pid)).toBe(true);
    expect(await fs.readdir(dir)).toEqual([recordName(child.pid)]);
  });

  test('drops the record of a process that already exited', async () => {
    const child = spawnService(TOKEN);
    await recordGuestService(dir, { pid: child.pid, guestId: 'docker', token: TOKEN, entry: ENTRY, execPath: process.execPath });
    const exited = new Promise((resolve) => child.once('exit', resolve));
    child.kill('SIGKILL');
    await exited;

    expect(await reapOrphanedGuestServices(dir)).toEqual({ inspected: 1, reaped: 0 });
    expect(await fs.readdir(dir)).toEqual([]);
  });
});

describe('reapOrphanedGuestServices decisions', () => {
  const fakeProcesses = (alivePids) => {
    const signals = [];
    const signalProcess = (pid, signal) => {
      signals.push([pid, signal]);
      if (!alivePids.has(pid)) throw Object.assign(new Error('ESRCH'), { code: 'ESRCH' });
      if (signal === 'SIGTERM' || signal === 'SIGKILL') alivePids.delete(pid);
    };
    return { signals, signalProcess };
  };

  test('answers zero for a registry that does not exist', async () => {
    const registry = createGuestServiceRegistry(fakeProcesses(new Set()));

    expect(await registry.reapOrphanedGuestServices(path.join(dir, 'missing'))).toEqual({ inspected: 0, reaped: 0 });
  });

  test('drops unreadable and invalid records without signalling anything', async () => {
    const processes = fakeProcesses(new Set());
    const registry = createGuestServiceRegistry(processes);
    await fs.writeFile(path.join(dir, 'broken.json'), '{ not json');
    // A non-positive pid would signal a whole process group, or every process.
    await fs.writeFile(path.join(dir, '-1.json'), JSON.stringify({
      pid: -1, ownerPid: 2, guestId: 'docker', tokenSha256: '0'.repeat(64), execPath: process.execPath, entry: ENTRY,
    }));

    expect(await registry.reapOrphanedGuestServices(dir)).toEqual({ inspected: 2, reaped: 0 });
    expect(processes.signals).toEqual([]);
    expect(await fs.readdir(dir)).toEqual([]);
  });

  test('removes temp records of a writer that died and keeps those of a live one', async () => {
    const processes = fakeProcesses(new Set([7001]));
    const registry = createGuestServiceRegistry(processes);
    await fs.writeFile(path.join(dir, '4242.json.tmp-6001-0a1b2c3d'), '{}');
    await fs.writeFile(path.join(dir, '4343.json.tmp-7001-0a1b2c3d'), '{}');

    expect(await registry.reapOrphanedGuestServices(dir)).toEqual({ inspected: 0, reaped: 0 });
    expect(await fs.readdir(dir)).toEqual(['4343.json.tmp-7001-0a1b2c3d']);
  });

  test('keeps the record when the process cannot be inspected', async () => {
    const processes = fakeProcesses(new Set([4242]));
    const registry = createGuestServiceRegistry({
      ...processes,
      platform: 'darwin',
      execFileAsync: async () => { throw new Error('ps failed'); },
    });
    await registry.recordGuestService(dir, { pid: 4242, guestId: 'docker', token: TOKEN, entry: ENTRY, execPath: process.execPath });

    expect(await registry.reapOrphanedGuestServices(dir)).toEqual({ inspected: 1, reaped: 0 });
    expect(processes.signals).toEqual([[4242, 0]]);
    expect(await fs.readdir(dir)).toEqual([recordName(4242)]);
  });

  test('keeps a live legacy record even if the Unix token matches', async () => {
    const processes = fakeProcesses(new Set([4242]));
    const registry = createGuestServiceRegistry({
      ...processes,
      platform: 'darwin',
      execFileAsync: async () => ({ stdout: `1 /usr/bin/node ${SERVICE_TOKEN_ENV}=${TOKEN}\n` }),
    });
    await fs.writeFile(path.join(dir, '4242.json'), JSON.stringify({
      pid: 4242, ownerPid: 2, guestId: 'docker',
      tokenSha256: createHash('sha256').update(TOKEN).digest('hex'), execPath: process.execPath, entry: ENTRY,
    }));

    expect(await registry.reapOrphanedGuestServices(dir)).toEqual({ inspected: 1, reaped: 0 });
    expect(processes.signals.every(([, signal]) => signal === 0)).toBe(true);
    expect(await fs.readdir(dir)).toEqual(['4242.json']);
  });

  test('sends no SIGKILL when the pid changes hands during the SIGTERM grace period', async () => {
    const poll = shortenTimer(100, 1);
    onTestFinished(() => poll.mockRestore());
    const signals = [];
    let replaced = false;
    const registry = createGuestServiceRegistry({
      platform: 'darwin',
      signalProcess: (pid, signal) => {
        signals.push([pid, signal]);
        if (pid !== 4242) throw Object.assign(new Error('ESRCH'), { code: 'ESRCH' });
        if (signal === 'SIGTERM') replaced = true;
        return true;
      },
      execFileAsync: async () => ({ stdout: replaced ? '  1 /usr/bin/other-program\n' : `  1 /usr/bin/node ${SERVICE_TOKEN_ENV}=${TOKEN} ${ENTRY}\n`, stderr: '' }),
    });
    await registry.recordGuestService(dir, { pid: 4242, guestId: 'docker', token: TOKEN, entry: ENTRY, execPath: process.execPath });

    expect(await registry.reapOrphanedGuestServices(dir)).toEqual({ inspected: 1, reaped: 0 });
    expect(signals.filter(([, signal]) => signal !== 0)).toEqual([[4242, 'SIGTERM']]);
  }, 15_000);

  test('does not report partial cleanup or remove records after cancellation during SIGTERM', async () => {
    const startup = new AbortController();
    const signals = [];
    const registry = createGuestServiceRegistry({
      platform: 'darwin',
      signalProcess: (pid, signal) => {
        signals.push([pid, signal]);
        if (signal === 'SIGTERM') startup.abort();
        return true;
      },
      execFileAsync: async () => ({ stdout: `  1 /usr/bin/node ${SERVICE_TOKEN_ENV}=${TOKEN} ${ENTRY}\n` }),
    });
    for (const pid of [4242, 4243]) {
      await registry.recordGuestService(dir, { pid, guestId: 'docker', token: TOKEN, entry: ENTRY, execPath: process.execPath });
    }
    const log = vi.fn();
    expect(await registry.reapOrphanedGuestServices(dir, { signal: startup.signal, log })).toEqual({ inspected: 1, reaped: 0 });
    expect(signals.filter(([, signal]) => signal !== 0).map(([, signal]) => signal)).toEqual(['SIGTERM']);
    expect((await fs.readdir(dir)).sort()).toEqual([recordName(4242), recordName(4243)]);
    expect(log).not.toHaveBeenCalled();
  });

  describe('on Windows', () => {
    const CREATED = '134096832010000000';
    const windowsRegistry = (alivePids, outcome, image = path.win32.basename(process.execPath)) => {
      const processes = fakeProcesses(alivePids);
      const calls = [];
      const registry = createGuestServiceRegistry({
        ...processes,
        platform: 'win32',
        execFileAsync: async (file, args) => {
          if (/tasklist\.exe$/i.test(file)) return { stdout: image ? `"${image}","4242","Console","1","12,345 K"\r\n` : 'INFO: No tasks are running', stderr: '' };
          if (args.includes('-Command')) return { stdout: `${CREATED}\r\n`, stderr: '' };
          calls.push(Buffer.from(args.at(-1), 'base64').toString('utf16le'));
          return { stdout: `${typeof outcome === 'function' ? await outcome() : outcome}\r\n`, stderr: '' };
        },
      });
      return { registry, calls, nonProbeSignals: () => processes.signals.filter(([, signal]) => signal !== 0) };
    };
    const record = (registry, child = { pid: 4242, exitCode: null, signalCode: null }) => registry.recordGuestService(dir, { pid: 4242, guestId: 'docker', token: TOKEN, entry: ENTRY, execPath: process.execPath, child });
    // The owner is this process; leaving it out of the live set plays a dead host.
    const recordWithCreation = async (registry) => {
      const file = await record(registry);
      const saved = JSON.parse(await fs.readFile(file, 'utf8'));
      await fs.writeFile(path.join(dir, `4242-${saved.startedAt}.created`), CREATED);
    };
    const records = async () => (await fs.readdir(dir)).filter((name) => name.endsWith('.json'));

    test('leaves a replacement with the same Windows PID, creation time and executable alone', async () => {
      const { registry, calls, nonProbeSignals } = windowsRegistry(new Set([4242]), 'stopped');
      await recordWithCreation(registry);

      const log = vi.fn();
      expect(await registry.reapOrphanedGuestServices(dir, { log })).toEqual({ inspected: 1, reaped: 0 });
      expect(calls).toEqual([]);
      expect(nonProbeSignals()).toEqual([]);
      expect(await records()).toEqual([recordName(4242)]);
      expect(log).toHaveBeenCalledWith(expect.stringContaining('cannot verify'));
    });

    test('leaves a service whose owner is alive', async () => {
      const { registry, calls } = windowsRegistry(new Set([4242, process.pid]), 'stopped');
      await recordWithCreation(registry);

      expect(await registry.reapOrphanedGuestServices(dir)).toEqual({ inspected: 1, reaped: 0 });
      expect(calls).toEqual([]);
      expect(await records()).toEqual([recordName(4242)]);
    });

    test('keeps the record of a pid Windows reused and stops nothing', async () => {
      const { registry, nonProbeSignals } = windowsRegistry(new Set([4242]), '');
      await recordWithCreation(registry);

      expect(await registry.reapOrphanedGuestServices(dir)).toEqual({ inspected: 1, reaped: 0 });
      expect(nonProbeSignals()).toEqual([]);
      expect(await records()).toEqual([recordName(4242)]);
    });

    for (const [reason, image] of [['the image differs', 'notepad.exe'], ['tasklist does not identify the process', null]]) {
      test(`keeps the record without starting PowerShell when ${reason}`, async () => {
        const { registry, calls, nonProbeSignals } = windowsRegistry(new Set([4242]), 'stopped', image);
        await recordWithCreation(registry);

        expect(await registry.reapOrphanedGuestServices(dir)).toEqual({ inspected: 1, reaped: 0 });
        expect([calls, nonProbeSignals()]).toEqual([[], []]);
        expect(await records()).toEqual([recordName(4242)]);
      });
    }

    test('leaves an orphan whose creation time was never read alone', async () => {
      const { registry, calls } = windowsRegistry(new Set([4242]), 'stopped');
      await record(registry, null);

      expect(await registry.reapOrphanedGuestServices(dir)).toEqual({ inspected: 1, reaped: 0 });
      expect(calls).toEqual([]);
      expect(await fs.readdir(dir)).toEqual([recordName(4242)]);
    });

    test('leaves an orphan of a record without a start time alone', async () => {
      const { registry, calls } = windowsRegistry(new Set([4242]), 'stopped');
      await fs.writeFile(path.join(dir, '4242.json'), JSON.stringify({
        pid: 4242, ownerPid: 2, guestId: 'docker', tokenSha256: '0'.repeat(64), execPath: process.execPath, entry: ENTRY,
      }));

      expect(await registry.reapOrphanedGuestServices(dir)).toEqual({ inspected: 1, reaped: 0 });
      expect(calls).toEqual([]);
      expect(await fs.readdir(dir)).toEqual(['4242.json']);
    });
  });
});

describe.skipIf(process.platform !== 'win32')('reapOrphanedGuestServices on Windows with real processes', () => {
  test('stops the recorded service without stopping an unrecorded descendant', async () => {
    const { pid, descendant } = await crashHost({
      service: "const child = require('node:child_process').spawn(process.execPath, ['-e', 'setInterval(() => {}, 1000)'], { detached: true, stdio: 'ignore' }); process.stdout.write(String(child.pid)); setInterval(() => {}, 1000);",
      reportsChild: true,
    });
    expect([alive(pid), alive(descendant)]).toEqual([true, true]);

    expect(await reapOrphanedGuestServices(dir)).toEqual({ inspected: 1, reaped: 1 });
    expect([alive(pid), alive(descendant)]).toEqual([false, true]);
    expect(await fs.readdir(dir)).toEqual([]);
  });

  test('does not infer identity from the desktop service executable name', async () => {
    const app = await fs.mkdtemp(path.join(os.tmpdir(), 'oc-guest-app-'));
    await fs.copyFile(process.execPath, path.join(app, 'OpenChamber Extension.exe'));
    const service = spawn(path.join(app, 'OpenChamber Extension.exe'), ['-e', 'setInterval(() => {}, 1000)', ENTRY], { stdio: 'ignore', windowsHide: true });
    const deadHost = spawn(process.execPath, ['-e', '']);
    await once(deadHost, 'exit');
    try {
      // Recorded the way the host records what it starts, then handed to a host that has exited.
      const recordPath = await recordGuestService(dir, { pid: service.pid, guestId: 'docker', token: TOKEN, entry: ENTRY, execPath: service.spawnfile, child: service });
      await fs.writeFile(recordPath, JSON.stringify({ ...JSON.parse(await fs.readFile(recordPath, 'utf8')), ownerPid: deadHost.pid }));

      expect(await reapOrphanedGuestServices(dir)).toEqual({ inspected: 1, reaped: 0 });
      expect(alive(service.pid)).toBe(true);
    } finally {
      if (service.kill()) await once(service, 'exit');
      await fs.rm(app, { recursive: true, force: true }).catch(() => {});
    }
  });


});
