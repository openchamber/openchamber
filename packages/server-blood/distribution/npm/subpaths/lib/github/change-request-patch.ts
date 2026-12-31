import assert from 'node:assert/strict';
import { binding } from '../../native.js';
import { documentDataUrl } from '../source-control/document-versions.js';
import { changeRequestNetworkTarget } from '../source-control/repository-network.js';
import { markGitHubAuthAccountInvalid } from './auth.js';
import { getOctokitForAccountId, getOctokitForHost } from './octokit.js';
import { resolveGitHubRepoFromDirectory } from './repo/index.js';
import { resolveRepoNetwork } from './repo/fork-detection.js';
import { sameRepositoryName } from './mappers.js';

const deps = {
  documentDataUrl, changeRequestNetworkTarget, markGitHubAuthAccountInvalid, getOctokitForAccountId, getOctokitForHost,
  resolveGitHubRepoFromDirectory, resolveRepoNetwork, sameRepositoryName, assert,
  hash: /^[0-9a-f]{40}$/, diff: /^(?:diff --git |\s*$)/, typeOf: (value: unknown) => typeof value,
};
type API = typeof import('../../../contracts/lib/github/change-request-patch.js');
const reader = binding<(wire: typeof deps) => API>('github.patchReaders')(deps);
export const { readGitHubChangeRequestPatch, readGitHubChangeRequestFile } = reader;
