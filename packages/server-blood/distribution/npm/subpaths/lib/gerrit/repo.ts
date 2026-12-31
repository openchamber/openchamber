import { parser, select } from '../../forge-repo.js';
import { getRemotes, getStatus } from '../git/index.js';
import { normalizeGerritInstance } from './instance.js';
type Api = typeof import('../../../contracts/lib/gerrit/repo.js');
export type * from '../../../contracts/lib/gerrit/repo.js';
export const parseGerritRemoteUrl: Api['parseGerritRemoteUrl'] =
  parser<ReturnType<Api['parseGerritRemoteUrl']>>('gerrit', normalizeGerritInstance);
export const resolveGerritProjectsFromDirectory: Api['resolveGerritProjectsFromDirectory'] =
  async (directory, instance, explicit, dependencies = {}) => {
    const remotes = await (dependencies.getRemotes ?? getRemotes)(directory);
    const status = explicit ? null : await (dependencies.getStatus ?? getStatus)(directory, { mode: 'light' });
    const parse = (url: string) => parseGerritRemoteUrl(url, instance);
    return { repos: select(remotes, explicit, status?.tracking, 'gerrit', parse, !!explicit) };
  };
