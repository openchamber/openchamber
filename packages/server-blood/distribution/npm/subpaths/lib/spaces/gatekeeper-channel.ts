import { readFileSync } from 'node:fs';
import { isIP } from 'node:net';
import { binding } from '../../native.js';
import { execChannel } from '../../isolated-channel.js';
import { SpaceError } from './errors.js';
import { tail } from './exec-http.js';
import { ROLE_GATEKEEPER } from './labels.js';
import type { CommandOptions, CommandResult } from './command-contracts.js';
import {
  GATEKEEPER_BIND_PATH as address, GATEKEEPER_PROGRAM_DIRECTORY as directory,
  GATEKEEPER_PROGRAM_PATH as program, IMAGE_ONLY_PATH, IMAGE_SH,
} from './layout.js';

export const GATEKEEPER_PROGRAM = readFileSync(new URL('./gatekeeper-program.cjs', import.meta.url), 'utf8');
export interface GatekeeperGrant {
  id: string;
  upstream: string | null;
  header?: string | null;
  secret?: string | null;
  headers?: Record<string, string>;
}
interface NetworkPolicy { mode: 'allowlist' | 'open'; domains?: string[] }
export interface GatekeeperChannelOptions {
  exec: (spaceId: string, argv: string[], options: CommandOptions & { target: string }) => Promise<CommandResult>;
  wait?: (milliseconds: number) => Promise<void>;
  now?: () => number;
}
interface Reports {
  journal: {
    records: { at: string; listener: string; host: string; port: number; decision: string }[];
    dropped: number;
    since: string;
  };
  policy: { mode: string; domains: string[]; grants: string[] };
}
const project = binding<<K extends keyof Reports>(kind: K, input: unknown) => Reports[K] | null>('isolated.control');
const install = `${IMAGE_ONLY_PATH} mkdir -p ${directory} && printf '%s' "$1" > ${address}.new && mv ${address}.new ${address} && cat > ${program}.new && mv ${program}.new ${program}`;

export function createGatekeeperChannel({ exec, wait, now }: GatekeeperChannelOptions) {
  const { waitUntilReady, request, unreadable } = execChannel((id, args, options) =>
    exec(id, args, { ...options, target: ROLE_GATEKEEPER }), true, wait, now);
  async function writeProgram(id: string, { bindAddress }: { bindAddress: string }) {
    if (!isIP(bindAddress) || bindAddress === '0.0.0.0' || bindAddress === '::') {
      throw new SpaceError('gatekeeper_address_unknown',
        "The address of the network filter on the space's network is not known, so its listeners cannot be bound to it.");
    }
    const result = await exec(id, [IMAGE_SH, '-c', install, 'sh', bindAddress], { stdin: GATEKEEPER_PROGRAM, target: ROLE_GATEKEEPER });
    if (result.code !== 0) throw new SpaceError('gatekeeper_setup_failed',
      `Could not store the network filter's program: ${tail(result.stderr) || `exit code ${result.code}`}`);
  }
  async function post(id: string, path: string, data: NetworkPolicy | GatekeeperGrant, action: string) {
    const { status, body } = await request(id, { path, method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify(data) });
    if (status !== 200) throw new SpaceError('gatekeeper_refused',
      `The network filter refused to ${action}: ${tail(body) || `status ${status}`}`, { status });
  }
  async function report<K extends keyof Reports>(id: string, kind: K) {
    const { status, body } = await request(id, { path: `/${kind}` });
    if (status !== 200) throw unreadable(`answered ${status} for its ${kind}`);
    if (kind === 'policy' && body.length > 262144) throw unreadable('answered with a policy larger than the host reads');
    if (body.length > 1048576) throw unreadable(`answered with a journal of ${body.length} characters, more than the 1048576 the host reads`);
    let data: unknown;
    try { data = JSON.parse(body); } catch { throw unreadable(`answered with a ${kind} that is not JSON`); }
    const projected = project(kind, data);
    if (!projected) throw unreadable(`answered with a ${kind} that holds no ${kind === 'policy' ? 'lists' : 'records'}`);
    return projected;
  }
  return {
    writeProgram, waitUntilReady,
    setNetwork: (id: string, { mode, domains = [] }: NetworkPolicy) =>
      post(id, '/network', { mode, domains }, 'change the network of this space'),
    addGrant(spaceId: string, { id, upstream, header = null, secret = null, headers = {} }: GatekeeperGrant) {
      const body: GatekeeperGrant = { id, upstream };
      if (secret !== null) Object.assign(body, { header, secret });
      if (Object.keys(headers).length) body.headers = headers;
      return post(spaceId, '/grants', body, `add the grant '${id}'`);
    },
    readPolicy: (id: string) => report(id, 'policy'),
    readJournal: (id: string) => report(id, 'journal'),
  };
}
