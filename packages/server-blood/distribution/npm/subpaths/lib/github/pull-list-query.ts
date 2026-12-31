import { binding } from '../../native.js';
import { buildReferenceSearchQuery } from './reference-search.js';
import { searchTextNamesState } from './search-qualifiers.js';

export const PULL_SEARCH_RESULT_LIMIT = 1000;
type Query = typeof import('../../../contracts/lib/github/pull-list-query.js').pullListSearchQuery;
const deps = { buildReferenceSearchQuery, searchTextNamesState };
export const pullListSearchQuery = binding<(wire: typeof deps, ...args: Parameters<Query>) => string>('github.pullList').bind(null, deps);
