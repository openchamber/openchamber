import { gitIdentityIdOf, identityRemoteNameOf, type ProjectIdentity } from './identity.js';
import { KNOWN_FORGE_HOSTS, normalizeRemoteUrl, parseRemoteUrl } from './remote-url.js';

export interface GitRunResult {
  success: boolean;
  stdout: string;
  message?: string;
  timedOut?: boolean;
  spawnFailed?: boolean;
}

export interface GitConfigStamp {
  path: string;
  mtimeMs: number;
  size: number;
}

export type IdentityProbe =
  | { status: 'resolved'; identity: ProjectIdentity; gitConfig: GitConfigStamp | null }
  | { status: 'failed'; reason: string };

export interface GitProbeDependencies {
  runGit: (cwd: string, args: string[], options: { timeoutMs: number }) => Promise<GitRunResult>;
  resolveSshHostName: (alias: string) => Promise<string | null>;
  realpath: (value: string) => Promise<string>;
  statGitConfig: (configPath: string) => Promise<GitConfigStamp | null>;
  path: { relative: (from: string, to: string) => string; join: (...parts: string[]) => string; isAbsolute: (value: string) => boolean; resolve: (...parts: string[]) => string };
  timeoutMs?: number;
}

const NOT_A_REPOSITORY = /not a git repository|this operation must be run in a work tree/i;

const parseRemoteList = (stdout: string) => {
  const urls = new Map<string, string>();
  for (const line of stdout.split(/\r?\n/)) {
    const match = line.match(/^(\S+)\s+(.+?)\s+\(fetch\)$/);
    if (match?.[1] && match[2] && !urls.has(match[1])) urls.set(match[1], match[2]);
  }
  return urls;
};

export const createGitIdentityProbe = (deps: GitProbeDependencies) => {
  const { runGit, resolveSshHostName, realpath, statGitConfig, path, timeoutMs = 5_000 } = deps;

  const remoteKeyOf = async (url: string) => {
    const parsed = parseRemoteUrl(url);
    if (!parsed) return null;
    const host = parsed.host.toLowerCase();
    const hostName = parsed.transport === 'ssh' && !KNOWN_FORGE_HOSTS.has(host)
      ? await resolveSshHostName(parsed.host).catch(() => null)
      : null;
    return normalizeRemoteUrl(url, hostName ? { hostName } : {});
  };

  const probe = async (directory: string, pathId: string): Promise<IdentityProbe> => {
    const localIdentity = (gitConfig: GitConfigStamp | null): IdentityProbe => ({ status: 'resolved', identity: { kind: 'path', id: pathId }, gitConfig });
    const located = await runGit(directory, ['rev-parse', '--path-format=absolute', '--show-toplevel', '--git-common-dir'], { timeoutMs });
    if (!located.success) {
      if (!located.timedOut && !located.spawnFailed && NOT_A_REPOSITORY.test(located.message ?? '')) return localIdentity(null);
      return { status: 'failed', reason: located.timedOut ? 'git timed out' : (located.message || 'git failed') };
    }
    const [topLevel, commonDir] = located.stdout.split(/\r?\n/).map((line) => line.trim());
    if (!topLevel || !commonDir) return { status: 'failed', reason: 'git did not report the repository root' };
    const gitConfig = await statGitConfig(path.join(path.isAbsolute(commonDir) ? commonDir : path.resolve(directory, commonDir), 'config'));

    const listed = await runGit(directory, ['remote', '-v'], { timeoutMs });
    if (!listed.success) return { status: 'failed', reason: listed.timedOut ? 'git timed out' : (listed.message || 'git remote failed') };

    const keys = new Map<string, string>();
    for (const [name, url] of parseRemoteList(listed.stdout)) {
      const key = await remoteKeyOf(url);
      if (key) keys.set(name, key);
    }
    const name = identityRemoteNameOf([...keys.keys()]);
    const url = name ? keys.get(name) : undefined;
    if (!name || !url) return localIdentity(gitConfig);

    const [realTop, realDirectory] = await Promise.all([realpath(topLevel).catch(() => topLevel), realpath(directory).catch(() => directory)]);
    const relative = path.relative(realTop, realDirectory).replace(/\\/g, '/');
    if (relative === '..' || relative.startsWith('../') || path.isAbsolute(relative)) return { status: 'failed', reason: 'project folder is outside its repository root' };
    const upstream = name === 'origin' ? keys.get('upstream') : undefined;
    const identity: Extract<ProjectIdentity, { kind: 'git' }> = { kind: 'git', id: gitIdentityIdOf(url, relative), remote: { name, url }, subpath: relative };
    if (upstream && upstream !== url) identity.upstream = upstream;
    return { status: 'resolved', identity, gitConfig };
  };

  return { probe };
};
