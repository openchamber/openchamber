import { binding } from '../../native.js';
import type * as API from '../../../contracts/lib/dev-servers/parse.js';
import type { DevServerListener } from '../../../contracts/lib/dev-servers/parse.js';
export type { DevServerExclusions, DevServerListener } from '../../../contracts/lib/dev-servers/parse.js';

type Read = (output: string | null) => DevServerListener[];
const lsof = binding<Read>('devServer.lsof');
const netstat = binding<Read>('devServer.netstat');
const proc = binding<Read>('devServer.proc');
const candidate = binding<(row: DevServerListener, ports: number[], pids: number[]) => boolean>('devServer.candidate');
const byPort = (a: DevServerListener, b: DevServerListener) => a.port - b.port;
export const isLocallyReachableHost = binding<typeof API.isLocallyReachableHost>('devServer.reachable');
export const parseLsofCwds = binding<typeof API.parseLsofCwds>('devServer.directories');
export const parseLsofListeners: Read = output => lsof(output).sort(byPort);
export const parseNetstatListeners: Read = output => netstat(output).sort(byPort);
export const parseProcNetTcpListeners: Read = output => proc(output).sort(byPort);
export const selectDevServerCandidates: typeof API.selectDevServerCandidates = (rows, { ownPorts = [], ownPids = [] } = {}) =>
  rows.filter(row => candidate(row, ownPorts, ownPids));
