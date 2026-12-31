import { binding } from '../../native.js';
type Contract = typeof import('../../../contracts/lib/github/context-cache.js');

export const createContextCache = binding<Contract['createContextCache']>('github.createContextCache');
