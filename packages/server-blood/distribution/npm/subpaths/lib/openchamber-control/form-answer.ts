import { binding } from '../../native.js';
import type { completeFormAnswer as Complete } from '../../../contracts/lib/openchamber-control/form-answer.js';
export type { FormValues } from '../../../contracts/lib/openchamber-control/form-answer.js';

export const completeFormAnswer = binding<typeof Complete>('core.formAnswer');
