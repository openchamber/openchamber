
const OPENCODE_STDIN_SHUTDOWN_GRACE_MS = 5000;
const FORCE_KILL_CLOSE_WAIT_MS = 3000;

export const hasChildProcessExited = (child: Pick<ChildProcess, 'exitCode' | 'signalCode'> | null | undefined) => !child
  || (child.exitCode !== null && child.exitCode !== undefined)
  || (child.signalCode !== null && child.signalCode !== undefined);

export const isManagedOpenCodeProcessAlive = (child: {
  pid: number | null;
  exitCode: number | null;
  signalCode: NodeJS.Signals | null;
} | null | undefined) => {
  if (!child || hasChildProcessExited(child)) return false;
  if (!child.pid) return true;
  try {
    process.kill(child.pid, 0);
    return true;
  } catch {
    return false;
  }
};

export const waitForChildProcessClose = (child: ChildProcess | null | undefined, timeoutMs: number) => new Promise<boolean>((resolve) => {
  if (!child || hasChildProcessExited(child)) {
    resolve(true);
    return;
  }

  let done = false;
  const finish = (closed: boolean) => {
    if (done) return;
    done = true;
    clearTimeout(timer);
    child.off('close', onClose);
    child.off('error', onError);
    resolve(closed);
  };

  const onClose = () => finish(true);
  const onError = () => finish(hasChildProcessExited(child));
  const timer = setTimeout(() => finish(hasChildProcessExited(child)), timeoutMs);

  child.once('close', onClose);
  child.once('error', onError);
});

export const stopOpenCodeByClosingStdin = async (child: ChildProcess, {
  forceKillTree,
  graceMs = OPENCODE_STDIN_SHUTDOWN_GRACE_MS,
}: OpenCodeStdinStopOptions) => {
  if (hasChildProcessExited(child)) return 'exited';

  const stdin = child.stdin;
  if (stdin && !stdin.destroyed) {
    try {
      stdin.end();
    } catch {
      void 0;
    }
    if (await waitForChildProcessClose(child, graceMs)) return 'exited';
  }

  forceKillTree(child.pid);
  await waitForChildProcessClose(child, FORCE_KILL_CLOSE_WAIT_MS);
  return 'killed';
};
import { spawnSync, type ChildProcess } from 'node:child_process';

export const terminateManagedOpenCodeChild = async (child: ChildProcess, darwinLease: boolean, darwinDirect: boolean) => {
  if (darwinLease) {
    child.stdin?.end();
    await waitForChildProcessClose(child, 3500);
    if (!hasChildProcessExited(child)) throw new Error('Managed OpenCode lease did not close');
    return;
  }

  const pid = child.pid;
  if (!pid || (process.platform === 'win32' && hasChildProcessExited(child))) {
    await waitForChildProcessClose(child, 250);
    return;
  }

  const signalProcessTree = (signal: NodeJS.Signals) => {
    if (process.platform !== 'win32' && !darwinDirect) {
      try {
        process.kill(-pid, signal);
      } catch {
        void 0;
      }
    }

    try {
      if (!hasChildProcessExited(child)) child.kill(signal);
    } catch {
      void 0;
    }
  };

  if (process.platform === 'win32') {
    await stopOpenCodeByClosingStdin(child, {
      forceKillTree: (treePid: number | undefined) => {
        try {
          spawnSync('taskkill', ['/pid', String(treePid), '/f', '/t'], {
            stdio: 'ignore',
            timeout: 5000,
            windowsHide: true,
          });
        } catch {
          void 0;
        }
      },
    });
    return;
  }

  signalProcessTree('SIGTERM');
  await waitForChildProcessClose(child, 2500);
  signalProcessTree('SIGKILL');
  await waitForChildProcessClose(child, 1000);
};

export interface OpenCodeStdinStopOptions {
  forceKillTree: (pid: number | undefined) => void;
  graceMs?: number;
}
