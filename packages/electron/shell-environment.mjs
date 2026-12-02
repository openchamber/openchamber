import { spawn } from 'node:child_process';
import os from 'node:os';
import path from 'node:path';
import { mergePathValues, pathLooksUserConfigured } from '@openchamber/web/server/lib/opencode/path-utils.js';

const ENV_MARKER = '__OPENCHAMBER_ENV__';
const ENV_END_MARKER = '__OPENCHAMBER_ENV_END__';
const ENV_END_LINE = `${ENV_END_MARKER}\n`;
const ENV_COMMAND = `echo ${ENV_MARKER}; env -0 && echo ${ENV_END_MARKER}`;
const KILL_SIGNAL = 'SIGKILL';

const executeShell = (shell, args, { timeout, ...options }) => new Promise((resolve, reject) => {
  const child = spawn(shell, args, { ...options, killSignal: KILL_SIGNAL, stdio: ['ignore', 'pipe', 'ignore'] });
  const chunks = [];
  let bytes = 0;
  let outputTooLarge = false;
  let processError;
  let exitedCleanly = false;
  let settled = false;
  const failed = (code) => code !== 0 || child.killed || outputTooLarge || Boolean(processError);
  const output = () => Buffer.concat(chunks);
  const settle = (succeeded) => {
    if (settled) return;
    settled = true;
    clearTimeout(deadline);
    child.stdout.removeAllListeners('data');
    child.stdout.resume();
    child.stdout.unref();
    if (succeeded) resolve({ stdout: output() });
    else reject(processError || new Error('Shell environment probe failed'));
  };
  const settleIfComplete = () => {
    if (exitedCleanly && output().includes(ENV_END_LINE)) settle(true);
  };
  const deadline = setTimeout(() => {
    if (child.exitCode === null && child.signalCode === null) child.kill(KILL_SIGNAL);
    else settle(false);
  }, timeout);
  child.stdout.on('error', () => {});
  child.stdout.on('data', (chunk) => {
    if (outputTooLarge) return;
    bytes += chunk.length;
    if (bytes > 1024 * 1024) {
      outputTooLarge = true;
      chunks.length = 0;
      child.kill(KILL_SIGNAL);
      return;
    }
    chunks.push(chunk);
    settleIfComplete();
  });
  child.once('error', (error) => {
    processError = error;
    if (exitedCleanly) settle(false);
  });
  child.once('exit', (code) => {
    if (failed(code)) return settle(false);
    exitedCleanly = true;
    settleIfComplete();
  });
  child.once('close', (code) => settle(!failed(code)));
});

const stripShellStartupOutput = (text) => {
  const markerLine = `${ENV_MARKER}\n`;
  const markerIndex = text.lastIndexOf(markerLine);
  const environment = markerIndex === -1 ? text : text.slice(markerIndex + markerLine.length);
  const endIndex = environment.lastIndexOf(ENV_END_LINE);
  return endIndex === -1 ? environment : environment.slice(0, endIndex);
};

const parseShellEnv = (stdout) => {
  const env = {};
  for (const entry of stripShellStartupOutput(stdout.toString('utf8')).split('\0')) {
    const separator = entry.indexOf('=');
    if (separator <= 0) continue;
    env[entry.slice(0, separator)] = entry.slice(separator + 1);
  }
  return Object.keys(env).length > 0 ? env : null;
};

export const createShellEnvironmentLoader = ({
  loadWindowsEnv,
  platform = process.platform,
  env = process.env,
  execute = executeShell,
  timeoutMs = 5_000,
  signal,
}) => {
  let pending;

  const probe = async (shell, mode) => {
    try {
      const { stdout } = await execute(shell, [mode, '-c', ENV_COMMAND], {
        timeout: timeoutMs,
        windowsHide: true,
        signal,
      });
      signal?.throwIfAborted();
      return parseShellEnv(stdout);
    } catch {
      signal?.throwIfAborted();
      return null;
    }
  };

  const load = async () => {
    signal?.throwIfAborted();
    if (platform === 'win32') {
      const windowsEnv = await loadWindowsEnv();
      signal?.throwIfAborted();
      return windowsEnv;
    }
    const shell = env.SHELL || '/bin/sh';
    const name = path.basename(shell).toLowerCase();
    if (name === 'nu' || name === 'nu.exe') return null;
    return await probe(shell, '-il') || await probe(shell, '-l');
  };

  return () => {
    pending ??= load();
    return pending;
  };
};

export const applyLoginShellEnvironment = (env, shellEnv, { platform = process.platform, homeDir = os.homedir() } = {}) => {
  if (!shellEnv) return;
  const currentPath = env.PATH || '';
  const delimiter = platform === 'win32' ? ';' : ':';
  const currentPathLooksUserConfigured = pathLooksUserConfigured(currentPath, homeDir, delimiter);
  for (const [key, value] of Object.entries(shellEnv)) {
    if (key === 'PATH' || key === 'ARGV0') continue;
    if (typeof env[key] === 'undefined') env[key] = value;
  }
  const shellPath = typeof shellEnv.PATH === 'string' ? shellEnv.PATH : '';
  if ((platform === 'win32' || !currentPathLooksUserConfigured) && shellPath) {
    env.PATH = mergePathValues(shellPath, currentPath, delimiter);
  }
};
