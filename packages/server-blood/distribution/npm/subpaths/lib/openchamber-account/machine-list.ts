import { binding } from '../../native.js';
import type { toMachineList as Project } from '../../../contracts/lib/openchamber-account/machine-list.js';

export const toMachineList = binding<typeof Project>('core.machines');
