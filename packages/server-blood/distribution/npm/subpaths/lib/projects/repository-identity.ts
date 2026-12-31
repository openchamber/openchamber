import { binding } from '../../native.js';
import type { RepositoryRemote } from '../../../contracts/lib/projects/repository-identity.js';
export type { RepositoryRemote };

function parse(value: string) {
  const url = URL.parse(value);
  if (!url) return null;
  try {
    return { protocol: url.protocol, hostname: url.hostname, port: url.port, path: decodeURIComponent(url.pathname) };
  } catch {
    return null;
  }
}
const normalize = binding<(value: string, parser: typeof parse) => string | null>('spaces.remoteIdentity');
const select = binding<(rows: readonly RepositoryRemote[]) => RepositoryRemote | undefined>('spaces.remoteFirst');
export const normalizeRepositoryUrl = (value: string) => normalize(value, parse);
export function repositoryIdentityOfRemotes(remotes: readonly RepositoryRemote[]) {
  const selected = select(remotes);
  return selected ? normalizeRepositoryUrl(selected.fetchUrl) : null;
}
