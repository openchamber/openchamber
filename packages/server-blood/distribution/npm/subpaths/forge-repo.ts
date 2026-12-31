import { binding } from './native.js';
import { splitProjectPath } from './lib/source-control/project-path.js';
import { sshHostMatches } from './lib/source-control/ssh-url.js';
import { sshRemoteUrlsReaching } from './lib/git/ssh-host-alias.js';

type Remote = { name: string; pushUrl?: string; fetchUrl: string };
type Options = { sshUrl?: string | null; sshHosts?: ReadonlySet<string> | null };
const parse = binding<<T>(kind: string, raw: string | null | undefined, instance: string, options: Options,
  matches: typeof sshHostMatches, split: typeof splitProjectPath, normalize: (value: string) => string,
  decode: (value: string) => string | null) => T>('forges.parseRepo');
function decodePath(value: string) {
  try { return decodeURIComponent(value); } catch { return null; }
}
export function parser<T>(kind: string, normalize: (value: string) => string) {
  return (raw: string | null | undefined, instance: string, options: Options = {}) =>
    parse<T>(kind, raw, instance, options, sshHostMatches, splitProjectPath, normalize, kind === 'gerrit' ? decodePath : decodeURIComponent);
}
export const select = binding<<T>(remotes: readonly Remote[], explicit: string | null | undefined, tracking: string | null | undefined,
  kind: string, parseUrl: (raw: string) => T | null, exact: boolean) => (T & { remoteName: string })[]>('forges.selectRepos');
export async function sshOptions(remotes: readonly Remote[], host: string, options: {
  sshHostReaches?: Parameters<typeof sshRemoteUrlsReaching>[2]; sshUrl?: string | null;
}) {
  const urls = remotes.flatMap(r => [r?.pushUrl, r?.fetchUrl]);
  const sshHosts = await sshRemoteUrlsReaching(urls, host, options.sshHostReaches);
  return { sshHosts, sshUrl: options.sshUrl ?? null };
}
