import { z } from 'zod';
import type * as API from '../../../contracts/lib/message-queue/queued-compact.js';
import { binding } from '../../native.js';
import { createMessageId } from '../dispatch-results/runtime.js';
import { failureMessage } from './send-failures.js';
export type { QueuedCompactFields, QueuedCompactState } from '../../../contracts/lib/message-queue/queued-compact.js';

export class UnconfirmedCompactError extends Error {}
export const parseQueuedCompact = binding<typeof API.parseQueuedCompact>('mqSchedule.compact');
export const publicQueuedCompactFields = binding<typeof API.publicQueuedCompactFields>('mqSchedule.publicCompact');
export const restoredQueuedCompactState = binding<typeof API.restoredQueuedCompactState>('mqSchedule.restore');
const entry = z.object({ id: z.string(), type: z.string() });
const admitted = binding<(rows: z.output<typeof entry>[], id: string) => boolean>('mqSchedule.admitted');
type Options = Parameters<typeof API.dispatchQueuedCompact>[0];
const selection = binding<(item: Options['item']) => Parameters<Options['request']>[1] | null>('mqSchedule.compactModel');

async function lookup(request: Options['request'], path: string, id: string) {
  const rows = entry.array().parse(await request(`${path}/inbox`));
  if (admitted(rows, id)) return true;
  try {
    return admitted([entry.parse(await request(`${path}/message/${id}`))], id);
  } catch (error) {
    if (error instanceof Error && 'status' in error && error.status === 404) return false;
    throw error;
  }
}

export const dispatchQueuedCompact: typeof API.dispatchQueuedCompact = async ({ item, request, now, persist, sessionId }) => {
  const path = `/api/session/${encodeURIComponent(sessionId)}`;
  if (!item.actionId) {
    item.actionId = createMessageId(now());
    try { await persist(); } catch (error) { delete item.actionId; throw error; }
  } else {
    try {
      if (await lookup(request, path, item.actionId)) return { admittedEarlier: true };
    } catch (error) {
      throw new UnconfirmedCompactError(`Could not check an earlier compaction: ${failureMessage(error)}`);
    }
  }
  const body = selection(item);
  if (body) await request(`${path}/model`, body);
  await request(`${path}/compact`, { id: item.actionId, delivery: 'queue' });
  return { admittedEarlier: false };
};
