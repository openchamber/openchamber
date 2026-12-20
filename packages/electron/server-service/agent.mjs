import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { format } from 'node:util';
import { parseJsonFileText } from '@openchamber/web/server/lib/shared/json-values.js';
import { applyLoginShellEnvironment } from '../login-shell-environment.mjs';
import { createShellEnvironmentLoader } from '../shell-environment.mjs';
import { backgroundServerBlockedReason } from './background.mjs';
import { serviceBuildId, spawnServiceProcess } from './desktop.mjs';
import { buildServiceLaunchEnv } from './launch.mjs';
import { readAgentLaunch } from './login-agent.mjs';
import { ensureRunDirectory } from './protocol.mjs';

const launch = readAgentLaunch({ helperExecutable: process.execPath });
if (!launch) process.exit(0);
Object.assign(process.env, launch.env);

fs.mkdirSync(launch.logsDir, { recursive: true });
const logFd = fs.openSync(path.join(launch.logsDir, 'server.log'), 'a');
const write = (...args) => fs.writeSync(logFd, `${format(...args)}\n`);
console.log = write;
console.info = write;
console.warn = write;
console.error = write;
console.log('[service] started by the login agent');

const appVersion = JSON.parse(fs.readFileSync(launch.packageJsonPath, 'utf8')).version ?? '';
const shell = process.env.SHELL || os.userInfo().shell || '/bin/zsh';
const loginShellEnv = await createShellEnvironmentLoader({ env: { ...process.env, SHELL: shell } })().catch(() => null);
applyLoginShellEnvironment(process.env, loginShellEnv);

const readKeepRunning = () => {
  try {
    return parseJsonFileText(fs.readFileSync(launch.settingsPath, 'utf8'))?.desktopKeepServerRunning !== false;
  } catch {
    return true;
  }
};
const blocked = backgroundServerBlockedReason({ serviceEnabled: true });
if (blocked || !readKeepRunning()) {
  console.log(`[service] login agent: the server does not run without the app (${blocked || 'turned off in settings'}); exiting`);
  process.exit(0);
}

const server = await spawnServiceProcess({
  execPath: process.execPath,
  entryPath: launch.entryPath,
  env: buildServiceLaunchEnv(process.env, {
    ...launch,
    appVersion,
    buildId: serviceBuildId(appVersion, launch.entryPath),
    packaged: true,
    keepRunning: false,
    loginShellEnv,
  }, ensureRunDirectory(launch.userDataDir)),
  logsDir: launch.logsDir,
});
console.log(`[service] login agent started the server (pid ${server.pid}); exiting`);
process.exit(0);
