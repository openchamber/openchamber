import { binding } from '../../native.js';
import type * as API from '../../../contracts/lib/extension-waits/wake-message.js';
export type { WaitSubject, WaitWake, WakingWait, WaitArgs } from '../../../contracts/lib/extension-waits/wake-message.js';

export const EXTENSION_WAIT_SOURCE = 'openchamber-wait';
export const subjectOf = binding<typeof API.subjectOf>('waits.subject');
export const buildWakeMessage = binding<typeof API.buildWakeMessage>('waits.message');
