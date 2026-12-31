import type { SearchInput } from './contracts.js';
export declare const PULL_SEARCH_RESULT_LIMIT = 1000;
export declare const pullListSearchQuery: (input: Omit<SearchInput, 'octokit' | 'cursor' | 'kind'>) => string;
