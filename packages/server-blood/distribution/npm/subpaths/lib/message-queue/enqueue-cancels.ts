import { binding } from '../../native.js';
import type * as API from '../../../contracts/lib/message-queue/enqueue-cancels.js';

export const createEnqueueCancels = binding<typeof API.createEnqueueCancels>('mqSchedule.cancels');
export const isClientKey = binding<typeof API.isClientKey>('mqSchedule.validKey');
export const parseClientKey = binding<typeof API.parseClientKey>('mqSchedule.parseKey');
