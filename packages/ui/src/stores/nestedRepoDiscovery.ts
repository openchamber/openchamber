import type { GitDirectoriesCompleteness, GitDirectoriesEntry, GitDirectoriesListing } from '@/lib/gitDirectories';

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

export const selectNestedRepoEntries = (state: NestedRepoDiscoveryState, root: string): ReadonlyMap<string, GitDirectoriesEntry> | undefined => {
  const entry = state.nestedReposByRoot.get(root);
  return entry && entry !== 'unsupported' ? entry.entries : undefined;
};

type NestedRepoSelectionState = NestedRepoDiscoveryState & {
  directories: ReadonlyMap<string, { isGitRepo: boolean | null; repoUnreadable: string | null }>;
  nestedRepoSelection: ReadonlyMap<string, string>;
  staleClearedSelections: ReadonlyMap<string, ReadonlySet<string>>;
};

export const selectAutoNestedRepoExclusions = (state: NestedRepoSelectionState, root: string) => {
  if (state.nestedRepoSelection.has(root) || state.directories.get(root)?.isGitRepo !== false) return null;
  const repositories = selectNestedRepos(state, root);
  if (!Array.isArray(repositories)) return null;
  const excluded = new Set(state.staleClearedSelections.get(root));
  for (const repository of repositories) {
    const entry = state.directories.get(repository);
    if (entry?.isGitRepo === false || entry?.repoUnreadable != null) excluded.add(repository);
  }
  return excluded.size ? excluded : null;
};
