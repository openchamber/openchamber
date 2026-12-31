import { execFile } from 'node:child_process';
import { readdir, readFile } from 'node:fs/promises';
import { basename } from 'node:path';
import { promisify } from 'node:util';
import { binding } from '../../native.js';
import type { TerminalShutdownProcess, TerminalShutdownTarget, shutdownTerminalProcesses as Shutdown } from '../../../contracts/lib/terminal/shutdown.js';

type Row = { pid: number; parent: number; group: number; zombie: boolean; started?: string; command: string };
type State = { owned: Map<number, Row>; shells: Map<number, TerminalShutdownProcess>; sent: Set<number> };
const start = binding<(state: State, rows: Map<number, Row>, targets: TerminalShutdownTarget[], name: typeof basename) => void>(
  'spaces.shutdownStart',
);
const update = binding<(state: State, rows: Map<number, Row>, send: typeof signal) => void>('spaces.shutdownUpdate');

function code(error: unknown) {
  return error instanceof Error && 'code' in error ? error.code : undefined;
}
function signal(pid: number, name: NodeJS.Signals) {
  try { process.kill(pid, name); } catch (error) { if (code(error) !== 'ESRCH') throw error; }
}
async function snapshot() {
  const rows = new Map<number, Row>();
  if (process.platform === 'linux') {
    for (const entry of await readdir('/proc')) {
      if (!/^\d+$/.test(entry)) continue;
      let raw: string;
      try { raw = await readFile(`/proc/${entry}/stat`, 'utf8'); } catch (error) {
        if (code(error) === 'ENOENT' || code(error) === 'ESRCH') continue;
        throw error;
      }
      const end = raw.lastIndexOf(')');
      const fields = raw.slice(end + 2).trim().split(/\s+/);
      const pid = Number(entry);
      rows.set(pid, {
        pid, parent: Number(fields[1]), group: Number(fields[2]), zombie: fields[0] === 'Z',
        started: fields[19], command: raw.slice(raw.indexOf('(') + 1, end),
      });
    }
  } else {
    const { stdout } = await promisify(execFile)('/bin/ps', ['-axo', 'pid=,ppid=,pgid=,stat=,lstart=,comm='], {
      timeout: 1000, maxBuffer: 4 * 1024 * 1024,
    });
    for (const line of stdout.trim().split('\n')) {
      const [id, parent, group, status, ...rest] = line.trim().split(/\s+/);
      if (!status) throw new TypeError("Cannot read properties of undefined (reading 'startsWith')");
      const pid = Number(id);
      rows.set(pid, { pid, parent: Number(parent), group: Number(group), zombie: status.startsWith('Z'),
        started: rest.slice(0, 5).join(' '), command: rest.slice(5).join(' ') });
    }
  }
  return rows;
}

export const shutdownTerminalProcesses: typeof Shutdown = async (terminals, {
  graceMs = process.env.OPENCHAMBER_DOCKER_HEALTH_TARGET ? 4000 : 20000, limitMs = graceMs,
} = {}) => {
  if (!terminals.length) return;
  if (process.platform === 'win32') {
    for (const target of terminals) {
      try { target.process.kill(); } catch { continue; }
    }
    return;
  }
  const deadline = Date.now() + Math.min(graceMs, limitMs);
  const state: State = { owned: new Map(), shells: new Map(), sent: new Set() };
  try {
    let rows = await snapshot();
    start(state, rows, terminals, basename);
    while (state.owned.size) {
      update(state, rows, signal);
      if (!state.owned.size) return;
      if (Date.now() >= deadline) {
        for (const { pid, group } of state.owned.values()) {
          if (pid === group) signal(-group, 'SIGKILL');
          signal(pid, 'SIGKILL');
        }
        return;
      }
      await new Promise(resolve => setTimeout(resolve, 250));
      rows = await snapshot();
    }
  } catch (error) {
    console.warn('Terminal graceful shutdown failed; forcing owned PTYs closed:', error instanceof Error ? error.message : undefined);
    for (const pid of state.owned.keys()) {
      try { signal(pid, 'SIGKILL'); } catch { continue; }
    }
    for (const target of terminals) {
      try { target.process.kill('SIGKILL'); } catch { continue; }
    }
  }
};
