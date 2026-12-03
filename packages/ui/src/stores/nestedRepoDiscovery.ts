import type { GitDirectoriesCompleteness, GitDirectoriesListing } from '@/lib/gitDirectories';

export type NestedRepoDiscovery = string[] | null | 'unsupported';

export type NestedRepoDiscoveryEntry = GitDirectoriesListing | null | 'unsupported';

type NestedRepoDiscoveryState = { nestedReposByRoot: Map<string, NestedRepoDiscoveryEntry> };

export const selectNestedRepos = (state: NestedRepoDiscoveryState, root: string): NestedRepoDiscovery | undefined => {
  const entry = state.nestedReposByRoot.get(root);
  return entry && entry !== 'unsupported' ? entry.repositories : entry;
};

export const selectNestedReposCompleteness = (state: NestedRepoDiscoveryState, root: string): GitDirectoriesCompleteness | null => {
  const entry = state.nestedReposByRoot.get(root);
  return entry && entry !== 'unsupported' ? entry.completeness : null;
};
