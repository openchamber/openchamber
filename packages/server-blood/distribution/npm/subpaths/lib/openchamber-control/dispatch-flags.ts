import { binding } from '../../native.js';
import { OpenChamberControlError } from './error.js';
import type { ControlInput } from './contracts.js';

const check = binding<(action: string, input: ControlInput, error: typeof OpenChamberControlError) => boolean>('core.dispatchFlags');
export const checkDispatchFlags = (action: string, input: ControlInput) => check(action, input, OpenChamberControlError);
