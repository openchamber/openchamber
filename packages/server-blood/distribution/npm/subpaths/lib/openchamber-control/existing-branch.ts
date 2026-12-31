import { binding } from '../../native.js';
import { OpenChamberControlError } from './error.js';

type Assert = typeof import('../../../contracts/lib/openchamber-control/existing-branch.js').assertSessionActionExistingBranch;
const check = binding<(action: string, input: Parameters<Assert>[1], error: typeof OpenChamberControlError) => void>('core.existingBranch');
export const assertSessionActionExistingBranch: Assert = (action, input) => check(action, input, OpenChamberControlError);
