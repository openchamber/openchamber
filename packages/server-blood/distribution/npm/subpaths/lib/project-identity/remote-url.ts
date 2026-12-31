import { binding } from '../../native.js';
import type * as Remote from '../../../contracts/lib/project-identity/remote-url.js';

const aliases = new Map([
  ['ssh.github.com', 'github.com'], ['altssh.gitlab.com', 'gitlab.com'], ['altssh.bitbucket.org', 'bitbucket.org'],
  ['ssh.dev.azure.com', 'dev.azure.com'], ['vs-ssh.visualstudio.com', 'dev.azure.com'],
]);
const folded = new Set(['github.com', 'gitlab.com', 'bitbucket.org', 'codeberg.org', 'dev.azure.com']);
export const KNOWN_FORGE_HOSTS: ReadonlySet<string> = new Set([...folded, ...aliases.keys()]);

function urlOf(raw: string) {
  const parsed = URL.parse(raw);
  if (!parsed) return null;
  const { hostname, protocol, pathname } = parsed;
  try { return { hostname, protocol, path: decodeURIComponent(pathname) }; }
  catch { return { hostname, protocol, path: pathname }; }
}
const parse = binding<(input: string, url: typeof urlOf) => ReturnType<typeof Remote.parseRemoteUrl>>('spaces.forgeParse');
const normalize = binding<(host: string, path: string, names: typeof aliases, insensitive: typeof folded) =>
  string | null>('spaces.forgeNormalize');
export const parseRemoteUrl: typeof Remote.parseRemoteUrl = raw => parse(raw, urlOf);
export const normalizeRemoteUrl: typeof Remote.normalizeRemoteUrl = (raw, { hostName } = {}) => {
  const parsed = parseRemoteUrl(raw);
  return parsed && normalize(hostName || parsed.host, parsed.path, aliases, folded);
};
