import { parser, select, sshOptions } from '../../forge-repo.js';
import { getRemotes, getStatus } from '../git/index.js';
import { normalizeGiteaInstance } from './instance.js';
type Api = typeof import('../../../contracts/lib/gitea/repo.js');
export type * from '../../../contracts/lib/gitea/repo.js';
export const parseGiteaRemoteUrl: Api['parseGiteaRemoteUrl'] =
  parser<ReturnType<Api['parseGiteaRemoteUrl']>>('gitea', normalizeGiteaInstance);
export const resolveGiteaReposFromDirectory: Api['resolveGiteaReposFromDirectory'] =
  async (directory, instance, explicit, dependencies = {}) => {
    const all = await (dependencies.getRemotes ?? getRemotes)(directory);
    const remotes = explicit ? all.filter(r => r?.name === explicit) : all;
    const options = await sshOptions(remotes, new URL(normalizeGiteaInstance(instance)).hostname.toLowerCase(), dependencies);
    const status = explicit ? null : await (dependencies.getStatus ?? getStatus)(directory, { mode: 'light' });
    const parse = (url: string) => parseGiteaRemoteUrl(url, instance, options);
    return { repos: select(remotes, explicit, status?.tracking, 'gitea', parse, !!explicit) };
  };
