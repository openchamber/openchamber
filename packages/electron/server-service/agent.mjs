import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { format } from 'node:util';
import { createShellEnvironmentLoader } from '../shell-environment.mjs';
import { serviceBuildId } from './desktop.mjs';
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
const loginShellEnv = await createShellEnvironmentLoader({ env: { ...process.env, SHELL: shell } }).load().catch(() => null);

Object.assign(process.env, buildServiceLaunchEnv({}, {
  ...launch,
  appVersion,
  buildId: serviceBuildId(appVersion, launch.entryPath),
  packaged: true,
  keepRunning: true,
  loginShellEnv,
}, ensureRunDirectory(launch.userDataDir)));

await import('./service.mjs');
