import { binding } from '../../native.js';
type Contract = typeof import('../../../contracts/lib/github/reference-links.js');

export const repoKey = binding<Contract['repoKey']>('github.repoKey');
export const parseReferenceLookup = binding<Contract['parseReferenceLookup']>('github.parseReferenceLookup');
export const parseReferenceLink = binding<Contract['parseReferenceLink']>('github.parseReferenceLink');
