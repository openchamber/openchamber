import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import express from 'express';
import realFs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import request from 'supertest';

vi.mock('child_process', () => ({
  execFile: vi.fn(),
  spawn: vi.fn(),
  spawnSync: vi.fn(),
}));

vi.mock('../package-manager.js', () => ({
  checkForUpdates: vi.fn(),
  getUpdateCommand: vi.fn(),
  detectPackageManagerDetails: vi.fn(),
  getNpmUpdatePermissionError: vi.fn(),
  isUnmanagedInstall: vi.fn(),
  fetchRequiredOpenCodeVersion: vi.fn(),
  getCurrentVersion: vi.fn(),
}));

const childProcess = await import('child_process');
const { spawnSync: runShell } = await vi.importActual('child_process');
const packageManager = await import('../package-manager.js');
const { registerOpenChamberRoutes } = await import('./openchamber-routes.js');

const createApp = ({
  environment = {},
  storedOptions = {},
  desktopUpdater,
  platform = 'linux',
  execPath = '/usr/bin/node',
  plistExists = false,
  openCodeVersion = '2.2.6',
  uid = 1000,
  openchamberDataDir = '/tmp/openchamber',
  isHubCaller = async () => false,
} = {}) => {
  const app = express();
  const dependencies = {
    fs: {
      existsSync: vi.fn((targetPath) => {
        if (typeof targetPath === 'string' && targetPath.endsWith('dev.openchamber.web.plist')) {
          return plistExists;
        }
        return false;
      }),
      mkdirSync: vi.fn(),
      rmSync: vi.fn(),
      writeFileSync: vi.fn(),
      openSync: vi.fn(() => 7),
      closeSync: vi.fn(),
      promises: {
        readFile: vi.fn(async () => JSON.stringify({
          launchMode: 'foreground',
          port: 7897,
          ...storedOptions,
        })),
      },
    },
    os: {
      homedir: () => '/home/test',
    },
    path,
    process: {
      env: environment,
      platform,
      execPath,
      exit: vi.fn(),
      getuid: () => uid,
    },
    server: {
      address: () => ({ port: 7897 }),
      close: vi.fn(),
    },
    openchamberDataDir,
    gracefulShutdown: vi.fn(async () => {}),
    cliEntry: '/opt/openchamber/bin/cli.js',
    modelsDevApiUrl: 'https://models.example.test',
    modelsMetadataCacheTtl: 0,
    readSettingsFromDiskMigrated: vi.fn(),
    fetchFreeZenModels: vi.fn(),
    getCachedZenModels: vi.fn(),
    desktopUpdater,
    getOpenCodeCompatibility: vi.fn(async () => ({ version: openCodeVersion })),
    isHubCaller,
  };

  registerOpenChamberRoutes(app, dependencies);
  return { app, dependencies };
};

it.each([
  [undefined, undefined, false],
  [undefined, '1', true],
  ['1', undefined, true],
  ['1', '0', false],
])('reports the tour preference for dev=%s, skip=%s', async (dev, skip, expected) => {
  const environment = { OPENCHAMBER_ALLOW_DEV_ORIGINS: dev, OPENCHAMBER_SKIP_ONBOARDING: skip };
  const { body } = await request(createApp({ environment }).app).get('/api/openchamber/enterprise-policy').expect(200);
  expect(body.skipOnboarding).toBe(expected);
});

beforeEach(() => {
  packageManager.checkForUpdates.mockResolvedValue({
    available: true,
    version: '1.17.1',
  });
  packageManager.detectPackageManagerDetails.mockReturnValue({
    packageManager: 'npm',
  });
  packageManager.getUpdateCommand.mockReturnValue('npm install -g @openchamber/web@latest');
  packageManager.getNpmUpdatePermissionError.mockReturnValue(null);
  packageManager.isUnmanagedInstall.mockReturnValue(false);
  packageManager.fetchRequiredOpenCodeVersion.mockResolvedValue(null);
  packageManager.getCurrentVersion.mockReturnValue('1.17.0');
});

afterEach(() => {
  vi.clearAllTimers();
  vi.useRealTimers();
  vi.restoreAllMocks();
  vi.clearAllMocks();
});

describe('OpenChamber update requested by a paired hub', () => {
  const fromHub = async (req) => req.headers.authorization === 'Bearer oc_client_hub';

  it('checks without reporting usage', async () => {
    const { app } = createApp({ storedOptions: { launchMode: 'daemon' }, isHubCaller: fromHub });
    await request(app).get('/api/openchamber/update-check?appType=web&reportUsage=true').set('Authorization', 'Bearer oc_client_hub').expect(200);
    expect(packageManager.checkForUpdates).toHaveBeenLastCalledWith(expect.objectContaining({ reportUsage: false }));
    await request(app).get('/api/openchamber/update-check?appType=web&reportUsage=true').expect(200);
    expect(packageManager.checkForUpdates).toHaveBeenLastCalledWith(expect.objectContaining({ reportUsage: true }));
  });

  it('refuses a hub in enterprise mode and keeps the local update', async () => {
    vi.stubEnv('OPENCHAMBER_ENTERPRISE_MODE', '1');
    try {
      const { app } = createApp({ storedOptions: { launchMode: 'daemon' }, isHubCaller: fromHub });
      for (const call of [
        request(app).get('/api/openchamber/update-check?appType=web'),
        request(app).post('/api/openchamber/update-install'),
      ]) {
        const answer = await call.set('Authorization', 'Bearer oc_client_hub').expect(403);
        expect(answer.body.code).toBe('enterprise_mode');
      }
      expect(packageManager.checkForUpdates).not.toHaveBeenCalled();
      expect(childProcess.spawn).not.toHaveBeenCalled();
      await request(app).get('/api/openchamber/update-check?appType=web').expect(200);
    } finally {
      vi.unstubAllEnvs();
    }
  });
});

it('returns npm permission guidance before touching the previous update status or queuing an install', async () => {
  const directory = '/usr/local/bin';
  const message = `Can't write to ${directory}.\nRun the update as root: sudo openchamber update`;
  packageManager.getNpmUpdatePermissionError.mockReturnValueOnce({ directory, message });
  const { app, dependencies } = createApp({ storedOptions: { launchMode: 'daemon' } });

  await request(app).post('/api/openchamber/update-install').expect(409, {
    code: 'UPDATE_NPM_PERMISSION_DENIED', directory, error: message,
  });
  expect(dependencies.fs.rmSync).not.toHaveBeenCalled();
  expect(childProcess.spawn).not.toHaveBeenCalled();
  expect(childProcess.spawnSync).not.toHaveBeenCalled();
  expect(dependencies.process.exit).not.toHaveBeenCalled();
});

describe('OpenChamber desktop host update route', () => {
  it('reports a restart rejection until the user retries installation', async () => {
    const desktopUpdater = {
      check: vi.fn(async () => ({ available: true, currentVersion: '1.17.0', version: '1.17.1' })),
      install: vi.fn(async () => ({ available: true, version: '1.17.1' })),
      restart: vi.fn().mockRejectedValueOnce(new Error('Signature rejected')).mockResolvedValue(undefined),
    };
    const { app } = createApp({ environment: { OPENCHAMBER_RUNTIME: 'desktop' }, desktopUpdater });
    const logError = vi.spyOn(console, 'error').mockImplementation(() => {});

    await request(app).post('/api/openchamber/update-install').expect(200);
    await new Promise(resolve => setImmediate(resolve));
    await request(app).get('/api/openchamber/update-check?appType=web&reportUsage=false&updateStatus=true').expect(503, {
      code: 'DESKTOP_UPDATE_RESTART_FAILED', error: 'Signature rejected',
    });
    expect(desktopUpdater.check).not.toHaveBeenCalled();
    expect(logError).toHaveBeenCalledOnce();
    // Availability remains reachable after a browser reload, so users can retry.
    await request(app).get('/api/openchamber/update-check?appType=web&reportUsage=false').expect(200);

    await request(app).post('/api/openchamber/update-install').expect(200);
    await new Promise(resolve => setImmediate(resolve));
    const response = await request(app).get('/api/openchamber/update-check?appType=web&reportUsage=false').expect(200);
    expect(response.body.currentVersion).toBe('1.17.0');
    expect(response.body.updateOwner).toBe('electron-updater');
    expect(packageManager.checkForUpdates).not.toHaveBeenCalled();
  });

  it('rejects native checks without a bridge and preserves explicit non-web checks', async () => {
    const { app } = createApp({ environment: { OPENCHAMBER_RUNTIME: 'desktop' } });
    await request(app).get('/api/openchamber/update-check?appType=web').expect(503, {
      available: false, code: 'DESKTOP_UPDATER_UNAVAILABLE', error: 'The desktop updater is not available.',
    });
    expect(packageManager.checkForUpdates).not.toHaveBeenCalled();
    await request(app).get('/api/openchamber/update-check?appType=desktop-electron').expect(200);
    expect(packageManager.checkForUpdates).toHaveBeenCalledOnce();
  });

  it('uses electron-updater to check for Web client updates', async () => {
    const desktopUpdater = {
      check: vi.fn(async () => ({
        available: true,
        currentVersion: '1.17.0',
        version: '1.17.1',
      })),
      install: vi.fn(),
      restart: vi.fn(),
    };
    const { app } = createApp({
      environment: {
        OPENCHAMBER_RUNTIME: 'desktop',
      },
      desktopUpdater,
    });

    await request(app)
      .get('/api/openchamber/update-check?appType=web&reportUsage=false')
      .expect(200, {
        available: true,
        currentVersion: '1.17.0',
        version: '1.17.1',
        packageManager: 'electron',
        updateOwner: 'electron-updater',
      });

    expect(desktopUpdater.check).toHaveBeenCalledOnce();
    expect(packageManager.checkForUpdates).not.toHaveBeenCalled();
  });

  it.each([
    ['a desktop release ahead of npm', '2.9.1', '2.10.0'],
    ['a Canary build', '2.10.0', '2.10.1-canary.20261219.64'],
  ])('passes on %s offered by a host whose desktop app is closed, without asking npm', async (_name, currentVersion, version) => {
    packageManager.checkForUpdates.mockResolvedValue({ available: false, currentVersion });
    const desktopUpdater = {
      check: vi.fn(async () => ({ available: true, currentVersion, version, installBlocked: 'desktop-host' })),
      install: vi.fn(),
      restart: vi.fn(),
    };
    const { app } = createApp({ environment: { OPENCHAMBER_RUNTIME: 'desktop' }, desktopUpdater });

    await request(app).get('/api/openchamber/update-check?appType=web').expect(200, {
      available: true,
      currentVersion,
      version,
      installBlocked: 'desktop-host',
      packageManager: 'electron',
      updateOwner: 'electron-updater',
    });
    expect(packageManager.checkForUpdates).not.toHaveBeenCalled();
  });

  it('answers a failed desktop release lookup with an error, not with "up to date"', async () => {
    const failure = 'Unable to check for updates (HTTP 504)';
    const desktopUpdater = {
      check: vi.fn(async () => { throw new Error(failure); }),
      install: vi.fn(),
      restart: vi.fn(),
    };
    const { app } = createApp({ environment: { OPENCHAMBER_RUNTIME: 'desktop' }, desktopUpdater });
    vi.spyOn(console, 'error').mockImplementation(() => {});

    const response = await request(app).get('/api/openchamber/update-check?appType=web').expect(500);
    expect(response.body.error).toBe(failure);
    expect(packageManager.checkForUpdates).not.toHaveBeenCalled();
  });

  it('installs through electron-updater and restarts after responding', async () => {
    const desktopUpdater = {
      check: vi.fn(),
      install: vi.fn(async () => ({
        available: true,
        version: '1.17.1',
      })),
      restart: vi.fn(),
    };
    const { app } = createApp({
      environment: {
        OPENCHAMBER_RUNTIME: 'desktop',
      },
      desktopUpdater,
    });

    await request(app)
      .post('/api/openchamber/update-install')
      .expect(200, {
        success: true,
        message: 'Desktop update downloaded, host will restart shortly',
        version: '1.17.1',
        packageManager: 'electron',
        updateOwner: 'electron-updater',
        autoRestart: true,
        restartManager: 'electron-updater',
      });
    await new Promise((resolve) => setImmediate(resolve));

    expect(desktopUpdater.install).toHaveBeenCalledOnce();
    expect(desktopUpdater.restart).toHaveBeenCalledOnce();
    expect(packageManager.checkForUpdates).not.toHaveBeenCalled();
    expect(packageManager.detectPackageManagerDetails).not.toHaveBeenCalled();
    expect(packageManager.getUpdateCommand).not.toHaveBeenCalled();
    expect(childProcess.spawn).not.toHaveBeenCalled();
    expect(childProcess.spawnSync).not.toHaveBeenCalled();
  });

  it('refuses a remote install the desktop host must run on its own screen, without restarting', async () => {
    const desktopUpdater = {
      check: vi.fn(),
      install: vi.fn(async () => ({ available: true, version: '1.17.1', installBlocked: 'desktop-host' })),
      restart: vi.fn(),
    };
    const { app } = createApp({ environment: { OPENCHAMBER_RUNTIME: 'desktop' }, desktopUpdater });

    await request(app).post('/api/openchamber/update-install').expect(409, {
      code: 'DESKTOP_UPDATE_LOCAL_ONLY',
      error: 'Update OpenChamber on the computer it runs on.',
    });
    await new Promise((resolve) => setImmediate(resolve));

    expect(desktopUpdater.restart).not.toHaveBeenCalled();
  });

  it('fails safely when the Electron updater bridge is unavailable', async () => {
    const { app } = createApp({
      environment: {
        OPENCHAMBER_RUNTIME: 'desktop',
      },
    });

    await request(app)
      .post('/api/openchamber/update-install')
      .expect(503, {
        code: 'DESKTOP_UPDATER_UNAVAILABLE',
        error: 'The desktop updater is not available.',
      });

    expect(packageManager.checkForUpdates).not.toHaveBeenCalled();
    expect(childProcess.spawn).not.toHaveBeenCalled();
  });
});

describe('OpenChamber foreground update route', () => {
  it.each([false, 7, 'daemon', []])('keeps primitive instance documents as missing launch fields: %j', async (document) => {
    const { app, dependencies } = createApp();
    dependencies.fs.promises.readFile.mockResolvedValue(JSON.stringify(document));

    const response = await request(app).get('/api/openchamber/update-check?appType=web').expect(200);

    expect(response.body.installBlocked).toBeUndefined();
  });

  it('keeps the null instance document failure', async () => {
    const { app, dependencies } = createApp();
    dependencies.fs.promises.readFile.mockResolvedValue('null');
    vi.spyOn(console, 'error').mockImplementation(() => {});

    await request(app).get('/api/openchamber/update-check?appType=web').expect(500, {
      available: false,
      error: "Cannot read properties of null (reading 'launchMode')",
    });
  });

  it.each([true, 7, [], {}])('keeps the non-string restart host failure: %j', async (host) => {
    const { app } = createApp({ storedOptions: { launchMode: 'daemon', host } });
    vi.spyOn(console, 'error').mockImplementation(() => {});

    await request(app).post('/api/openchamber/update-install').expect(500, {
      error: 'storedOptions.host.replace is not a function',
    });

    expect(childProcess.spawn).not.toHaveBeenCalled();
  });

  it('passes an unchecked JSON password unchanged to the update child', async () => {
    const { app } = createApp({ storedOptions: { launchMode: 'daemon', uiPassword: { value: 7 } } });
    const spawned = new Promise((resolve) => {
      childProcess.spawn.mockImplementation(() => {
        resolve();
        return { unref: vi.fn() };
      });
    });
    vi.spyOn(console, 'log').mockImplementation(() => {});

    await request(app).post('/api/openchamber/update-install').expect(200);
    await spawned;

    expect(childProcess.spawn).toHaveBeenCalledWith('sh', expect.any(Array), expect.objectContaining({
      env: expect.objectContaining({ OPENCHAMBER_UI_PASSWORD: { value: 7 } }),
    }));
  });

  it('marks an available update as blocked when the foreground server has no service manager', async () => {
    const { app } = createApp();

    const response = await request(app).get('/api/openchamber/update-check?appType=web').expect(200);

    expect(response.body).toMatchObject({ available: true, installBlocked: 'service-manager' });
  });

  it('leaves the update installable for a systemd-owned or daemon server', async () => {
    const systemd = createApp({ environment: { INVOCATION_ID: 'systemd-invocation' } });
    const daemon = createApp({ storedOptions: { launchMode: 'daemon' } });

    for (const { app } of [systemd, daemon]) {
      const response = await request(app).get('/api/openchamber/update-check?appType=web').expect(200);
      expect(response.body.installBlocked).toBeUndefined();
    }
  });

  it('leaves the update installable for a macOS launchd foreground server', async () => {
    const launchd = createApp({
      platform: 'darwin',
      environment: { XPC_SERVICE_NAME: 'dev.openchamber.web' },
      storedOptions: { launchMode: 'foreground' },
      plistExists: true,
    });
    const response = await request(launchd.app).get('/api/openchamber/update-check?appType=web').expect(200);
    expect(response.body.installBlocked).toBeUndefined();
  });

  it('rejects a foreground update when the server is not owned by systemd', async () => {
    const { app } = createApp();

    await request(app)
      .post('/api/openchamber/update-install')
      .expect(409, {
        error: 'Foreground servers must be updated by their service manager. Set OPENCHAMBER_SYSTEMD_UNIT when running under systemd, or run openchamber update and restart the service.',
      });

    expect(childProcess.spawnSync).not.toHaveBeenCalled();
  });

  it('rejects an unsafe systemd unit override before starting an update job', async () => {
    const { app } = createApp({
      environment: {
        INVOCATION_ID: 'systemd-invocation',
        OPENCHAMBER_SYSTEMD_UNIT: 'openchamber.service; rm -rf /',
      },
    });

    await request(app)
      .post('/api/openchamber/update-install')
      .expect(409, {
        error: 'Foreground servers must be updated by their service manager. Set OPENCHAMBER_SYSTEMD_UNIT when running under systemd, or run openchamber update and restart the service.',
      });

    expect(childProcess.spawnSync).not.toHaveBeenCalled();
  });

  it('queues the install in a transient systemd unit and returns its job identifier', async () => {
    vi.spyOn(Date, 'now').mockReturnValue(1_700_000_000_000);
    childProcess.spawnSync.mockReturnValue({ status: 0, stdout: '', stderr: '' });
    const { app } = createApp({
      environment: {
        INVOCATION_ID: 'systemd-invocation',
        MANAGERPID: '1234',
        OPENCHAMBER_SYSTEMD_UNIT: 'openchamber@wsl.service',
        PATH: '/home/syu/.npm-global/bin:/usr/bin:/bin',
      },
    });

    await request(app)
      .post('/api/openchamber/update-install')
      .expect(200, {
        success: true,
        message: 'Update queued; OpenChamber will restart after installation completes',
        version: '1.17.1',
        packageManager: 'npm',
        autoRestart: true,
        restartManager: 'systemd',
        jobId: 'openchamber-update-1700000000000',
        logPath: 'journalctl --user-unit openchamber-update-1700000000000.service',
      });

    expect(childProcess.spawnSync).toHaveBeenCalledWith('systemd-run', [
      '--user',
      '--unit=openchamber-update-1700000000000',
      '--collect',
      '--service-type=exec',
      '--setenv=PATH=/home/syu/.npm-global/bin:/usr/bin:/bin',
      '/bin/sh',
      '-c',
      "set -eu\nnpm install -g @openchamber/web@latest || { : > '/tmp/openchamber/update-install.failed'; exit 1; }\nsystemctl --user restart 'openchamber@wsl.service'",
    ], {
      encoding: 'utf8',
      stdio: ['ignore', 'pipe', 'pipe'],
      timeout: 5000,
    });
  });

  it('queues the install with the system manager for a root system unit, which has no MANAGERPID, into the unit\'s install target', async () => {
    vi.spyOn(Date, 'now').mockReturnValue(1_700_000_000_000);
    childProcess.spawnSync.mockReturnValue({ status: 0, stdout: '', stderr: '' });
    const { app } = createApp({
      uid: 0,
      environment: {
        INVOCATION_ID: 'systemd-invocation',
        PATH: '/usr/bin:/bin',
        HOME: '/root',
        NPM_CONFIG_PREFIX: '/opt/openchamber',
      },
    });

    const response = await request(app).post('/api/openchamber/update-install').expect(200);

    expect(response.body.logPath).toBe('journalctl -u openchamber-update-1700000000000.service');
    expect(childProcess.spawnSync).toHaveBeenCalledWith('systemd-run', [
      '--unit=openchamber-update-1700000000000',
      '--collect',
      '--service-type=exec',
      '--setenv=PATH=/usr/bin:/bin',
      '--setenv=HOME=/root',
      '--setenv=NPM_CONFIG_PREFIX=/opt/openchamber',
      '/bin/sh',
      '-c',
      "set -eu\nnpm install -g @openchamber/web@latest || { : > '/tmp/openchamber/update-install.failed'; exit 1; }\nsystemctl restart 'openchamber.service'",
    ], expect.any(Object));
  });

  it('refuses a system-unit update for a non-root server even when the system manager would accept the job', async () => {
    childProcess.spawnSync.mockReturnValue({ status: 0, stdout: '', stderr: '' });
    const { app, dependencies } = createApp({
      uid: 1000,
      environment: {
        INVOCATION_ID: 'systemd-invocation',
        PATH: '/home/svc/.npm-global/bin:/usr/bin:/bin',
      },
    });

    const response = await request(app).post('/api/openchamber/update-install').expect(409);

    expect(response.body).toEqual({
      code: 'SYSTEM_UNIT_UPDATE_MANUAL',
      error: "OpenChamber runs as a system service (openchamber.service) under a non-root user, so it can't update itself. Update the copy this service runs with the package manager and account that installed it, then run systemctl restart openchamber.service.",
    });
    expect(childProcess.spawnSync).not.toHaveBeenCalled();
    expect(childProcess.spawn).not.toHaveBeenCalled();
    expect(dependencies.gracefulShutdown).not.toHaveBeenCalled();
    expect(dependencies.process.exit).not.toHaveBeenCalled();
  });

  it('rejects foreground update on macOS when launchd plist does not exist', async () => {
    const { app } = createApp({
      platform: 'darwin',
      storedOptions: { launchMode: 'foreground' },
      plistExists: false,
    });

    await request(app)
      .post('/api/openchamber/update-install')
      .expect(409, {
        error: 'Foreground servers must be updated by their service manager. Set OPENCHAMBER_SYSTEMD_UNIT when running under systemd, or run openchamber update and restart the service.',
      });

    expect(childProcess.spawnSync).not.toHaveBeenCalled();
    expect(childProcess.spawn).not.toHaveBeenCalled();
  });

  it('rejects foreground update on macOS when the plist exists but the server was not started by launchd', async () => {
    const { app } = createApp({
      platform: 'darwin',
      storedOptions: { launchMode: 'foreground' },
      plistExists: true,
    });

    await request(app)
      .post('/api/openchamber/update-install')
      .expect(409);

    expect(childProcess.spawn).not.toHaveBeenCalled();
  });

  it('allows foreground update on macOS when launchd plist exists and invokes launchd restart command', async () => {
    vi.useFakeTimers({ toFake: ['setTimeout', 'clearTimeout'] });
    const { app } = createApp({
      platform: 'darwin',
      environment: { XPC_SERVICE_NAME: 'dev.openchamber.web' },
      storedOptions: { launchMode: 'foreground' },
      plistExists: true,
    });
    childProcess.spawn.mockReturnValue({ unref: vi.fn() });

    await request(app)
      .post('/api/openchamber/update-install')
      .expect(200, {
        success: true,
        message: 'Update starting, server will restart shortly',
        version: '1.17.1',
        packageManager: 'npm',
        autoRestart: true,
        restartManager: 'service',
      });

    await vi.advanceTimersByTimeAsync(500);

    expect(childProcess.spawn).toHaveBeenCalledWith(
      'sh',
      [
        '-c',
        expect.stringContaining(
          "launchctl kickstart -k gui/$(id -u)/dev.openchamber.web || launchctl bootstrap gui/$(id -u) '/home/test/Library/LaunchAgents/dev.openchamber.web.plist'"
        ),
      ],
      expect.objectContaining({
        detached: true,
      })
    );
  });

  it('allows daemon update on macOS without launchd plist and invokes CLI restart command', async () => {
    vi.useFakeTimers({ toFake: ['setTimeout', 'clearTimeout'] });
    const { app } = createApp({
      platform: 'darwin',
      storedOptions: { launchMode: 'daemon', port: 7897 },
      plistExists: false,
    });
    childProcess.spawn.mockReturnValue({ unref: vi.fn() });

    await request(app)
      .post('/api/openchamber/update-install')
      .expect(200, {
        success: true,
        message: 'Update starting, server will restart shortly',
        version: '1.17.1',
        packageManager: 'npm',
        autoRestart: true,
        restartManager: 'cli',
      });

    await vi.advanceTimersByTimeAsync(500);

    expect(childProcess.spawn).toHaveBeenCalledWith(
      'sh',
      [
        '-c',
        expect.stringContaining(
          "('/usr/bin/node' '/opt/openchamber/bin/cli.js' serve --port 7897) || (openchamber serve --port 7897)"
        ),
      ],
      expect.objectContaining({
        detached: true,
      })
    );
  });

  it('allows daemon update on macOS with launchd plist present and still invokes CLI restart command', async () => {
    vi.useFakeTimers({ toFake: ['setTimeout', 'clearTimeout'] });
    const { app } = createApp({
      platform: 'darwin',
      storedOptions: { launchMode: 'daemon', port: 7897 },
      plistExists: true,
    });
    childProcess.spawn.mockReturnValue({ unref: vi.fn() });

    await request(app)
      .post('/api/openchamber/update-install')
      .expect(200, {
        success: true,
        message: 'Update starting, server will restart shortly',
        version: '1.17.1',
        packageManager: 'npm',
        autoRestart: true,
        restartManager: 'cli',
      });

    await vi.advanceTimersByTimeAsync(500);

    expect(childProcess.spawn).toHaveBeenCalledWith(
      'sh',
      [
        '-c',
        expect.stringContaining(
          "('/usr/bin/node' '/opt/openchamber/bin/cli.js' serve --port 7897) || (openchamber serve --port 7897)"
        ),
      ],
      expect.objectContaining({
        detached: true,
      })
    );
  });
});

describe('OpenChamber update that fails to install', () => {
  let dataDir;

  beforeEach(() => {
    dataDir = realFs.mkdtempSync(path.join(os.tmpdir(), 'openchamber-update-route-'));
  });

  afterEach(() => {
    realFs.rmSync(dataDir, { recursive: true, force: true });
  });

  // Starts the update with `updateCommand` standing in for the package manager
  // and returns the script the server hands to the detached shell.
  const startDaemonUpdate = async (updateCommand) => {
    vi.useFakeTimers({ toFake: ['setTimeout', 'clearTimeout'] });
    packageManager.getUpdateCommand.mockReturnValue(updateCommand);
    // `echo` stands in for node, so the restart prints the command it would run.
    const { app, dependencies } = createApp({
      execPath: '/bin/echo',
      openchamberDataDir: dataDir,
      storedOptions: { launchMode: 'daemon', port: 7897 },
    });
    childProcess.spawn.mockReturnValue({ unref: vi.fn() });
    vi.spyOn(console, 'log').mockImplementation(() => {});

    await request(app).post('/api/openchamber/update-install').expect(200);
    await vi.advanceTimersByTimeAsync(500);
    await vi.advanceTimersByTimeAsync(500);
    vi.useRealTimers();

    const [shell, [flag, script]] = childProcess.spawn.mock.calls[0];
    return { dependencies, run: () => runShell(shell, [flag, script], { encoding: 'utf8' }) };
  };

  const restartLine = "/opt/openchamber/bin/cli.js serve --port 7897";
  const failureMark = () => path.join(dataDir, 'update-install.failed');

  it('starts the installed version again and marks the failure', async () => {
    const { run } = await startDaemonUpdate('false');

    const result = run();

    expect(result.stdout).toContain('Update failed');
    expect(result.stdout).toContain(restartLine);
    expect(realFs.existsSync(failureMark())).toBe(true);
  });

  it('starts the new version without a failure mark when the install succeeds', async () => {
    const { run } = await startDaemonUpdate('true');

    const result = run();

    expect(result.stdout).toContain('Update successful');
    expect(result.stdout).toContain(restartLine);
    expect(realFs.existsSync(failureMark())).toBe(false);
  });

  it('closes the server, OpenCode included, before the install starts and exits after it', async () => {
    const { dependencies } = await startDaemonUpdate('true');

    expect(dependencies.gracefulShutdown).toHaveBeenCalledWith({ exitProcess: false });
    expect(dependencies.gracefulShutdown.mock.invocationCallOrder[0]).toBeLessThan(childProcess.spawn.mock.invocationCallOrder[0]);
    expect(dependencies.process.exit).toHaveBeenCalledWith(0);
  });

  it('exits with an error instead of staying up closed when the script cannot start', async () => {
    childProcess.spawn.mockImplementationOnce(() => { throw new Error('EAGAIN'); });
    vi.spyOn(console, 'error').mockImplementation(() => {});
    const { dependencies } = await startDaemonUpdate('true');

    expect(dependencies.process.exit).toHaveBeenCalledWith(1);
  });

  it('clears the mark of an earlier failure when a new install starts', async () => {
    const { dependencies } = await startDaemonUpdate('true');

    expect(dependencies.fs.rmSync).toHaveBeenCalledWith(failureMark(), { force: true });
  });

  it('tells the waiting client which version still runs after a failed install', async () => {
    const { app, dependencies } = createApp({ openchamberDataDir: dataDir, storedOptions: { launchMode: 'daemon' } });
    dependencies.fs.existsSync.mockImplementation((target) => target === failureMark());

    await request(app).get('/api/openchamber/update-check?appType=web&reportUsage=false&updateStatus=true').expect(503, {
      code: 'UPDATE_INSTALL_FAILED',
      error: 'Update failed',
      currentVersion: '1.17.0',
    });
    // A plain check still offers the update, so the user can try again.
    await request(app).get('/api/openchamber/update-check?appType=web').expect(200);
  });

  it('marks the failure of an in-place container install, whose server keeps running', async () => {
    vi.useFakeTimers({ toFake: ['setTimeout', 'clearTimeout'] });
    packageManager.getUpdateCommand.mockReturnValue('false');
    const { app, dependencies } = createApp({ openchamberDataDir: dataDir, environment: { CONTAINER: '1' } });
    childProcess.spawn.mockReturnValue({ unref: vi.fn() });
    vi.spyOn(console, 'log').mockImplementation(() => {});

    await request(app).post('/api/openchamber/update-install').expect(200);
    await vi.advanceTimersByTimeAsync(500);
    const [shell, args] = childProcess.spawn.mock.calls[0];
    runShell(shell, args, { encoding: 'utf8' });

    expect(realFs.existsSync(failureMark())).toBe(true);
    expect(dependencies.gracefulShutdown).not.toHaveBeenCalled();
  });

  it('marks the failure from the systemd job, whose server keeps running', async () => {
    childProcess.spawnSync.mockReturnValue({ status: 0, stdout: '', stderr: '' });
    packageManager.getUpdateCommand.mockReturnValue('false');
    const { app } = createApp({
      openchamberDataDir: dataDir,
      environment: { INVOCATION_ID: 'systemd-invocation', MANAGERPID: '1234' },
    });

    await request(app).post('/api/openchamber/update-install').expect(200);
    const args = childProcess.spawnSync.mock.calls[0][1];
    const result = runShell(args.at(-3), args.slice(-2), { encoding: 'utf8' });

    expect(result.status).not.toBe(0);
    expect(realFs.existsSync(failureMark())).toBe(true);
  });
});

describe('OpenChamber update route for a copy no package manager installed', () => {
  beforeEach(() => {
    packageManager.isUnmanagedInstall.mockReturnValue(true);
  });

  it('marks an available update as blocked so clients show no Update button', async () => {
    const { app } = createApp({ storedOptions: { launchMode: 'daemon' } });

    const response = await request(app).get('/api/openchamber/update-check?appType=web').expect(200);

    expect(response.body).toMatchObject({ available: true, installBlocked: 'manual-install' });
  });

  it('refuses the install instead of adding a global copy next to this one', async () => {
    vi.useFakeTimers({ toFake: ['setTimeout', 'clearTimeout'] });
    for (const environment of [{}, { CONTAINER: '1' }]) {
      const { app } = createApp({ environment, storedOptions: { launchMode: 'daemon' } });

      await request(app)
        .post('/api/openchamber/update-install')
        .expect(409, {
          error: 'This copy can\'t update itself. Install the new version the way you installed it.',
        });
    }

    await vi.advanceTimersByTimeAsync(500);
    expect(packageManager.detectPackageManagerDetails).not.toHaveBeenCalled();
    expect(packageManager.getUpdateCommand).not.toHaveBeenCalled();
    expect(childProcess.spawn).not.toHaveBeenCalled();
    expect(childProcess.spawnSync).not.toHaveBeenCalled();
  });
});

describe('OpenChamber update that needs a newer OpenCode', () => {
  beforeEach(() => {
    packageManager.fetchRequiredOpenCodeVersion.mockResolvedValue('2.3.0');
  });

  it('marks the update as blocked with both OpenCode versions, ahead of the other blocks', async () => {
    packageManager.isUnmanagedInstall.mockReturnValue(true);
    const { app } = createApp();

    const response = await request(app).get('/api/openchamber/update-check?appType=web').expect(200);

    expect(packageManager.fetchRequiredOpenCodeVersion).toHaveBeenCalledWith('1.17.1');
    expect(response.body).toMatchObject({
      available: true,
      installBlocked: 'opencode-version',
      requiredOpenCodeVersion: '2.3.0',
      openCodeVersion: '2.2.6',
    });
  });

  it('refuses the install before anything runs', async () => {
    const { app } = createApp({ storedOptions: { launchMode: 'daemon' } });

    await request(app).post('/api/openchamber/update-install').expect(409, {
      code: 'OPENCODE_TOO_OLD',
      error: 'OpenChamber 1.17.1 needs OpenCode 2.3.0. This server has 2.2.6. Update OpenCode first.',
      requiredOpenCodeVersion: '2.3.0',
      openCodeVersion: '2.2.6',
    });
    expect(packageManager.getUpdateCommand).not.toHaveBeenCalled();
    expect(childProcess.spawn).not.toHaveBeenCalled();
  });

  it('blocks nothing when OpenCode is new enough, its version is unknown, or the release names no minimum', async () => {
    const cases = [
      { openCodeVersion: '2.3.0', required: '2.3.0' },
      { openCodeVersion: null, required: '2.3.0' },
      { openCodeVersion: '2.2.6', required: null },
    ];
    for (const { openCodeVersion, required } of cases) {
      packageManager.fetchRequiredOpenCodeVersion.mockResolvedValue(required);
      const { app } = createApp({ storedOptions: { launchMode: 'daemon' }, openCodeVersion });
      const response = await request(app).get('/api/openchamber/update-check?appType=web').expect(200);
      expect(response.body.installBlocked).toBeUndefined();
    }
  });
});

describe('OpenChamber web update route on Windows', () => {
  it('runs the install-and-restart script from a batch file instead of a cmd.exe /c argument', async () => {
    vi.useFakeTimers({ toFake: ['setTimeout', 'clearTimeout'] });
    const { app, dependencies } = createApp({
      platform: 'win32',
      execPath: 'C:\\Program Files\\nodejs\\node.exe',
      environment: { ComSpec: 'C:\\Windows\\system32\\cmd.exe' },
      storedOptions: { launchMode: 'daemon', port: 7897, uiPassword: 'pa%ss' },
    });
    childProcess.spawn.mockReturnValue({ unref: vi.fn() });
    vi.spyOn(console, 'log').mockImplementation(() => {});

    await request(app).post('/api/openchamber/update-install').expect(200);
    // Spawn after the response delay, then exit after the shutdown delay.
    await vi.advanceTimersByTimeAsync(500);
    await vi.advanceTimersByTimeAsync(500);

    const scriptPath = path.join('/tmp/openchamber', 'update-install.cmd');
    expect(dependencies.fs.writeFileSync).toHaveBeenCalledWith(scriptPath, expect.any(String), 'utf8');
    const script = dependencies.fs.writeFileSync.mock.calls[0][1];
    const lines = script.split('\r\n');
    expect(lines[0]).toBe('@echo off');
    // Every preamble line is an echo; none is left to run as a command.
    expect(lines.filter((line) => line.startsWith('currentVersion=') || line.startsWith('restartCommand='))).toEqual([]);
    expect(lines).toContain('echo packageManager=npm');
    expect(lines).toContain('echo restartCommand=^("C:\\Program Files\\nodejs\\node.exe" "/opt/openchamber/bin/cli.js" serve --port 7897^) ^|^| ^(openchamber serve --port 7897^)');
    // The UI password is never part of the script or its log.
    expect(script).not.toContain('pa%');
    // A .cmd shim (npm, pnpm, yarn) must be `call`ed or the script ends there.
    expect(lines).toContain('call npm install -g @openchamber/web@latest');
    expect(lines).toContain('ping -n 3 127.0.0.1 >nul');
    expect(lines.some((line) => line.startsWith('timeout '))).toBe(false);
    expect(lines).toContain('if %ERRORLEVEL% EQU 0 (');
    expect(lines.at(-2)).toBe('del "%~f0"');
    // The restart runs whether the install succeeded or failed; a failure leaves the mark.
    expect(lines).toContain('("C:\\Program Files\\nodejs\\node.exe" "/opt/openchamber/bin/cli.js" serve --port 7897) || (openchamber serve --port 7897)');
    expect(lines).toContain(`  type nul > "${path.join('/tmp/openchamber', 'update-install.failed')}"`);

    // The restarted server reads the password from its environment.
    expect(childProcess.spawn).toHaveBeenCalledWith(
      'C:\\Windows\\system32\\cmd.exe',
      ['/c', scriptPath],
      expect.objectContaining({
        detached: true,
        windowsHide: true,
        env: expect.objectContaining({ OPENCHAMBER_UI_PASSWORD: 'pa%ss' }),
      }),
    );
    // The server is closed before the batch is spawned, so the detached
    // child cannot inherit the listener and hold the port against the restart.
    // The listener is closed even when the shutdown ran past its limit.
    expect(dependencies.gracefulShutdown).toHaveBeenCalledOnce();
    expect(dependencies.server.close.mock.invocationCallOrder[0]).toBeLessThan(childProcess.spawn.mock.invocationCallOrder[0]);
    expect(dependencies.process.exit).toHaveBeenCalledWith(0);
  });

  it('answers 500 and keeps the server up when the batch file cannot be written', async () => {
    vi.useFakeTimers({ toFake: ['setTimeout', 'clearTimeout'] });
    const { app, dependencies } = createApp({ platform: 'win32', storedOptions: { launchMode: 'daemon', port: 7897 } });
    dependencies.fs.writeFileSync.mockImplementation(() => { throw new Error('EACCES'); });
    vi.spyOn(console, 'log').mockImplementation(() => {});
    const logError = vi.spyOn(console, 'error').mockImplementation(() => {});

    const response = await request(app).post('/api/openchamber/update-install').expect(500);
    await vi.advanceTimersByTimeAsync(500);
    await vi.advanceTimersByTimeAsync(500);

    expect(response.body.error).toContain('update-install.cmd');
    expect(response.body.error).toContain('EACCES');
    expect(childProcess.spawn).not.toHaveBeenCalled();
    expect(dependencies.process.exit).not.toHaveBeenCalled();
    expect(logError).toHaveBeenCalledOnce();
  });
});
