import { z } from 'zod';
import { hasProperties } from '../shared/guards.js';
import { binding } from '../../native.js';
import type * as API from '../../../contracts/lib/message-queue/send-failures.js';

export const createSendFailures = binding<typeof API.createSendFailures>('mqSchedule.failures');
export const failureMessage: typeof API.failureMessage = z.unknown().transform(error => String(
  hasProperties(error) ? error.message ?? error : error,
)).parse;
