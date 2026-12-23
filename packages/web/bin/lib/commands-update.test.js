import fs from 'fs';
import http from 'http';
import os from 'os';
import path from 'path';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';

import { createUpdateCommand, runsFromInstall } from './commands-update.js';
import { openRetainedRelease } from '../../server/lib/self-update/retained-release.js';

async function withTempOpenChamberDataDir(fn) {
  const previous = process.env.OPENCHAMBER_DATA_DIR;
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'openchamber-update-test-'));
  process.env.OPENCHAMBER_DATA_DIR = dir;
  try {
    return await fn(dir);
  } finally {
    if (typeof previous === 'string') {
      process.env.OPENCHAMBER_DATA_DIR = previous;
    } else {
      delete process.env.OPENCHAMBER_DATA_DIR;
    }
    fs.rmSync(dir, { recursive: true, force: true });
  }
}

describe('update command', () => {
  it('reports the denied folder before trying to stop a running server', async () => {
    const message = "Can't write to /usr/local/bin.\nRun the update as root: sudo openchamber update";
    const executeUpdate = vi.fn();
    const serveCommand = vi.fn();
    let shutdownRequests = 0;
    const server = http.createServer((_req, res) => {
      shutdownRequests += 1;
      res.writeHead(503).end();
    });
    await new Promise(resolve => server.listen(0, '127.0.0.1', resolve));
    try {
      const { port } = server.address();
      const updateCommand = createUpdateCommand({
        packageManagerPath: '/fake/package-manager.js',
        serveCommand,
        // A null pid lets a regression reach the HTTP shutdown path without
        // signalling any process on the machine.
        discoverInstances: async () => [{ port, pid: null, host: '127.0.0.1' }],
        startupService: { findInstance: () => null, restart: vi.fn() },
        importFromFilePath: async () => ({
          checkForUpdates: async () => ({ available: true, version: '2.8.2' }),
          detectPackageManager: () => 'npm',
          getNpmUpdatePermissionError: () => ({ directory: '/usr/local/bin', message }),
          getCurrentVersion: () => '2.8.1',
          executeUpdate,
        }),
      });
      await expect(updateCommand({ json: true })).rejects.toThrow(message);
      expect(shutdownRequests).toBe(0);
      expect(executeUpdate).not.toHaveBeenCalled();
      expect(serveCommand).not.toHaveBeenCalled();
    } finally {
      await new Promise(resolve => server.close(resolve));
    }
  });

  it('uses the package-manager helpers on the update-available path', async () => {
    await withTempOpenChamberDataDir(async () => {
      const originalWrite = process.stdout.write;
      process.stdout.write = vi.fn(() => true);
      const executeUpdate = vi.fn(() => ({ success: true, exitCode: 0 }));
      const updateCommand = createUpdateCommand({
        packageManagerPath: '/fake/package-manager.js',
        serveCommand: vi.fn(),
        importFromFilePath: vi.fn(async () => ({
          checkForUpdates: vi.fn(async () => ({ available: true, version: '9.9.9' })),
          detectPackageManager: vi.fn(() => 'npm'),
          getNpmUpdatePermissionError: () => null,
          executeUpdate,
          getCurrentVersion: vi.fn(() => '1.0.0'),
        })),
      });

      try {
        await updateCommand({ json: true });

        expect(executeUpdate).toHaveBeenCalledWith('npm', { silent: true, targetVersion: '9.9.9' });
      } finally {
        process.stdout.write = originalWrite;
      }
    });
  });

  describe('with the startup service running', () => {
    const serviceInstance = {
      pid: 4242,
      port: 3000,
      pidFilePath: '/fake/pid',
      instanceFilePath: '/fake/instance',
      launchMode: 'foreground',
    };

    async function runUpdate({
      serviceVersionReached,
      instances = [serviceInstance],
      serviceInstance: found = serviceInstance,
      findInstance = (running) => (running.includes(found) ? found : null),
      restart = () => {},
      isUnanswered = () => false,
      readServiceShells = async () => ({ state: 'idle', unit: 'openchamber.service' }),
      openRelease = () => null,
      onInstall = () => {},
      installResult = { success: true, exitCode: 0 },
      serveCommand: providedServeCommand,
      options = {},
    }) {
      const calls = [];
      const servedNodeBinaries = [];
      const serveCommand = providedServeCommand ?? vi.fn(async () => {
        servedNodeBinaries.push(process.env.OPENCHAMBER_NODE_BINARY);
        return 1;
      });
      const updateCommand = createUpdateCommand({
        packageManagerPath: '/fake/package-manager.js',
        serveCommand,
        discoverInstances: vi.fn(async () => instances),
        readServiceShells: readServiceShells ?? undefined,
        openRelease,
        startupService: {
          findInstance,
          isUnanswered,
          restart: async (instance) => {
            calls.push(`restart ${instance.pid}`);
            await restart();
          },
        },
        waitForVersion: vi.fn(async (_instance, version) => {
          calls.push(`wait ${version}`);
          return serviceVersionReached;
        }),
        importFromFilePath: vi.fn(async () => ({
          checkForUpdates: vi.fn(async () => ({ available: true, version: '9.9.9' })),
          detectPackageManager: vi.fn(() => 'pnpm'),
          getNpmUpdatePermissionError: () => null,
          executeUpdate: vi.fn(() => {
            calls.push('install');
            onInstall();
            return installResult;
          }),
          getCurrentVersion: vi.fn(() => '1.0.0'),
        })),
      });
      return withTempOpenChamberDataDir(async () => {
        const originalWrite = process.stdout.write;
        process.stdout.write = vi.fn(() => true);
        try {
          const error = await updateCommand({ json: true, ...options }).then(() => null, (failure) => failure);
          return { calls, serveCommand, error, servedNodeBinaries };
        } finally {
          process.stdout.write = originalWrite;
        }
      });
    }

    it('lets the service manager restart it once the install is done', async () => {
      const { calls, serveCommand, error } = await runUpdate({ serviceVersionReached: true });

      expect(error).toBeNull();
      expect(calls).toEqual(['install', 'restart 4242', 'wait 9.9.9']);
      expect(serveCommand).not.toHaveBeenCalled();
    });

    for (const state of ['busy', 'unknown']) {
      it(`protects a ${state} foreground server when the service manager is unreachable`, async () => {
        const result = await runUpdate({ serviceInstance: null, instances: [{ ...serviceInstance, pid: null, port: 1 }], readServiceShells: async () => ({ state, unit: null }) });
        expect(result.error?.message).toMatch(/shell command/);
        expect(result.calls).toEqual([]);
        expect(result.serveCommand).not.toHaveBeenCalled();
      });

      it(`leaves every instance alone when the service shell state is ${state}`, async () => {
        const manual = { ...serviceInstance, port: 1, pid: null };
        const result = await runUpdate({ instances: [manual, serviceInstance], readServiceShells: async () => ({ state, unit: null }) });
        expect(result.error?.message).toMatch(/shell command/);
        expect(result.calls).toEqual([]);
        expect(result.serveCommand).not.toHaveBeenCalled();
      });
    }

    describe('on Linux, with real files', () => {
      let root;
      let packagePath;
      const live = () => fs.readFileSync(path.join(packagePath, 'lazy.js'), 'utf8');
      const service = { ...serviceInstance, pid: process.pid };
      const shells = (...states) => {
        const read = vi.fn();
        for (const state of states) read.mockResolvedValueOnce({ state, unit: 'openchamber@wsl.service' });
        return read;
      };
      const update = (input) => runUpdate({
        serviceVersionReached: true,
        serviceInstance: service,
        instances: [service],
        openRelease: () => openRetainedRelease(packagePath, 'npm'),
        onInstall: () => {
          fs.rmSync(packagePath, { recursive: true });
          fs.mkdirSync(packagePath);
          fs.writeFileSync(path.join(packagePath, 'lazy.js'), 'new');
        },
        ...input,
      });

      beforeEach(() => {
        root = fs.mkdtempSync(path.join(os.tmpdir(), 'oc-update-release-'));
        packagePath = path.join(root, 'node_modules', '@openchamber', 'web');
        fs.mkdirSync(packagePath, { recursive: true });
        fs.writeFileSync(path.join(packagePath, 'lazy.js'), 'old');
      });

      afterEach(() => fs.rmSync(root, { recursive: true, force: true }));

      for (const state of ['busy', 'unknown']) {
        it(`keeps the service on its own files after a late ${state} state, then restarts without reinstalling`, async () => {
          const held = await update({ readServiceShells: shells('idle', state) });
          expect(held.error?.message).toMatch(/Update installed.*openchamber@wsl\.service.*openchamber update/);
          expect(held.calls).toEqual(['install']);
          expect(live()).toBe('old');

          const seen = [];
          const retried = await update({ readServiceShells: shells('idle', 'idle'), restart: () => { seen.push(live()); } });
          expect(retried.error).toBeNull();
          expect(retried.calls).toEqual([`restart ${process.pid}`, 'wait 9.9.9']);
          expect(seen).toEqual(['new']);
          expect(fs.readdirSync(path.dirname(packagePath))).toEqual(['web']);
        });
      }

      it('puts the old files back when the service restart fails and the server is still alive', async () => {
        const { error } = await update({ readServiceShells: shells('idle', 'idle'), restart: () => { throw new Error('Job canceled'); } });
        expect(error?.message).toBe('Job canceled');
        expect(live()).toBe('old');
      });

      it('returns every instance to the old version when a command starts while the others restart', async () => {
        const daemon = { pid: 999999, port: 1, pidFilePath: '/fake/pid', instanceFilePath: '/fake/instance', launchMode: 'daemon' };
        const served = [];
        const { calls, error } = await update({
          instances: [daemon, service],
          readServiceShells: shells('idle', 'idle', 'busy'),
          serveCommand: vi.fn(async () => { served.push(live()); return 1; }),
        });
        expect(error?.message).toMatch(/shell command is running/);
        expect(calls).toEqual(['install']);
        expect(served).toEqual(['new', 'old']);
        expect(live()).toBe('old');
      });

      it('stops before touching anything while another update holds the folder', async () => {
        const other = openRetainedRelease(packagePath, 'npm').lock;
        other.acquire();
        const { calls, error } = await update({ readServiceShells: shells('idle') });
        expect(error?.message).toBe('An update is already running.');
        expect(calls).toEqual([]);
        expect(other.acquire()).toBe(false);
        other.release();
      });

      it('stops for another update even when discovery found no server', async () => {
        const other = openRetainedRelease(packagePath, 'npm').lock;
        other.acquire();
        const { calls, error } = await update({ serviceInstance: null, instances: [] });
        expect(error?.message).toBe('An update is already running.');
        expect(calls).toEqual([]);
        other.release();
      });

      it('stops when the service runs but did not answer discovery', async () => {
        const { calls, error } = await update({ serviceInstance: null, instances: [], isUnanswered: () => true });
        expect(error?.message).toMatch(/running from this installation.*OPENCHAMBER_DATA_DIR/);
        expect(calls).toEqual([]);
        expect(live()).toBe('old');
      });

      it('recognizes a service of this installation without its PID file and ignores another installation', async () => {
        const other = path.join(root, 'other', 'web');
        const bin = path.join(root, 'bin');
        for (const folder of [other, bin]) fs.mkdirSync(folder, { recursive: true });
        fs.writeFileSync(path.join(other, 'lazy.js'), 'other');
        fs.symlinkSync(path.join(packagePath, 'lazy.js'), path.join(bin, 'openchamber'));
        const proc = path.join(root, 'proc');
        const service = path.join(proc, '4242');
        fs.mkdirSync(service, { recursive: true });
        fs.symlinkSync(root, path.join(service, 'cwd'));
        const updateWhileRunning = (script) => {
          fs.writeFileSync(path.join(service, 'cmdline'), ['/usr/bin/node', script, 'serve', '--foreground', ''].join('\0'));
          return update({ serviceInstance: null, instances: [], isUnanswered: () => runsFromInstall(4242, packagePath, proc) });
        };

        for (const script of [path.join(packagePath, 'lazy.js'), path.join(bin, 'openchamber')]) {
          const { calls, error } = await updateWhileRunning(script);
          expect(error?.message).toMatch(/running from this installation/);
          expect(calls).toEqual([]);
        }
        const { calls, error } = await updateWhileRunning(path.join(other, 'lazy.js'));
        expect(error).toBeNull();
        expect(calls).toEqual(['install']);
      });

      it('restores the old files when the installer fails', async () => {
        const { error } = await update({
          readServiceShells: shells('idle'),
          installResult: { success: false, exitCode: 1, error: 'Package manager exited with code 1' },
        });
        expect(error?.message).toMatch(/still running/);
        expect(live()).toBe('old');
      });
    });

    describe('reading the shell state from the server', () => {
      // The server listens on ::1 only, so a request to the default host cannot reach it.
      async function updateAgainst(answer, options) {
        const requests = [];
        const server = http.createServer((req, res) => {
          requests.push(`${req.method} ${req.url}`);
          const [status, body, headers] = req.url === '/api/system/info'
            ? [200, { runtime: 'cli', pid: process.pid }]
            : answer(req);
          res.writeHead(status, { 'content-type': 'application/json', ...headers }).end(JSON.stringify(body));
        });
        await new Promise((resolve) => server.listen(0, '::1', resolve));
        const platform = vi.spyOn(process, 'platform', 'get').mockReturnValue('linux');
        const service = { ...serviceInstance, pid: process.pid, port: server.address().port, host: '::1' };
        try {
          const result = await runUpdate({ serviceVersionReached: true, serviceInstance: service, instances: [service], readServiceShells: null, options });
          return { ...result, requests };
        } finally {
          platform.mockRestore();
          await new Promise((resolve) => server.close(resolve));
        }
      }
      const idle = { pid: process.pid, unit: 'openchamber.service', state: 'idle' };

      it('uses the host discovery confirmed', async () => {
        const { error, calls } = await updateAgainst(() => [200, idle]);
        expect(error).toBeNull();
        expect(calls).toEqual(['install', `restart ${process.pid}`, 'wait 9.9.9']);
      });

      it('signs in on that host and names a failed sign-in', async () => {
        const answer = (req) => {
          if (req.url === '/auth/session') return [200, {}, { 'set-cookie': 'oc_ui_session=ok; Path=/' }];
          return req.headers.cookie ? [200, idle] : [401, { error: 'UI authentication required' }];
        };
        const signedIn = await updateAgainst(answer, { uiPassword: 'secret', explicitUiPassword: true });
        expect(signedIn.error).toBeNull();
        expect(signedIn.requests).toContain('POST /auth/session');

        const refused = await updateAgainst(answer);
        expect(refused.error?.message).toMatch(/Could not sign in.*--ui-password/);
        expect(refused.calls).toEqual([]);
      });

      it('tells an older server from an unavailable OpenCode', async () => {
        const older = await updateAgainst(() => [404, { error: 'Not found' }]);
        expect(older.error?.message).toMatch(/older version.*systemctl --user restart openchamber\.service/);
        expect(older.calls).toEqual([]);
        const unavailable = await updateAgainst(() => [200, { ...idle, state: 'unknown' }]);
        expect(unavailable.error?.message).toMatch(/Check the OpenCode connection/);
        expect(unavailable.calls).toEqual([]);
      });

      it('names the unit the server reported when the late check is unclear', async () => {
        const unit = 'openchamber@wsl.service';
        const answers = [{ ...idle, unit }, { ...idle, unit, state: 'unknown' }];
        const { error, calls } = await updateAgainst(() => [200, answers.shift()]);
        expect(error?.message).toMatch(/Could not check openchamber@wsl\.service/);
        expect(calls).toEqual(['install']);
      });
    });

    it('fails when the service does not come back on the new version', async () => {
      const { error } = await runUpdate({ serviceVersionReached: false });

      expect(error?.message).toMatch(/not running 9\.9\.9.*openchamber startup enable/);
    });

    it('fails when the service restart fails', async () => {
      const { calls, error } = await runUpdate({
        serviceVersionReached: true,
        restart: () => {
          throw new Error('The startup server did not exit');
        },
      });

      expect(error?.message).toMatch(/did not exit/);
      expect(calls).toEqual(['install', 'restart 4242']);
    });

    it('stops before touching anything when it cannot tell which server is the service', async () => {
      // Stopping an instance starts with a shutdown request to its port.
      const shutdownRequest = vi.fn((_request, response) => response.end());
      const server = http.createServer(shutdownRequest);
      await new Promise((resolve) => server.listen(0, '127.0.0.1', resolve));
      const manual = { ...serviceInstance, pid: 999999, port: server.address().port, host: '127.0.0.1' };
      try {
        const { calls, serveCommand, error } = await runUpdate({
          serviceVersionReached: true,
          instances: [serviceInstance, manual],
          findInstance: () => {
            throw new Error('Could not tell which running server belongs to the startup task');
          },
        });

        expect(error?.message).toMatch(/Could not tell/);
        expect(calls).toEqual([]);
        expect(shutdownRequest).not.toHaveBeenCalled();
        expect(serveCommand).not.toHaveBeenCalled();
      } finally {
        server.close();
      }
    });

    it('restarts the service and a manual foreground server each their own way', async () => {
      // The Windows case: the running task and a manual server share the
      // foreground launch mode. Only the manual one is stopped and served.
      const manual = { ...serviceInstance, pid: 999999, port: 1 };
      const { calls, serveCommand, error } = await runUpdate({
        serviceVersionReached: true,
        instances: [manual, serviceInstance],
      });

      expect(error).toBeNull();
      expect(calls).toEqual(['install', 'restart 4242', 'wait 9.9.9']);
      expect(serveCommand).toHaveBeenCalledTimes(1);
      expect(serveCommand.mock.calls[0][0]).toMatchObject({ port: 1 });
    });

    it('starts a daemon instance again itself', async () => {
      // Nothing outside the CLI restarts a daemon, so the update still brings
      // it back after the install. Port 1 and a pid past any real range keep
      // the shutdown attempt from touching this machine.
      const daemon = {
        pid: 999999,
        port: 1,
        pidFilePath: '/fake/pid',
        instanceFilePath: '/fake/instance',
        launchMode: 'daemon',
      };
      const { calls, serveCommand, error } = await runUpdate({
        serviceVersionReached: true,
        instances: [daemon],
        serviceInstance: null,
      });

      expect(error).toBeNull();
      expect(calls).toEqual(['install']);
      expect(serveCommand).toHaveBeenCalledTimes(1);
      expect(serveCommand.mock.calls[0][0]).toMatchObject({ port: 1, explicitPort: true });
    });

    it('starts a daemon instance again with the launch settings it was started with', async () => {
      const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'oc-update-instance-'));
      const instanceFilePath = path.join(dir, 'openchamber-1.json');
      fs.writeFileSync(instanceFilePath, JSON.stringify({ port: 1, launchMode: 'daemon', apiOnly: true, launchEnv: { OPENCHAMBER_NODE_BINARY: '/opt/node22/bin/node' } }));
      try {
        const previous = process.env.OPENCHAMBER_NODE_BINARY;
        process.env.OPENCHAMBER_NODE_BINARY = '/from/the/updating/shell';
        const { serveCommand, error, servedNodeBinaries } = await runUpdate({
          serviceVersionReached: true,
          instances: [{ pid: 999999, port: 1, pidFilePath: '/fake/pid', instanceFilePath, launchMode: 'daemon' }],
          serviceInstance: null,
        });
        expect(error).toBeNull();
        expect(serveCommand.mock.calls[0][0]).toMatchObject({ port: 1, apiOnly: true });
        expect(servedNodeBinaries).toEqual(['/opt/node22/bin/node']);
        expect(process.env.OPENCHAMBER_NODE_BINARY).toBe('/from/the/updating/shell');
        if (previous === undefined) delete process.env.OPENCHAMBER_NODE_BINARY;
        else process.env.OPENCHAMBER_NODE_BINARY = previous;
      } finally {
        fs.rmSync(dir, { recursive: true, force: true });
      }
    });

    it('brings the stopped instances back on the installed version when the install fails', async () => {
      const daemon = {
        pid: 999999,
        port: 1,
        pidFilePath: '/fake/pid',
        instanceFilePath: '/fake/instance',
        launchMode: 'daemon',
      };
      const { calls, serveCommand, error } = await runUpdate({
        serviceVersionReached: true,
        instances: [daemon, serviceInstance],
        installResult: { success: false, exitCode: 1, error: 'Package manager exited with code 1' },
      });

      expect(error?.message).toBe('Package manager exited with code 1. OpenChamber 1.0.0 is still running.');
      expect(serveCommand).toHaveBeenCalledTimes(1);
      expect(serveCommand.mock.calls[0][0]).toMatchObject({ port: 1, explicitPort: true });
      // The service was never stopped, so it is not restarted either.
      expect(calls).toEqual(['install']);
    });

    it('keeps the install failure in the message when an instance does not start again', async () => {
      const daemon = (port) => ({ pid: 999999, port, pidFilePath: '/fake/pid', instanceFilePath: '/fake/instance', launchMode: 'daemon' });
      const serveCommand = vi.fn(async ({ port }) => {
        if (port === 1) throw new Error('Port 1 is already in use');
      });
      const { error } = await runUpdate({
        serviceVersionReached: true,
        instances: [daemon(1), daemon(2)],
        serviceInstance: null,
        serveCommand,
        installResult: { success: false, exitCode: 1, error: 'Package manager exited with code 1' },
      });

      expect(error?.message).toBe('Package manager exited with code 1. OpenChamber 1.0.0 is still installed, but did not start again on port 1. Run openchamber serve to start it.');
      expect(serveCommand).toHaveBeenCalledTimes(2);
    });

    it('starts a foreground instance itself when no service owns it', async () => {
      // A manual `serve --foreground` has no manager behind it; treating it as
      // the service would stop it and never bring it back.
      const manual = { ...serviceInstance, pid: 999999, port: 1 };
      const { calls, serveCommand, error } = await runUpdate({
        serviceVersionReached: true,
        instances: [manual],
        serviceInstance: null,
      });

      expect(error).toBeNull();
      expect(calls).toEqual(['install']);
      expect(serveCommand).toHaveBeenCalledTimes(1);
    });
  });

  it('surfaces the installed-version verification failure', async () => {
    await withTempOpenChamberDataDir(async () => {
      const originalWrite = process.stdout.write;
      process.stdout.write = vi.fn(() => true);
      const executeUpdate = vi.fn(() => ({
        success: false,
        exitCode: 0,
        error: 'Installed @openchamber/web version 1.0.0 does not match target 9.9.9.',
      }));
      const updateCommand = createUpdateCommand({
        packageManagerPath: '/fake/package-manager.js',
        serveCommand: vi.fn(),
        importFromFilePath: vi.fn(async () => ({
          checkForUpdates: vi.fn(async () => ({ available: true, version: '9.9.9' })),
          detectPackageManager: vi.fn(() => 'npm'),
          getNpmUpdatePermissionError: () => null,
          executeUpdate,
          getCurrentVersion: vi.fn(() => '1.0.0'),
        })),
      });

      try {
        await expect(updateCommand({ json: true })).rejects.toThrow(/does not match target 9\.9\.9/);
        expect(executeUpdate).toHaveBeenCalledWith('npm', { silent: true, targetVersion: '9.9.9' });
      } finally {
        process.stdout.write = originalWrite;
      }
    });
  });
});
