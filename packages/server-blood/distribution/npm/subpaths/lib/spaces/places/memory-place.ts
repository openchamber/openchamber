import { randomBytes } from 'node:crypto';
import { createServer, type Server } from 'node:http';
import { connect } from 'node:net';
import { once } from 'node:events';
import { binding } from '../../../native.js';
import { SpaceError } from '../errors.js';
import { requireSpaceId, ROLE_SPACE, ROLE_GATEKEEPER } from '../labels.js';
import type { createMemoryPlace as Create } from '../../../../contracts/lib/spaces/places/memory-place.js';
import type { CommandResult } from '../command-contracts.js';

type Place = ReturnType<typeof Create>;
type Entry = Awaited<ReturnType<Place['list']>>[number];
type Input = Parameters<Place['create']>[0];
const initial = binding<(spec: Input, state: 'running') => Entry>('isolated.placeState');
const command = binding<(id: string, argv: string[], hostname: string, target?: string) => CommandResult>('isolated.memoryCommand');
const program = [
  'const [hostname, ...command] = process.argv.slice(1);',
  'const line = command.join(" ");',
  'if (line === "cat /etc/hostname") process.stdout.write(hostname + "\\n");',
  'else process.exitCode = 127;',
].join(' ');
const loopback = '127.0.0.1';
export const createMemoryPlace: typeof Create = ({ id = 'memory' } = {}) => {
  const entries = new Map<string, { info: Entry; http: Server; names: Map<string, string> }>();
  const get = (key: string) => {
    const entry = entries.get(requireSpaceId(key));
    if (!entry) throw new SpaceError('space_not_found', `Space ${key} does not exist`);
    return entry;
  };
  const hostname = (key: string, target = ROLE_SPACE) => {
    if (target !== ROLE_SPACE && target !== ROLE_GATEKEEPER) throw new SpaceError('invalid_exec_target',
      `A command runs in the space or in its gatekeeper, not in '${target}'`);
    const value = entries.get(requireSpaceId(key))?.names.get(target);
    if (!value) throw new SpaceError(target === ROLE_GATEKEEPER ? 'gatekeeper_missing' : 'space_not_found',
      `Space ${key} has no ${target} container`);
    return value;
  };
  const running = (key: string) => {
    const name = hostname(key);
    const entry = get(key);
    if (entry.info.state !== 'running') throw new SpaceError('space_not_running', `Space ${key} is stopped`);
    return { name, server: entry.http };
  };
  return {
    id,
    check: async () => ({ available: true, version: 'memory', os: 'none', arch: 'none', hostIsolation: true }),
    pullImage: async () => {},
    imagePulling: () => false,
    async create(spec) {
      const spaceId = requireSpaceId(spec.id);
      if (entries.has(spaceId)) throw new SpaceError('space_name_taken', `Space ${spaceId} already exists`);
      const http = createServer((req, res) => {
        res.setHeader('content-type', 'application/json');
        res.end(JSON.stringify({ status: 'ok', isOpenCodeReady: true, spaceId, path: req.url }));
      });
      const names = new Map([ROLE_SPACE, ROLE_GATEKEEPER].map(role => [role, randomBytes(6).toString('hex')]));
      entries.set(spaceId, { info: initial(spec, 'running'), http, names });
      try { await once(http.listen(0, loopback), 'listening'); }
      catch (error) { entries.delete(spaceId); http.close(); throw error; }
    },
    list: async () => Array.from(entries.values(), ({ info }) => ({ ...info })),
    exec: async (key, argv, options = {}) => command(key, argv, hostname(key, options.target), options.target),
    execArgv: async key => [process.execPath, '-e', program, running(key).name],
    async connect(key) {
      const address = running(key).server.address();
      if (!address || typeof address === 'string') throw new TypeError('Missing memory space TCP address');
      return connect({ host: loopback, port: address.port });
    },
    async stop(key) { Object.assign(get(key).info, { state: 'exited', gatekeeperRunning: false }); },
    async start(key) { Object.assign(get(key).info, { state: 'running', stoppedIdle: false, gatekeeperRunning: true }); },
    async remove(key) {
      const entry = entries.get(requireSpaceId(key));
      if (!entry) return { removed: [], failed: [] };
      entry.http.close();
      entries.delete(key);
      const removed = Array.from(entry.names.keys(), role => ({ kind: 'container', name: `${key}-${role}` }));
      removed.push({ kind: 'space', name: key });
      return { removed, failed: [] };
    },
    async verify(key) { get(key); hostname(key, ROLE_GATEKEEPER); return []; },
  };
};
