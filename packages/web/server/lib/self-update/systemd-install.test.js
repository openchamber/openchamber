import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { spawnSync } from 'node:child_process';
import { EventEmitter } from 'node:events';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { openRetainedRelease, releaseTree } from './retained-release.js';
import { createReleaseLock } from './release-lock.js';
import { createSystemdUpdate } from './systemd-install.js';

let root;
let packagePath;
let jobs;
let unitState;
let autoStart;
let processes;

const liveFile = () => fs.readFileSync(path.join(packagePath, 'lazy.js'), 'utf8').trim();
const installCommand = () => `rm -rf '${packagePath}' && mkdir '${packagePath}' && echo 2.0.0 > '${packagePath}/lazy.js'`;

// Each spawned systemd-run client becomes a job the test starts, runs and ends itself.
const job = async (index) => {
  await vi.waitFor(() => expect(jobs.length).toBeGreaterThan(index), { interval: 5 });
  return jobs[index];
};

function createUpdate({ command = installCommand() } = {}) {
  const readUpdateShells = vi.fn(async () => 'idle');
  const markFailed = vi.fn();
  const update = createSystemdUpdate(readUpdateShells, markFailed, processes);
  const start = (nextCommand = command) => update.start({
    managerFlags: ['--user'], serviceUnit: 'openchamber@wsl.service', serverPid: process.pid,
    release: openRetainedRelease(packagePath, 'npm'), version: '2.0.0', command: nextCommand, environment: ['--setenv=PATH=/usr/bin:/bin'],
  });
  const settled = () => vi.waitFor(() => expect(update.isPending()).toBe(false), { interval: 5 });
  return { ...update, start, settled, readUpdateShells, markFailed };
}

beforeEach(() => {
  root = fs.mkdtempSync(path.join(os.tmpdir(), 'openchamber systemd-'));
  packagePath = path.join(root, 'lib', 'node_modules', '@openchamber', 'web');
  fs.mkdirSync(packagePath, { recursive: true });
  fs.writeFileSync(path.join(packagePath, 'lazy.js'), '1.0.0\n');
  jobs = [];
  unitState = 'inactive';
  processes = { spawn: vi.fn((command, args, options) => {
    expect(command).toBe('systemd-run');
    const client = Object.assign(new EventEmitter(), { stderr: new EventEmitter() });
    const script = args.at(-1);
    jobs.push({
      args, options, script,
      starts: () => client.stderr.emit('data', 'Running as unit: job.service\n'),
      says: (text) => client.stderr.emit('data', text),
      run: () => spawnSync('/bin/sh', ['-c', script], { encoding: 'utf8' }).status,
      ends: (code, signal = null) => client.emit('close', code, signal),
    });
    if (autoStart) queueMicrotask(jobs.at(-1).starts);
    return client;
  }), execFile: vi.fn((_command, _args, _options, done) => {
    if (unitState === null) done(new Error('no bus'), '');
    else done(null, `${unitState}\n`);
  }) };
  autoStart = true;
});

afterEach(() => {
  vi.useRealTimers();
  fs.rmSync(root, { recursive: true, force: true });
});

describe('systemd update', () => {
  for (const state of ['busy', 'unknown']) {
    it(`keeps the running release's files after a late ${state} hold and restarts on retry without reinstalling`, async () => {
      const update = createUpdate();
      await update.start();
      update.readUpdateShells.mockResolvedValue(state);
      const install = await job(0);
      expect(install.run()).toBe(0);
      expect(update.isPending()).toBe(true);
      install.ends(0);
      await update.settled();
      expect(update.getRestartError()).toMatch(/^Update installed\. The server did not restart\./);
      expect(liveFile()).toBe('1.0.0');
      expect(jobs).toHaveLength(1);

      update.readUpdateShells.mockResolvedValue('idle');
      const name = await update.start();
      const restart = await job(1);
      expect(restart.args).toContain(`--unit=${name}`);
      expect(restart.script).toContain("systemctl --user restart 'openchamber@wsl.service'");
      expect(liveFile()).toBe('2.0.0');
      expect(update.isPending()).toBe(true);
      expect(update.getRestartError()).toBeNull();
    });
  }

  const untilRestart = async (update) => {
    await update.start();
    const install = await job(0);
    expect(install.run()).toBe(0);
    install.ends(0);
    return job(1);
  };

  it('puts the running files back when the accepted restart never happens, and can retry it', async () => {
    const update = createUpdate();
    const restart = await untilRestart(update);
    expect(update.isPending()).toBe(true);
    restart.ends(1);
    await update.settled();
    expect(update.getRestartError()).toMatch(/Could not restart the service/);
    expect(liveFile()).toBe('1.0.0');

    await update.start();
    await job(2);
    expect(liveFile()).toBe('2.0.0');
  });

  it('leaves the new files alone while the restart is stopping this server', async () => {
    const update = createUpdate();
    const restart = await untilRestart(update);
    unitState = 'active';
    restart.ends(null, 'SIGTERM');
    await vi.waitFor(() => expect(processes.execFile).toHaveBeenCalled(), { interval: 5 });
    expect(update.isPending()).toBe(true);
    expect(liveFile()).toBe('2.0.0');
  });

  it('treats a restart that spared this process as failed and deletes the old copy only after it is gone', async () => {
    const restart = await untilRestart(createUpdate());
    const bin = path.join(root, 'bin');
    fs.mkdirSync(bin);
    fs.writeFileSync(path.join(bin, 'systemctl'), '#!/bin/sh\nexit 0\n', { mode: 0o755 });
    const run = (script) => spawnSync('/bin/sh', ['-c', script], { env: { PATH: `${bin}:/usr/bin:/bin` } }).status;
    expect(run(restart.script)).toBe(1);
    expect(fs.readdirSync(path.dirname(packagePath))).toContain('.web.openchamber-previous');
    expect(run(restart.script.replace(`kill -0 ${process.pid}`, 'false'))).toBe(0);
    expect(fs.readdirSync(path.dirname(packagePath)).filter((name) => !name.endsWith('-lock'))).toEqual(['web']);
  });

  it('restores the running release and marks the failure when the installer fails halfway', async () => {
    const update = createUpdate();
    await update.start(`${installCommand()} && false`);
    const install = await job(0);
    const code = install.run();
    expect(code).not.toBe(0);
    install.ends(code);
    await update.settled();
    expect(update.markFailed).toHaveBeenCalledTimes(1);
    expect(liveFile()).toBe('1.0.0');
    expect(jobs).toHaveLength(1);

    await update.start();
    expect((await job(1)).run()).toBe(0);
  });

  it('restores the complete copy when the install unit is killed after replacing files', async () => {
    const update = createUpdate();
    await update.start(`${installCommand()} && kill -9 $$`);
    const install = await job(0);
    expect(install.run()).toBeNull();
    expect(liveFile()).toBe('2.0.0');
    install.ends(1);
    await update.settled();
    expect(update.markFailed).toHaveBeenCalledTimes(1);
    expect(liveFile()).toBe('1.0.0');
  });

  it('never restores a copy the killed unit did not finish', async () => {
    const siblings = path.dirname(packagePath);
    // An earlier update left its old release behind.
    fs.mkdirSync(path.join(siblings, '.web.openchamber-previous'));
    const update = createUpdate();
    await update.start();
    const install = await job(0);
    fs.mkdirSync(path.join(siblings, '.web.openchamber-discarded-partial'));
    install.ends(1);
    await update.settled();
    expect(liveFile()).toBe('1.0.0');
  });

  it('refuses an install while another process holds the folder, and lets go once settled', async () => {
    const other = openRetainedRelease(packagePath, 'npm').lock;
    expect(other.acquire()).toBe(true);
    const update = createUpdate();
    await expect(update.start()).rejects.toThrow('An update is already running.');
    expect(update.isPending()).toBe(false);
    expect(jobs).toHaveLength(0);
    other.release();

    await update.start();
    expect(other.acquire()).toBe(false);
    (await job(0)).ends(1);
    await update.settled();
    expect(other.acquire()).toBe(true);
  });

  it('keeps the installer output in the journal of the unit', async () => {
    await createUpdate().start();
    const { args, options, script } = await job(0);
    expect(args).not.toContain('--pipe');
    expect(options.stdio).toEqual(['ignore', 'ignore', 'pipe']);
    expect(script).not.toMatch(/>&2|\/dev\/null/);
  });

  it('keeps tracking a job that is slow to start and stays pending until the unit stopped', async () => {
    vi.useFakeTimers({ toFake: ['setTimeout', 'clearTimeout'] });
    autoStart = false;
    const update = createUpdate();
    const started = update.start();
    await vi.advanceTimersByTimeAsync(5000);
    await started;

    unitState = 'active';
    jobs[0].ends(null, 'SIGKILL');
    await vi.advanceTimersByTimeAsync(0);
    expect(processes.execFile).toHaveBeenCalledTimes(1);
    unitState = null;
    await vi.advanceTimersByTimeAsync(2000);
    expect(processes.execFile).toHaveBeenCalledTimes(2);
    expect(update.isPending()).toBe(true);

    unitState = 'inactive';
    await vi.advanceTimersByTimeAsync(2000);
    expect(update.isPending()).toBe(false);
    expect(update.markFailed).toHaveBeenCalledTimes(1);
    autoStart = true;
    await update.start();
    expect(jobs).toHaveLength(2);
  });

  it('fails with the reason systemd gives when the job does not start', async () => {
    autoStart = false;
    const update = createUpdate();
    const started = update.start();
    jobs[0].says('Failed to connect to bus: No medium found\n');
    jobs[0].ends(1);
    await expect(started).rejects.toThrow('Failed to connect to bus: No medium found');
    await update.settled();
    expect(update.markFailed).not.toHaveBeenCalled();
  });
});

describe('retained release', () => {
  it('swaps only folders the package manager owns', () => {
    const web = 'node_modules/@openchamber/web';
    expect(releaseTree(`/usr/lib/${web}`, 'npm')).toBe(`/usr/lib/${web}`);
    expect(releaseTree(`/home/u/.bun/install/global/${web}`, 'bun')).toBe('/home/u/.bun/install/global/node_modules');
    expect(releaseTree(`/home/u/.config/yarn/global/${web}`, 'yarn')).toBe('/home/u/.config/yarn/global/node_modules');
    expect(releaseTree(`/home/u/.local/share/pnpm/global/5/.pnpm/web@1/${web}`, 'pnpm')).toBe('/home/u/.local/share/pnpm/global');
    expect(releaseTree(`/home/u/.local/share/pnpm/global/v11/abc/${web}`, 'pnpm')).toBe('/home/u/.local/share/pnpm/global');
    expect(releaseTree(`/home/global/${web}`, 'pnpm')).toBe('/home/global/node_modules');
  });

  it('discards the waiting release once another package in the shared folder changed', () => {
    const release = openRetainedRelease(packagePath, 'bun');
    expect(release.retain()).toBe(true);
    expect(spawnSync('/bin/sh', ['-c', installCommand()]).status).toBe(0);
    expect(release.stash('2.0.0')).toBe(true);
    expect(release.isReady('2.0.0')).toBe(true);
    expect(release.isReady('3.0.0')).toBe(false);
    const later = new Date(Date.now() + 5000);
    fs.mkdirSync(path.join(root, 'lib', 'node_modules', 'other'));
    fs.utimesSync(path.join(root, 'lib', 'node_modules'), later, later);
    expect(release.isReady('2.0.0')).toBe(false);
  });
});

describe('release lock', () => {
  const lockPath = () => path.join(root, 'lock');
  const ownedByDeadProcess = (unitArgs) => {
    const { pid } = spawnSync('true');
    fs.writeFileSync(lockPath(), JSON.stringify({ pid, processStart: '1', unitArgs }));
  };
  afterEach(() => vi.unstubAllEnvs());

  it('takes over a lock whose process is gone and leaves no other files', () => {
    ownedByDeadProcess(null);
    const lock = createReleaseLock(lockPath());
    expect(lock.acquire()).toBe(true);
    expect(createReleaseLock(lockPath()).acquire()).toBe(false);
    lock.release();
    expect(fs.readdirSync(root)).toEqual(['lib']);
  });

  it('waits for the unit of a server that stopped midway', () => {
    const bin = path.join(root, 'bin');
    fs.mkdirSync(bin);
    vi.stubEnv('PATH', `${bin}:${process.env.PATH}`);
    const systemctl = (body) => fs.writeFileSync(path.join(bin, 'systemctl'), `#!/bin/sh\n${body}\n`, { mode: 0o755 });
    ownedByDeadProcess(['--user', 'openchamber-update-1.service']);
    systemctl('echo active');
    expect(createReleaseLock(lockPath()).acquire()).toBe(false);
    systemctl('exit 1');
    expect(createReleaseLock(lockPath()).acquire()).toBe(false);
    systemctl('echo inactive');
    expect(createReleaseLock(lockPath()).acquire()).toBe(true);
  });

  it('does not release a lock another owner took', () => {
    const lock = createReleaseLock(lockPath());
    lock.acquire();
    fs.writeFileSync(lockPath(), '{}');
    lock.release();
    expect(fs.existsSync(lockPath())).toBe(true);
  });
});
