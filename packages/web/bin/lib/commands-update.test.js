import fs from 'fs';
import http from 'http';
import os from 'os';
import path from 'path';
import { describe, expect, it, vi } from 'vitest';

import { createUpdateCommand } from './commands-update.js';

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
      installResult = { success: true, exitCode: 0 },
      serveCommand: providedServeCommand,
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
        startupService: {
          findInstance,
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
            return installResult;
          }),
          getCurrentVersion: vi.fn(() => '1.0.0'),
        })),
      });
      return withTempOpenChamberDataDir(async () => {
        const originalWrite = process.stdout.write;
        process.stdout.write = vi.fn(() => true);
        try {
          const error = await updateCommand({ json: true }).then(() => null, (failure) => failure);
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
