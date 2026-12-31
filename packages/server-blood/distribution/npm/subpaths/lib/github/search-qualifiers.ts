import { binding } from '../../native.js';
type Contract = typeof import('../../../contracts/lib/github/search-qualifiers.js');

export const searchTextNamesState = binding<Contract['searchTextNamesState']>('github.searchTextNamesState');

export const USER_PEOPLE_QUALIFIERS = /(?:^|\s)(?:assignee|author|mentions|review-requested|reviewed-by):\S+/i;
