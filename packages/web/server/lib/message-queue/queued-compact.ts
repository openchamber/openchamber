import { z } from 'zod';
import { createMessageId } from '../dispatch-results/runtime.js';
import type { JsonValue } from '../shared/json-values.js';
import type { QueueSendConfig } from './send-config.js';
import { failureMessage } from './send-failures.js';

export interface QueuedCompactFields {
  action?: 'compact';
  actionSelection?: 'captured';
}

export interface QueuedCompactState extends QueuedCompactFields {
  actionId?: string;
}

type QueuedCompactItem = QueuedCompactState & { sendConfig: QueueSendConfig };
type OpenCodePostBody =
  | { model: { providerID: string; id: string; variant?: string } }
  | { id: string; delivery: 'queue' };
type OpenCodeRequest = (path: string, body?: OpenCodePostBody) => Promise<JsonValue | undefined>;

const admittedEntrySchema = z.object({ id: z.string(), type: z.string() });

export class UnconfirmedCompactError extends Error {}

export const parseQueuedCompact = (action: string, actionSelection: string, sendConfig: QueueSendConfig | null, hasMessagePayload: boolean): QueuedCompactFields => {
  if (action !== 'compact') return {};
  if (hasMessagePayload) throw new TypeError('compact action cannot carry message payload');
  if (actionSelection !== 'captured') return { action: 'compact' };
  if (!sendConfig) throw new TypeError('compact action captured selection is missing');
  return { action: 'compact', actionSelection: 'captured' };
};

export const publicQueuedCompactFields = ({ action, actionSelection }: QueuedCompactFields): QueuedCompactFields => ({
  ...(action && { action }),
  ...(actionSelection && { actionSelection }),
});

export const restoredQueuedCompactState = (actionId: string): Pick<QueuedCompactState, 'actionId'> => (
  /^msg_[A-Za-z0-9]{8,64}$/.test(actionId) ? { actionId } : {}
);

export const isAdmitted = async (sessionPath: string, type: 'compaction' | 'user', id: string, request: OpenCodeRequest): Promise<boolean> => {
  const matches = (entry: z.infer<typeof admittedEntrySchema>) => entry.type === type && entry.id === id;
  const inbox = z.array(admittedEntrySchema).parse(await request(`${sessionPath}/inbox`));
  if (inbox.some(matches)) return true;
  try {
    return matches(admittedEntrySchema.parse(await request(`${sessionPath}/message/${id}`)));
  } catch (error) {
    if (error instanceof Error && 'status' in error && error.status === 404) return false;
    throw error;
  }
};

export async function dispatchQueuedCompact(options: {
  item: QueuedCompactItem;
  sessionId: string;
  now: () => number;
  persist: () => Promise<void>;
  request: OpenCodeRequest;
}): Promise<{ admittedEarlier: boolean }> {
  const { item, sessionId, now, persist, request } = options;
  const sessionPath = `/api/session/${encodeURIComponent(sessionId)}`;
  if (item.actionId) {
    const admitted = await isAdmitted(sessionPath, 'compaction', item.actionId, request).catch((error) => {
      throw new UnconfirmedCompactError(`Could not check an earlier compaction: ${failureMessage(error)}`);
    });
    if (admitted) return { admittedEarlier: true };
  } else {
    item.actionId = createMessageId(now());
    try {
      await persist();
    } catch (error) {
      delete item.actionId;
      throw error;
    }
  }
  const { providerID, modelID, variant } = item.sendConfig;
  if (item.actionSelection === 'captured') {
    if (!providerID || !modelID) throw new Error('Queued compaction lost its captured model selection');
    await request(`${sessionPath}/model`, { model: { providerID, id: modelID, ...(variant && { variant }) } });
  }
  await request(`${sessionPath}/compact`, { id: item.actionId, delivery: 'queue' });
  return { admittedEarlier: false };
}
