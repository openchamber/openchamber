import type { ChildProcess, spawn as Spawn } from 'node:child_process';
import { readFile as readFromDisk } from 'node:fs/promises';
import { binding } from '../../native.js';
import { hasProperties } from '../shared/object-guards.js';
import { createDevServerPageProber } from './page-probe.js';
import { parseLsofCwds, parseLsofListeners, parseNetstatListeners, parseProcNetTcpListeners, selectDevServerCandidates, type DevServerListener } from './parse.js';
import type * as API from '../../../contracts/lib/dev-servers/routes.js';
export type { DevServer, DevServerDiscoveryResult, DevServerRouteApp, DevServerRouteOptions, DevServerScanner, DevServerScannerOptions } from '../../../contracts/lib/dev-servers/routes.js';

type Failure = Extract<API.DevServerDiscoveryResult, { ok: false }>;
const ownServers = binding<(processes: string | null) => number[]>('devServer.own');
const run = (spawn: typeof Spawn, command: string, args: string[]) => new Promise<string | null>(resolve => {
  let child: ChildProcess;
  try { child = spawn(command, args, { windowsHide: true, stdio: ['ignore', 'pipe', 'ignore'] }); } catch { return resolve(null); }
  let output = '';
  let done = false;
  function finish(value: string | null) {
    if (done) return;
    done = true;
    clearTimeout(timer);
    try { child.kill(); } catch { resolve(value); return; }
    resolve(value);
  }
  const timer = setTimeout(finish, 2500, null);
  child.stdout?.on('data', chunk => { output += String(chunk); });
  child.on('error', () => finish(null));
  child.on('close', code => finish(code === 0 || output ? output : null));
});
export const createDevServerScanner: typeof API.createDevServerScanner = ({ spawn, platform, readFile = readFromDisk }) => {
  let cache: { at: number; listeners: DevServerListener[] } | undefined;
  async function identify(listeners: DevServerListener[]) {
    const pids = [...new Set(listeners.flatMap(({ pid }) => Number.isInteger(pid) ? [pid] : []))].join(',');
    if (!pids) return listeners;
    const [folders, processes] = await Promise.all([
      run(spawn, 'lsof', ['-a', '-d', 'cwd', '-p', pids, '-F', 'pn']), run(spawn, 'ps', ['-ww', '-p', pids, '-o', 'pid=,args=']),
    ]);
    const own = ownServers(processes);
    const directories = parseLsofCwds(folders);
    return listeners.filter(({ pid }) => pid === null || !own.includes(pid)).map(row => {
      const directory = row.pid === null ? undefined : directories.get(row.pid);
      return directory ? { ...row, directory } : row;
    });
  }
  async function scan(): Promise<DevServerListener[] | Failure> {
    if (platform === 'win32') {
      const output = await run(spawn, 'netstat', ['-ano']);
      return output === null ? { ok: false, reason: 'netstat-unavailable' } : parseNetstatListeners(output);
    }
    const [lsof, ...tables] = await Promise.all([
      run(spawn, 'lsof', ['-iTCP', '-sTCP:LISTEN', '-P', '-n', '-F', 'pcn']),
      ...['/proc/net/tcp', '/proc/net/tcp6'].map(path => readFile(path, 'utf8').catch(() => null)),
    ]);
    if (lsof === null && tables.every(table => table === null)) return { ok: false, reason: 'no-listener-source' };
    const merged = new Map<number, DevServerListener>();
    for (const row of [...parseLsofListeners(lsof), ...tables.flatMap(parseProcNetTcpListeners)]) if (!merged.has(row.port)) merged.set(row.port, row);
    return identify([...merged.values()].sort((a, b) => a.port - b.port));
  }
  return {
    async discover({ ownPorts = [] } = {}) {
      const at = Date.now();
      if (!cache || at - cache.at >= 3000) {
        const listeners = await scan();
        if (!Array.isArray(listeners)) return listeners;
        cache = { at, listeners };
      }
      const servers = selectDevServerCandidates(cache.listeners, { ownPorts, ownPids: [process.pid] });
      return { ok: true, servers: servers.map(row => ({ ...row, url: `http://localhost:${row.port}/` })) };
    },
  };
};
export const registerDevServerRoutes: typeof API.registerDevServerRoutes = (app, { scanner, getOwnPorts, pageProber = createDevServerPageProber() }) => {
  app.get('/api/dev-servers', async (_req, res) => {
    try {
      const result = await scanner.discover({ ownPorts: getOwnPorts() });
      if (!result.ok) { res.status(503).json({ error: 'Port discovery is unavailable', reason: result.reason }); return; }
      const pages = await pageProber.describe(result.servers);
      res.json({ servers: result.servers.map(server => {
        const page = pages.get(server.port);
        return page === undefined ? server : { ...server, page };
      }) });
    } catch (error) {
      res.status(500).json({ error: (hasProperties(error) ? error.message : undefined) || 'Port discovery failed' });
    }
  });
};
