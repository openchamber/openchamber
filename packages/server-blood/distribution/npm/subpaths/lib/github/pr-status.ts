import { stat } from 'node:fs/promises';
import { binding } from '../../native.js';
import { getRemotes, getTrackingBranch, isAncestorOfHead, isPatchEquivalentOfHead } from '../git/index.js';
import { canonicalRepository, resolveGitHubRepoFromDirectory } from './repo/index.js';
import { noteIfGitHubRateLimit } from './rate-limit.js';
import { getOctokitCacheIdentity } from './octokit.js';

const deps = { stat, getRemotes, getTrackingBranch, isAncestorOfHead, isPatchEquivalentOfHead,
  canonicalRepository, resolveGitHubRepoFromDirectory, noteIfGitHubRateLimit, getOctokitCacheIdentity };
type API = typeof import('../../../contracts/lib/github/pr-status.js');
export const { invalidateRepoPullsCache, isHistoricalPrOfCheckout, findBranchPrCandidates, resolveGitHubPrStatus } =
  binding<(wire: typeof deps) => API>('github.discovery')(deps);
