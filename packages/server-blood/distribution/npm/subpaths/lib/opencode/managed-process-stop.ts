import { spawnSync, type ChildProcess } from 'node:child_process';
import { binding } from '../../native.js';
import type * as API from '../../../contracts/lib/opencode/managed-process-stop.js';
export type * from '../../../contracts/lib/opencode/managed-process-stop.js';

function attempt(act: () => void) {
  try { act(); } catch { return; }
}
export const hasChildProcessExited = binding<typeof API.hasChildProcessExited>('core.childExited');
const termination = binding<(child: ChildProcess, lease: boolean, direct: boolean, platform: NodeJS.Platform) =>
  'lease' | 'wait' | 'stdin' | 'direct' | 'group'>('core.termination');
export const isManagedOpenCodeProcessAlive: typeof API.isManagedOpenCodeProcessAlive = child => {
  if (!child || hasChildProcessExited(child)) return false;
  if (!child.pid) return true;
  try { process.kill(child.pid, 0); return true; } catch { return false; }
};
export const waitForChildProcessClose: typeof API.waitForChildProcessClose = (child, ms) => {
  if (!child || hasChildProcessExited(child)) return Promise.resolve(true);
  return new Promise<boolean>(resolve => {
    const closed = () => finish(true);
    const check = () => finish(hasChildProcessExited(child));
    const timer = setTimeout(check, ms);
    function finish(value: boolean) {
      clearTimeout(timer);
      child?.off('close', closed);
      child?.off('error', check);
      resolve(value);
    }
    child.once('close', closed);
    child.once('error', check);
  });
};
export const stopOpenCodeByClosingStdin: typeof API.stopOpenCodeByClosingStdin = async (child, { forceKillTree, graceMs = 5000 }) => {
  if (hasChildProcessExited(child)) return 'exited';
  if (child.stdin && !child.stdin.destroyed) {
    attempt(() => child.stdin?.end());
    if (await waitForChildProcessClose(child, graceMs)) return 'exited';
  }
  forceKillTree(child.pid);
  await waitForChildProcessClose(child, 3000);
  return 'killed';
};
export const terminateManagedOpenCodeChild: typeof API.terminateManagedOpenCodeChild = async (child, lease, direct) => {
  const mode = termination(child, lease, direct, process.platform);
  if (mode === 'lease') {
    child.stdin?.end();
    await waitForChildProcessClose(child, 3500);
    if (!hasChildProcessExited(child)) throw new Error('Managed OpenCode lease did not close');
  } else if (mode === 'wait') {
    await waitForChildProcessClose(child, 250);
  } else if (mode === 'stdin') {
    await stopOpenCodeByClosingStdin(child, {
      forceKillTree: pid => {
        spawnSync('taskkill', ['/pid', String(pid), '/f', '/t'], { stdio: 'ignore', windowsHide: true, timeout: 5000 });
      },
    });
  } else {
    const pid = child.pid;
    for (const signal of ['SIGTERM', 'SIGKILL'] as const) {
      if (mode === 'group' && pid) {
        attempt(() => process.kill(-pid, signal));
      }
      if (!hasChildProcessExited(child)) {
        attempt(() => child.kill(signal));
      }
      await waitForChildProcessClose(child, signal === 'SIGTERM' ? 2500 : 1000);
    }
  }
};
