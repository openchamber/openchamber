
type RemoteTransport = 'ssh' | 'other';

interface ParsedRemoteUrl {
  host: string;
  path: string;
  transport: RemoteTransport;
}

const URL_SCHEME = /^([a-z][a-z0-9+.-]*):\/\//i;
const SCP_LIKE = /^(?:[^@/:\s]+@)?(\[[^\]]+\]|[^/:\s]+):(?!\/\/)(.+)$/;
const WINDOWS_DRIVE = /^[a-z]:[\\/]/i;

const HOST_ALIASES = new Map([
  ['ssh.github.com', 'github.com'],
  ['altssh.gitlab.com', 'gitlab.com'],
  ['altssh.bitbucket.org', 'bitbucket.org'],
  ['ssh.dev.azure.com', 'dev.azure.com'],
  ['vs-ssh.visualstudio.com', 'dev.azure.com'],
]);

const CASE_INSENSITIVE_HOSTS = new Set(['github.com', 'gitlab.com', 'bitbucket.org', 'codeberg.org', 'dev.azure.com']);

export const KNOWN_FORGE_HOSTS: ReadonlySet<string> = new Set([...CASE_INSENSITIVE_HOSTS, ...HOST_ALIASES.keys()]);

const decodedPathOf = (pathname: string) => {
  try {
    return decodeURIComponent(pathname);
  } catch {
    return pathname;
  }
};

const stripBrackets = (host: string) => (host.startsWith('[') && host.endsWith(']') ? host.slice(1, -1) : host);

export const parseRemoteUrl = (value: string): ParsedRemoteUrl | null => {
  const raw = value.trim();
  if (!raw || WINDOWS_DRIVE.test(raw) || raw.startsWith('/') || raw.startsWith('.') || raw.startsWith('~')) return null;
  const scheme = raw.match(URL_SCHEME)?.[1]?.toLowerCase();
  if (scheme) {
    if (scheme === 'file') return null;
    let parsed: URL;
    try {
      parsed = new URL(raw);
    } catch {
      return null;
    }
    const host = stripBrackets(parsed.hostname);
    if (!host) return null;
    return { host, path: decodedPathOf(parsed.pathname), transport: scheme.includes('ssh') ? 'ssh' : 'other' };
  }
  const scp = raw.match(SCP_LIKE);
  if (!scp?.[1] || !scp[2]) return null;
  return { host: stripBrackets(scp[1]), path: scp[2], transport: 'ssh' };
};

const normalizePath = (value: string) => value
  .replace(/\\/g, '/')
  .split('/')
  .filter((segment) => segment.length > 0 && segment !== '.')
  .join('/')
  .replace(/\.git$/i, '');

const azureKeyOf = (host: string, path: string) => {
  const segments = path.split('/');
  if (host === 'dev.azure.com') {
    if (segments[0]?.toLowerCase() === 'v3' && segments.length === 4) {
      return `dev.azure.com/${segments[1]}/${segments[2]}/_git/${segments[3]}`;
    }
    return `dev.azure.com/${path}`;
  }
  const org = host.match(/^([^.]+)\.visualstudio\.com$/)?.[1];
  if (org && segments.length >= 3 && segments[segments.length - 2]?.toLowerCase() === '_git') {
    return `dev.azure.com/${org}/${segments.slice(0, -2).join('/')}/_git/${segments[segments.length - 1]}`;
  }
  return null;
};

export const normalizeRemoteUrl = (value: string, { hostName }: { hostName?: string } = {}): string | null => {
  const parsed = parseRemoteUrl(value);
  if (!parsed) return null;
  const rawHost = (hostName || parsed.host).trim().toLowerCase().replace(/\.$/, '');
  const host = HOST_ALIASES.get(rawHost) ?? rawHost;
  const path = normalizePath(parsed.path);
  if (!host || !path) return null;
  const key = azureKeyOf(host, path) ?? `${host}/${path}`;
  const keyHost = key.slice(0, key.indexOf('/'));
  return CASE_INSENSITIVE_HOSTS.has(keyHost) ? key.toLowerCase() : key;
};
