import { binding } from '../../native.js';
type Contract = typeof import('../../../contracts/lib/github/mutation-errors.js');

export const failureFields = binding<Contract['failureFields']>('github.failureFields');
export const statusOf = binding<Contract['statusOf']>('github.statusOf');
export const mutationError = binding<Contract['mutationError']>('github.mutationError');
export const providerRejection = binding<Contract['providerRejection']>('github.providerRejection');
export const graphqlRejection = binding<Contract['graphqlRejection']>('github.graphqlRejection');
