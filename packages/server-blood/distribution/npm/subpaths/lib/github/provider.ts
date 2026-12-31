import { binding } from '../../native.js';
import { githubDescriptor } from './descriptor.js';
import * as auth from './auth.js';
import { getGhCliToken } from './gh-cli-credential.js';
import { listTrustedGitHubHosts } from './host-trust.js';
import { createGitHubAccounts } from './accounts.js';
import { createGitHubMutations } from './mutations.js';
import { createGitHubResources } from './resources.js';
import { readGitHubMedia } from './media.js';
import { isNetworkRepository, requireGitHubRepoNetwork } from './mappers.js';

const loadModules = async () => {
  const [octokit, summaries, rateLimit, patch, prStatus, checks, repo, forks, git] = await Promise.all([
    import('./octokit.js'), import('./pr-summaries.js'), import('./rate-limit.js'), import('./change-request-patch.js'),
    import('./pr-status.js'), import('./checks-summary.js'), import('./repo/index.js'), import('./repo/fork-detection.js'),
    import('../git/index.js'),
  ]);
  return { octokit, summaries, rateLimit, patch, prStatus, checks, repo, forks, git };
};
const deps = { githubDescriptor, ...auth, getGhCliToken, listTrustedGitHubHosts, createGitHubAccounts,
  createGitHubMutations, createGitHubResources, readGitHubMedia, isNetworkRepository, requireGitHubRepoNetwork, loadModules };
type Create = typeof import('../../../contracts/lib/github/provider.js').createProvider;
export const createProvider = binding<(wire: typeof deps, ...args: Parameters<Create>) => ReturnType<Create>>('github.provider').bind(null, deps);
