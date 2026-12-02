import { spawn } from 'node:child_process';
import crypto from 'node:crypto';
import fs from 'node:fs';
import path from 'node:path';
import { createServiceConnection } from './client.mjs';
import { buildServiceLaunchEnv } from './launch.mjs';

const SERVER_LOG_MAX_BYTES = 5 * 1024 * 1024;
const SERVICE_V8_FLAGS = ['--max-semi-space-size=4', '--heap-growing-percent=50'];

export const isServerServiceEnabled = (env = process.env) => env.OPENCHAMBER_DESKTOP_SERVICE === '1';

export const resolveServiceEntry = (mainDirectory) => {
  const bundled = path.join(mainDirectory, 'service.mjs');
  return fs.existsSync(bundled) ? bundled : path.join(mainDirectory, 'server-service', 'service.mjs');
};

export const serviceBuildId = (appVersion, entryPath) => {
  try {
    return `${appVersion}+${crypto.createHash('sha256').update(fs.readFileSync(entryPath)).digest('hex').slice(0, 12)}`;
  } catch {
    return appVersion;
  }
};

const openServerLog = (logsDir) => {
  fs.mkdirSync(logsDir, { recursive: true });
  const logPath = path.join(logsDir, 'server.log');
  if ((fs.statSync(logPath, { throwIfNoEntry: false })?.size ?? 0) > SERVER_LOG_MAX_BYTES) {
    fs.renameSync(logPath, path.join(logsDir, 'server.old.log'));
  }
  return fs.openSync(logPath, 'a');
};

const spawnServiceProcess = ({ execPath, entryPath, env, logsDir }) => {
  const logFd = openServerLog(logsDir);
  try {
    const child = spawn(execPath, [...SERVICE_V8_FLAGS, entryPath], {
      env,
      detached: true,
      stdio: ['ignore', logFd, logFd],
      windowsHide: true,
    });
    child.on('error', () => {});
    child.unref();
    return child;
  } finally {
    fs.closeSync(logFd);
  }
};

export const startDesktopServerService = async ({
  app,
  BrowserWindow,
  launch,
  logsDir,
  clientToken,
  getRuntimeConfig,
  onNotification,
  updater,
  onClosed,
  log,
}) => {
  const env = buildServiceLaunchEnv(process.env, launch);
  const connection = createServiceConnection({
    userDataDir: launch.userDataDir,
    spawnService: () => spawnServiceProcess({ execPath: process.execPath, entryPath: launch.entryPath, env, logsDir }),
    handlers: {
      'updater.check': () => updater.check(),
      'updater.install': () => updater.install(),
      'updater.restart': () => updater.restart(),
    },
    onNotification,
    onClosed,
    log,
  });
  const info = await connection.connectOrStart();
  await connection.trustClientToken(clientToken);
  const pushHostState = () => connection.setHostState({
    focused: BrowserWindow.getAllWindows().some((window) => !window.isDestroyed() && window.isFocused()),
    runtimeConfig: getRuntimeConfig(),
  });
  app.on('browser-window-focus', pushHostState);
  app.on('browser-window-blur', pushHostState);
  await pushHostState();
  return { connection, info, pushHostState };
};
