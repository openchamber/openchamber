import { binding } from '../../native.js';
import { gitIdentityIdOf, identityRemoteNameOf } from './identity.js';
import { parseRemoteUrl, normalizeRemoteUrl, KNOWN_FORGE_HOSTS } from './remote-url.js';
import type { createGitIdentityProbe as Create, IdentityProbe, GitConfigStamp } from '../../../contracts/lib/project-identity/git-probe.js';
export type * from '../../../contracts/lib/project-identity/git-probe.js';

const fetchUrls = binding<(output: string) => Map<string, string>>('spaces.forgeFetchUrls');
export const createGitIdentityProbe: typeof Create = ({
  path, runGit, statGitConfig, realpath, resolveSshHostName, timeoutMs = 5000,
}) => {
  const failed = (reason: string): IdentityProbe => ({ status: 'failed', reason });
  const resolve = (dir: string) => realpath(dir).catch(() => dir);
  async function probe(directory: string, pathId: string): Promise<IdentityProbe> {
    const local = (gitConfig: GitConfigStamp | null): IdentityProbe =>
      ({ status: 'resolved', identity: { kind: 'path', id: pathId }, gitConfig });
    const location = await runGit(directory, ['rev-parse', '--path-format=absolute', '--show-toplevel', '--git-common-dir'], { timeoutMs });
    if (!location.success) {
      if (location.timedOut) return failed('git timed out');
      if (!location.spawnFailed && /not a git repository|this operation must be run in a work tree/i.test(location.message ?? '')) {
        return local(null);
      }
      return failed(location.message || 'git failed');
    }
    const [root, common] = location.stdout.split(/\r?\n/).map(line => line.trim());
    if (!root || !common) return failed('git did not report the repository root');
    const gitConfig = await statGitConfig(path.join(path.isAbsolute(common) ? common : path.resolve(directory, common), 'config'));
    const remotes = await runGit(directory, ['remote', '-v'], { timeoutMs });
    if (!remotes.success) return failed(remotes.timedOut ? 'git timed out' : remotes.message || 'git remote failed');
    const keys = new Map<string, string>();
    for (const [remote, address] of fetchUrls(remotes.stdout)) {
      const parsed = parseRemoteUrl(address);
      if (!parsed) continue;
      const alias = parsed.transport === 'ssh' && !KNOWN_FORGE_HOSTS.has(parsed.host.toLowerCase())
        ? await resolveSshHostName(parsed.host).catch(() => null) : null;
      const key = normalizeRemoteUrl(address, alias ? { hostName: alias } : {});
      if (key) keys.set(remote, key);
    }
    const name = identityRemoteNameOf([...keys.keys()]);
    const url = name && keys.get(name);
    if (!name || !url) return local(gitConfig);
    const [base, target] = await Promise.all([resolve(root), resolve(directory)]);
    const subpath = path.relative(base, target).replace(/\\/g, '/');
    if (subpath === '..' || subpath.startsWith('../') || path.isAbsolute(subpath)) return failed('project folder is outside its repository root');
    const identity: Extract<IdentityProbe, { status: 'resolved' }>['identity'] = {
      kind: 'git', id: gitIdentityIdOf(url, subpath), remote: { name, url }, subpath,
    };
    const upstream = keys.get('upstream');
    if (name === 'origin' && upstream && upstream !== url) identity.upstream = upstream;
    return { status: 'resolved', identity, gitConfig };
  }
  return { probe };
};
