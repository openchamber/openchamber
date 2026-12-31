import { binding } from '../../../native.js';
type Contract = typeof import('../../../../contracts/lib/github/repo/requested-repository.js');

export const selectRequestedRepository = binding<Contract['selectRequestedRepository']>('github.selectRequestedRepository');
