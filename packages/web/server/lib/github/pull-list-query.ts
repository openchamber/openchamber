import type { SearchInput } from './contracts.js';
import { buildReferenceSearchQuery } from './reference-search.js';
import { searchTextNamesState } from './search-qualifiers.js';

export const PULL_SEARCH_RESULT_LIMIT = 1000;

export const pullListSearchQuery = (input: Omit<SearchInput, 'octokit' | 'cursor' | 'kind'>): string => {
  const query = buildReferenceSearchQuery({ ...input, kind: 'pull' });
  return input.state === 'closed' && !searchTextNamesState(input.text) ? `${query} is:unmerged` : query;
};
