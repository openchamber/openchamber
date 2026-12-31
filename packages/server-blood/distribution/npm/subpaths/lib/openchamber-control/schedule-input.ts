import { binding } from '../../native.js';
import { OpenChamberControlError } from './error.js';
import type * as API from '../../../contracts/lib/openchamber-control/schedule-input.js';
export type * from '../../../contracts/lib/openchamber-control/schedule-input.js';

export const scheduleProject = binding<typeof API.scheduleProject>('control.scheduleProject');
const task = binding<(error: typeof OpenChamberControlError, input: Parameters<typeof API.buildScheduledTask>[0],
  existing?: API.ControlTask) => API.ControlTask>('control.task');
export const buildScheduledTask: typeof API.buildScheduledTask = input => task(OpenChamberControlError, input);
export const patchScheduledTask: typeof API.patchScheduledTask = (existing, input) => task(OpenChamberControlError, input, existing);
