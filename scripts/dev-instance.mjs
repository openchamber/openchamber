#!/usr/bin/env node
/**
 * An isolated `bun run dev`: its own profile, sessions, project and free ports,
 * so nothing of the user's is read or written. `start` returns once the page,
 * the server and OpenCode answer, or as soon as one of them has died.
 */
import { execFileSync, spawn } from 'node:child_process';
import { closeSync, existsSync, mkdirSync, mkdtempSync, openSync, readFileSync, realpathSync, rmSync, writeFileSync } from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import process from 'node:process';
import { setTimeout as delay } from 'node:timers/promises';
import { fileURLToPath } from 'node:url';

import { bundledOpenCodeServerEnv, devOpenCodeEnv } from './lib/bundled-opencode-server.mjs';
import { reservePort } from './perf/cdp.mjs';

const REPO_ROOT = fileURLToPath(new URL('../', import.meta.url)).replace(/[\\/]$/, '');
const DEV_SCRIPT = path.join(REPO_ROOT, 'scripts/dev-web-hmr.mjs');
const READY_MS = 180_000;
const STOP_MS = 15_000;
const RECORD = 'instance.json';

const HELP = `Usage:
  node scripts/dev-instance.mjs start [--first-run] [--env NAME=value ...]
  node scripts/dev-instance.mjs stop <folder>

start  Prints the addresses and the folder that holds everything the instance
       writes, once it is ready. The project in it is an empty Git repository.
  --first-run        No project and no settings, as on a new installation
  --env NAME=value   One more variable for the instance
stop   Stops the instance and deletes its folder`;

/** The caller's environment without what the desktop app put there, on a profile under `root`. */
export const instanceEnv = (root, base = process.env) => ({
  ...Object.fromEntries(Object.entries(base).filter(([name]) => !/^(?:OPENCODE|OPENCHAMBER|GIT)_/.test(name))),
  HOME: path.join(root, 'home'),
  USERPROFILE: path.join(root, 'home'),
  XDG_CONFIG_HOME: path.join(root, 'xdg'),
  XDG_DATA_HOME: path.join(root, 'data'),
  XDG_CACHE_HOME: path.join(root, 'cache'),
  XDG_STATE_HOME: path.join(root, 'state'),
  BUN_INSTALL_CACHE_DIR: path.join(root, 'cache'),
  OPENCHAMBER_DATA_DIR: path.join(root, 'oc'),
  // Entries are keyed by the module's code, so sharing them shares no state.
  OPENCHAMBER_BABEL_CACHE_DIR: path.join(os.homedir(), '.cache/openchamber/react-babel'),
});

const answers = (url) => fetch(url, { signal: AbortSignal.timeout(3000) }).then((response) => response.ok, () => false);

const tail = (file, lines = 30) => readFileSync(file, 'utf8').trimEnd().split('\n').slice(-lines).join('\n');

const writeProject = (root) => {
  const project = path.join(root, 'project');
  mkdirSync(project);
  execFileSync('git', ['init', '-q', '-b', 'main'], { cwd: project });
  const id = `path_${Buffer.from(project).toString('base64url')}`;
  const at = Date.now();
  writeFileSync(path.join(root, 'oc/settings.json'), JSON.stringify({
    projects: [{ id, path: project, label: 'project', addedAt: at, lastOpenedAt: at }],
    activeProjectId: id,
    lastDirectory: project,
  }));
  return project;
};

const running = (pid) => {
  try { process.kill(pid, 0); return true } catch (error) { return error.code === 'EPERM' }
};

const start = async ({ firstRun, extraEnv }) => {
  const startedAt = Date.now();
  // The server stores real paths, and on macOS the usual temporary folder is a link.
  const root = realpathSync(mkdtempSync(path.join(process.platform === 'darwin' ? '/private/tmp' : os.tmpdir(), 'oc-dev-')));
  for (const name of ['home', 'xdg', 'data', 'cache', 'state', 'oc']) mkdirSync(path.join(root, name));
  const project = firstRun ? null : writeProject(root);
  const [uiPort, apiPort] = [await reservePort(), await reservePort()];
  const log = path.join(root, 'dev.log');
  const output = openSync(log, 'a');
  const env = {
    ...instanceEnv(root),
    ...devOpenCodeEnv(process.env, () => bundledOpenCodeServerEnv(REPO_ROOT)),
    OPENCHAMBER_HMR_UI_PORT: String(uiPort),
    OPENCHAMBER_HMR_API_PORT: String(apiPort),
  };
  if (!firstRun) env.OPENCHAMBER_SKIP_ONBOARDING = '1';
  const child = spawn(process.execPath, [DEV_SCRIPT], {
    cwd: REPO_ROOT,
    detached: true,
    stdio: ['ignore', output, output],
    windowsHide: true,
    env: { ...env, ...extraEnv },
  });
  closeSync(output);
  child.unref();
  const instance = { pid: child.pid, ui: `http://localhost:${uiPort}`, api: `http://localhost:${apiPort}`, folder: root, project, log, uiPort };
  writeFileSync(path.join(root, RECORD), JSON.stringify(instance, null, 2));
  // The instance is detached, so a cancelled start would leave it running with nobody knowing its folder.
  let cancelled = false;
  const cancel = (signal) => {
    cancelled = true;
    stop(root).catch((error) => console.error(error.message)).finally(() => process.exit(128 + os.constants.signals[signal]));
  };
  for (const signal of ['SIGINT', 'SIGTERM', 'SIGHUP']) process.once(signal, cancel);
  const giveUp = async (reason) => {
    // The instance is going away because the start was cancelled, and `cancel` ends this process.
    if (cancelled) return new Promise(() => undefined);
    const said = tail(log);
    await stop(root);
    throw new Error(`${reason} after ${Math.round((Date.now() - startedAt) / 1000)} s. The end of its log:\n${said}`);
  };
  const waiting = new Set([`${instance.api}/health`, `${instance.api}/api/session`, `${instance.ui}/`]);
  while (waiting.size) {
    for (const url of waiting) if (await answers(url)) waiting.delete(url); else break;
    if (child.exitCode !== null || child.signalCode !== null) await giveUp('The instance exited');
    if (readFileSync(log, 'utf8').includes('Failed to start OpenCode:')) await giveUp('OpenCode did not start');
    if (Date.now() - startedAt > READY_MS) await giveUp(`${[...waiting][0]} did not answer`);
    if (waiting.size) await delay(100);
  }
  console.log(`Ready after ${((Date.now() - startedAt) / 1000).toFixed(1)} s
UI       ${instance.ui}
API      ${instance.api}
Project  ${project ?? 'none (first run)'}
Log      ${log}
Stop     node scripts/dev-instance.mjs stop ${root}`);
};

/** Whether `pid` still is the dev script; its number may have passed to another process. */
const isInstance = (pid) => {
  if (!running(pid)) return false;
  if (process.platform === 'win32') return true;
  try { return execFileSync('ps', ['-ww', '-o', 'command=', '-p', String(pid)], { encoding: 'utf8' }).includes(DEV_SCRIPT) } catch { return false }
};

export const stop = async (folder) => {
  const root = path.resolve(folder);
  const record = path.join(root, RECORD);
  if (!existsSync(record)) throw new Error(`${root} is not a folder of an instance started here`);
  const { pid, uiPort } = JSON.parse(readFileSync(record, 'utf8'));
  if (isInstance(pid)) {
    // On Windows a signal ends only the script and leaves its servers running.
    if (process.platform === 'win32') execFileSync('taskkill', ['/PID', String(pid), '/T', '/F'], { windowsHide: true, stdio: 'ignore' });
    else process.kill(pid, 'SIGTERM');
    const deadline = Date.now() + STOP_MS;
    while (running(pid)) {
      if (Date.now() > deadline) throw new Error(`The instance (process ${pid}) did not stop in ${STOP_MS / 1000} s; its folder was kept`);
      await delay(100);
    }
  }
  rmSync(path.join(REPO_ROOT, `packages/web/node_modules/.vite-dev-${uiPort}`), { recursive: true, force: true });
  rmSync(root, { recursive: true, force: true, maxRetries: 10, retryDelay: 200 });
};

const main = async ([command, ...args]) => {
  if (command === 'stop' && args.length === 1) return stop(args[0]);
  if (command !== 'start') { console.log(HELP); process.exitCode = command === '--help' ? 0 : 1; return }
  const extraEnv = {};
  let firstRun = false;
  while (args.length) {
    const option = args.shift();
    const pair = option === '--env' ? /^(\w+)=(.*)$/s.exec(args.shift() ?? '') : null;
    if (option === '--first-run') firstRun = true;
    else if (pair) extraEnv[pair[1]] = pair[2];
    else throw new Error(`Unknown or incomplete option: ${option}\n\n${HELP}`);
  }
  return start({ firstRun, extraEnv });
};

if (process.argv[1] && path.resolve(process.argv[1]) === fileURLToPath(import.meta.url)) {
  main(process.argv.slice(2)).catch((error) => {
    console.error(error.message);
    process.exitCode = 1;
  });
}
