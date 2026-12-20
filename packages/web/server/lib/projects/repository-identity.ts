const CASE_INSENSITIVE_HOSTS = new Set(['github.com', 'gitlab.com', 'bitbucket.org', 'codeberg.org']);
const DEFAULT_PORTS = new Map([['http:', '80'], ['https:', '443'], ['ssh:', '22'], ['git:', '9418']]);
const SCP_LIKE = /^(?:[^@/\s]+@)?([^:/\s]+):(?!\/\/)(.+)$/;

const cleanPath = (value: string) => value
  .replace(/\\/g, '/')
  .replace(/^\/+/, '')
  .replace(/\/+$/, '')
  .replace(/\.git$/i, '')
  .replace(/\/+$/, '');

const join = (host: string, port: string | null, repositoryPath: string) => {
  const lowerHost = host.toLowerCase();
  const cleaned = cleanPath(repositoryPath);
  if (!lowerHost || !cleaned) return null;
  const normalizedPath = CASE_INSENSITIVE_HOSTS.has(lowerHost) ? cleaned.toLowerCase() : cleaned;
  return `${lowerHost}${port ? `:${port}` : ''}/${normalizedPath}`;
};

export const normalizeRepositoryUrl = (remoteUrl: string): string | null => {
  const value = remoteUrl.trim();
  if (!value) return null;
  if (!/^[a-z][a-z0-9+.-]*:\/\//i.test(value)) {
    const scp = SCP_LIKE.exec(value);
    if (scp?.[1] && scp[2] && !/^[a-z]$/i.test(scp[1])) return join(scp[1], null, scp[2]);
    return null;
  }
  let url: URL;
  try {
    url = new URL(value);
  } catch {
    return null;
  }
  if (url.protocol === 'file:') return null;
  const port = url.port && url.port !== DEFAULT_PORTS.get(url.protocol) ? url.port : null;
  try {
    return join(url.hostname, port, decodeURIComponent(url.pathname));
  } catch {
    return null;
  }
};

export interface RepositoryRemote {
  name: string;
  fetchUrl: string;
}

export const repositoryIdentityOfRemotes = (remotes: readonly RepositoryRemote[]): string | null => {
  const origin = remotes.find((remote) => remote.name === 'origin') ?? (remotes.length === 1 ? remotes[0] : undefined);
  return origin ? normalizeRepositoryUrl(origin.fetchUrl) : null;
};
