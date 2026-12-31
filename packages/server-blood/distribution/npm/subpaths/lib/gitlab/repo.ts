import { binding } from '../../native.js';
import { parser, select, sshOptions } from '../../forge-repo.js';
import { getRemotes, getStatus } from '../git/index.js';
import { normalizeGitLabInstance } from './instance.js';
type Api = typeof import('../../../contracts/lib/gitlab/repo.js');
export type * from '../../../contracts/lib/gitlab/repo.js';
export const parseGitLabRemoteUrl: Api['parseGitLabRemoteUrl'] =
  parser<ReturnType<Api['parseGitLabRemoteUrl']>>('gitlab', normalizeGitLabInstance);
const sshPath = parser<string | null>('ssh', normalizeGitLabInstance);
export const parseGitLabSshProjectPath: Api['parseGitLabSshProjectPath'] = raw => sshPath(raw, '');
const rank = binding<(remotes: readonly { name: string }[], explicit: string | undefined, tracking: string | null | undefined,
  kind: string) => string[]>('forges.rank');
export const rankGitLabRemotes: Api['rankGitLabRemotes'] = (remotes, explicit, tracking) =>
  rank(remotes, explicit, tracking, 'gitlab');
export const resolveGitLabProjectsFromDirectory: Api['resolveGitLabProjectsFromDirectory'] =
  async (directory, instance, explicit, dependencies = {}) => {
    const host = new URL(normalizeGitLabInstance(instance)).hostname.toLowerCase();
    const exact = !!dependencies.exactRemote;
    const [all, status] = await Promise.all([
      (dependencies.getRemotes ?? getRemotes)(directory),
      exact ? null : (dependencies.getStatus ?? getStatus)(directory, { mode: 'light' }),
    ]);
    const one = exact && all.find(r => r?.name === explicit);
    const remotes = exact ? one ? [one] : [] : all;
    const options = await sshOptions(remotes, host, dependencies);
    const parse = (url: string) => parseGitLabRemoteUrl(url, instance, options);
    const projects = select(remotes, explicit, status?.tracking, 'gitlab', parse, exact);
    return { branch: status?.current || '', tracking: status?.tracking || '', projects };
  };
