import { z } from 'zod';
import { binding } from '../../native.js';
import { createMessageId } from '../dispatch-results/message.js';
import { getTrustRefusal } from '../small-model/client.js';
import { sendSyntheticWithConflictRecovery } from '../opencode/synthetic-conflict.js';
import { reviewContext } from './review.js';
import type * as API from '../../../contracts/lib/session-lead/strategy.js';
const recommendations = z.array(z.json());
const api = {
  createMessageId, getTrustRefusal, sendSyntheticWithConflictRecovery, reviewContext,
  noResponse: (cause: unknown) => cause instanceof Error && cause.name === 'ReviewNoResponse',
  previous: z.object({ recommendations }),
  pending: z.object({ reviewId: z.string(), recommendations, messageId: z.string().optional() }),
  elapsed: z.number(), stored: z.object({
    enabled: z.number(), elapsed: z.number(), reviewed: z.number(), lastReview: z.number().nullable(),
    error: z.enum(['unavailable', 'failed', 'trust']).nullable(), advice: z.string().nullable(),
    reason: z.enum(['brief', 'delivery', 'no-response']).nullable(), pending: z.string().nullable(),
  }),
};
type Create = typeof API.createStrategy;
const create = binding<(options: Parameters<Create>[0], deps: typeof api) => ReturnType<Create>>('lead.strategy');
export const createStrategy: Create = options => create(options, api);
