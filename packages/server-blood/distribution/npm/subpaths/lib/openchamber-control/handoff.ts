import { binding } from '../../native.js';
import { OpenChamberControlError } from './error.js';
import type * as API from '../../../contracts/lib/openchamber-control/handoff.js';

const prepare = binding<(error: typeof OpenChamberControlError, ...args: Parameters<typeof API.prepareHandoff>) =>
  ReturnType<typeof API.prepareHandoff>>('control.handoff');
export const prepareHandoff: typeof API.prepareHandoff = (action, input, lead) => prepare(OpenChamberControlError, action, input, lead);
