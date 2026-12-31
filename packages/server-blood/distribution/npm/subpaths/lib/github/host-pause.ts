import { binding } from '../../native.js';
type Contract = typeof import('../../../contracts/lib/github/host-pause.js');

export const createHostPause = binding<Contract['createHostPause']>('github.createHostPause');
