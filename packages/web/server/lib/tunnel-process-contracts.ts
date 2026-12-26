export type TunnelAvailability =
  | { available: true; path: string; version: string | null }
  | { available: false; path: string | null; version: null };

export async function checkTunnelApiReachability(url: string) {
  try {
    const response = await fetch(url, { signal: AbortSignal.timeout(5000) });
    return { reachable: true, status: response.status, error: null };
  } catch (error) {
    return { reachable: false, status: null, error: error instanceof Error ? error.message : String(error) };
  }
}

export function interruptTunnelProcess(child: ChildProcess) {
  try {
    child.kill('SIGINT');
  } catch {
    return;
  }
}
import type { ChildProcess } from 'node:child_process';
