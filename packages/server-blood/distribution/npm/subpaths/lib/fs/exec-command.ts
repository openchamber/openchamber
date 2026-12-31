import path from 'node:path';
import type { ChildProcess, spawn } from 'node:child_process';
import type * as contract from '../../../contracts/lib/fs/exec-command.js';
import { createExecOutput } from './exec-output.js';

const running = new Map<ChildProcess, typeof spawn>();
let closed = false;
export const killCommandTree: typeof contract.killCommandTree = async (child, start, {
  platform = process.platform, systemRoot = process.env.SystemRoot,
  kill = (pid: number, signal: NodeJS.Signals) => process.kill(pid, signal),
} = {}) => {
  const direct = () => {
    try { child.kill('SIGKILL'); } catch { return; }
  };
  const { pid } = child;
  if (!pid || !Number.isInteger(pid) || pid <= 1) return direct();
  if (platform !== 'win32') {
    try { kill(-pid, 'SIGKILL'); } catch { direct(); }
    return;
  }
  if (!systemRoot) return direct();
  await new Promise<void>(resolve => {
    const finish = (ok: boolean) => {
      clearTimeout(timer);
      if (!ok) direct();
      resolve();
    };
    const timer = setTimeout(() => finish(false), 5000);
    try {
      const task = start(path.win32.join(systemRoot, 'System32', 'taskkill.exe'), ['/T', '/F', '/PID', String(pid)],
        { windowsHide: true, stdio: 'ignore' });
      task.on('error', () => finish(false)).on('exit', code => finish(code === 0));
    } catch { finish(false); }
  });
};

export async function stopActiveCommands() {
  closed = true;
  const pending = Array.from(running, ([child, start]) => killCommandTree(child, start));
  running.clear();
  await Promise.all(pending);
}
export const runCommandInDirectory: typeof contract.runCommandInDirectory = ({
  command, shell, shellFlag, resolvedCwd, spawn, execEnv, maxOutputBytes, commandTimeoutMs, windowsVerbatimArguments = false,
}) => new Promise(resolve => {
  if (closed) return resolve({ command, success: false, exitCode: undefined, error: 'Server is shutting down', capturedBytes: 0 });
  const output = createExecOutput(maxOutputBytes);
  const child = spawn(shell, [shellFlag, command], {
    cwd: resolvedCwd, env: execEnv, windowsHide: true, windowsVerbatimArguments,
    detached: process.platform !== 'win32', stdio: ['ignore', 'pipe', 'pipe'],
  });
  running.set(child, spawn);
  let done = false;
  function finish(exitCode?: number, error?: string) {
    running.delete(child);
    if (done) return;
    done = true;
    clearTimeout(timer);
    const result = { command, success: exitCode === 0, exitCode, ...output.finish() };
    resolve(error ? { ...result, error } : result);
  }
  const timer = setTimeout(() => {
    running.delete(child);
    void killCommandTree(child, spawn);
    child.stdout?.destroy();
    child.stderr?.destroy();
    finish(undefined, `Command timed out after ${commandTimeoutMs}ms`);
  }, commandTimeoutMs);
  child.stdout?.on('data', output.stdout);
  child.stderr?.on('data', output.stderr);
  child.on('error', error => finish(undefined, error?.message || 'Command execution failed'));
  child.on('close', code => finish(code ?? undefined));
});
