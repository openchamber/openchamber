import { binding } from '../../native.js';
import type * as API from '../../../contracts/lib/openchamber-control/session-text-messages.js';
export type * from '../../../contracts/lib/openchamber-control/session-text-messages.js';

export const extractTextMessages = binding<typeof API.extractTextMessages>('control.texts');
