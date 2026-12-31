import { binding } from '../../native.js';
import { parseReferenceLink } from './reference-links.js';
import { searchGitHubReferences } from './reference-search.js';

const deps = { parseReferenceLink, searchGitHubReferences };
type Search = typeof import('../../../contracts/lib/github/linked-reference.js').searchLinkedReference;
export const searchLinkedReference = binding<(wire: typeof deps, ...args: Parameters<Search>) => ReturnType<Search>>('github.linked').bind(null, deps);
