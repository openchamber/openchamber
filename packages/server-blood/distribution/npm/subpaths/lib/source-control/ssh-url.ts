import { binding } from '../../native.js';
import { isSourceControlString } from './input-guards.js';

type Input = string | null | undefined;
const parse = binding<(raw: string, url: URL | null) => { host: string; port: number } | null>('git.sshOrigin');
export function parseSshUrl(input: Input) {
  if (!isSourceControlString(input)) return null;
  const raw = input.trim();
  if (!raw) return null;
  if (!raw.includes('://')) return parse(raw, null);
  const url = URL.parse(raw);
  return url && parse(raw, url);
}
export function normalizeSshUrl(input: Input, { label = 'SSH' } = {}) {
  if (!isSourceControlString(input) || !input.trim()) return null;
  const endpoint = parseSshUrl(input);
  if (!endpoint) throw new Error(`${label} SSH URL must be an SSH address, such as ssh://git@example.com:2222`);
  return `ssh://${endpoint.host}${endpoint.port === 22 ? '' : `:${endpoint.port}`}`;
}
export function sshHostMatches(input: Input, host: string, port: number) {
  const endpoint = parseSshUrl(input);
  return endpoint !== null && endpoint.host === String(host).toLowerCase() && endpoint.port === port;
}
export function ownedSshInstance({ host, port, sshPort, knownSshHosts }: {
  host: string; port?: number; sshPort?: number; knownSshHosts?: { instance: string; sshUrl: string }[];
}) {
  if (port !== undefined || sshPort === undefined || !Array.isArray(knownSshHosts)) return null;
  const name = String(host ?? '').toLowerCase().replace(/\.$/, '');
  for (const entry of knownSshHosts) if (sshHostMatches(entry?.sshUrl, name, sshPort)) return entry.instance;
  return null;
}
