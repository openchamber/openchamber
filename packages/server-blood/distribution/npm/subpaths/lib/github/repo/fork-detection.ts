import { binding } from '../../../native.js';
import { canonicalRepository, resolveGitHubRepoFromDirectory } from './index.js';
import { getOctokitCacheIdentity } from '../octokit.js';

const deps = { canonicalRepository, resolveGitHubRepoFromDirectory, getOctokitCacheIdentity };
type Read = typeof import('../../../../contracts/lib/github/repo/fork-detection.js').resolveRepoNetwork;
export const resolveRepoNetwork = binding<(wire: typeof deps) => Read>('github.networkReader')(deps);
