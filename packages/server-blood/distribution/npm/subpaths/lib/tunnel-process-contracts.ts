import type { ChildProcess } from 'node:child_process';

export async function checkTunnelApiReachability(url: string) {
  try {
    const { status } = await fetch(url, { signal: AbortSignal.timeout(5000) });
    return { reachable: true, status, error: null };
  } catch (error) {
    return { reachable: false, status: null, error: error instanceof Error ? error.message : String(error) };
  }
}

export function interruptTunnelProcess(child: ChildProcess) {
  try { child.kill('SIGINT'); } catch { return; }
}
