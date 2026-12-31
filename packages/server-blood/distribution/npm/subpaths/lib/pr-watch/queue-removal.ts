import { z } from 'zod';
import { binding } from '../../native.js';
import type * as API from '../../../contracts/lib/pr-watch/queue-removal.js';

const cursor = z.object({ id: z.string().min(1), createdAt: z.iso.datetime({ offset: true }) });
export const latestQueueRemovalSchema: typeof API.latestQueueRemovalSchema = cursor.extend({
  reason: z.string().nullish().catch(() => undefined),
}).nullish().catch(() => undefined);
export const queueRemovalStateSchema: typeof API.queueRemovalStateSchema = z.object({
  cursor: cursor.nullish(), since: z.number().finite().nonnegative().optional(),
}).optional().catch(() => undefined);
export const armQueueRemoval: typeof API.armQueueRemoval = binding<typeof API.armQueueRemoval>('pr.arm');
export const observeQueueRemoval: typeof API.observeQueueRemoval = binding<typeof API.observeQueueRemoval>('pr.observe');
export const cleanQueueRemovalReason: typeof API.cleanQueueRemovalReason = binding<typeof API.cleanQueueRemovalReason>('pr.clean');
