import { binding } from '../../native.js';
import type * as API from '../../../contracts/lib/message-queue/send-config.js';
export type { QueueSendConfig } from '../../../contracts/lib/message-queue/send-config.js';

export const parseSendConfig = binding<typeof API.parseSendConfig>('mqSchedule.config');
export const switchesQueuedModel = binding<typeof API.switchesQueuedModel>('mqSchedule.switches');
