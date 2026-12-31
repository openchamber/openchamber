import { binding } from '../../native.js';
type Contract = typeof import('../../../contracts/lib/github/people.js');

export const readAssignablePeople = binding<Contract['readAssignablePeople']>('github.readAssignablePeople');
