import { isDeepStrictEqual } from 'node:util';
import { z } from 'zod';

import { buildDispatchResultMessage, dispatchResultBody } from '../dispatch-results/message.js';
import type { OutboxEntry } from '../node-self/outbox.js';
import type { Delivery } from './outbox-reader.js';
import type { NodeRecord } from './registry.js';

const DELIVERY_TIMEOUT_MS = 15_000;
const syntheticPayload = z.object({
  text: z.string(),
  description: z.string().optional(),
  metadata: z.unknown(),
});
const admittedMessage = z.object({
  data: z.object({
    id: z.string(),
    sessionID: z.string(),
    type: z.literal('synthetic'),
    payload: syntheticPayload,
  }),
});
const storedMessage = z.object({
  data: syntheticPayload.extend({ id: z.string(), type: z.literal('synthetic') }),
});
const storedOrigin = z.object({ origin: z.object({ id: z.string(), name: z.string() }) });

const resultMessageFrom = (entry: OutboxEntry, node: Pick<NodeRecord, 'id' | 'name'>) => buildDispatchResultMessage({
  sessionId: entry.metadata.sessionID,
  title: entry.metadata.title ?? '',
  outcome: { state: entry.metadata.state, text: '', errorMessage: '' },
  body: dispatchResultBody(entry.text),
  status: entry.metadata.status,
  origin: { kind: 'node', id: node.id, name: node.name },
});

export type WorkflowAgentResults = (entry: OutboxEntry, node: NodeRecord) => Promise<Delivery>;

export function createResultDelivery({ buildOpenCodeUrl, getOpenCodeAuthHeaders, isSessionArchived, workflowAgents = () => null, fetchImpl = fetch, logger = console }: {
  buildOpenCodeUrl: (route: string, query: string) => string | URL;
  getOpenCodeAuthHeaders: () => Record<string, string>;
  isSessionArchived: (sessionId: string) => boolean | Promise<boolean>;
  workflowAgents?: () => WorkflowAgentResults | null;
  fetchImpl?: typeof fetch;
  logger?: { log?: (message: string) => void };
}) {
  return async (entry: OutboxEntry, node: NodeRecord): Promise<Delivery> => {
    const { recipient } = entry;
    if (recipient.kind === 'workflow-agent') return workflowAgents()?.(entry, node) ?? 'skipped';
    const parentId = recipient.sessionId;
    const archived = await Promise.resolve(isSessionArchived(parentId)).catch(() => false);
    const message = resultMessageFrom(entry, node);
    const path = `/api/session/${encodeURIComponent(parentId)}`;
    const auth = getOpenCodeAuthHeaders();
    const signal = AbortSignal.timeout(DELIVERY_TIMEOUT_MS);
    const response = await fetchImpl(String(buildOpenCodeUrl(`${path}/synthetic`, '')), {
      method: 'POST',
      headers: { Accept: 'application/json', 'Content-Type': 'application/json', ...auth },
      body: JSON.stringify({ id: entry.id, ...message, delivery: 'steer', resume: entry.wake && archived !== true }),
      signal,
    });
    const matches = (stored: z.infer<typeof syntheticPayload>) => {
      const origin = storedOrigin.safeParse(stored.metadata).data?.origin;
      if (origin?.id !== node.id) return false;
      const expected = origin.name === node.name ? message : resultMessageFrom(entry, { id: node.id, name: origin.name });
      return stored.text === expected.text && stored.description === expected.description && isDeepStrictEqual(stored.metadata, expected.metadata);
    };
    const admitted = response.ok ? admittedMessage.safeParse(await response.json()) : null;
    if (!response.ok) await response.body?.cancel().catch(() => undefined);
    const verified = async () => {
      const lookup = await fetchImpl(String(buildOpenCodeUrl(`${path}/message/${encodeURIComponent(entry.id)}`, '')), { headers: { Accept: 'application/json', ...auth }, signal });
      if (!lookup.ok) {
        await lookup.body?.cancel().catch(() => undefined);
        return false;
      }
      const read = storedMessage.safeParse(await lookup.json());
      if (!read.success) return false;
      const data = read.data.data;
      return data.id === entry.id && matches(data);
    };
    const accepted = admitted?.success && admitted.data.data.id === entry.id && admitted.data.data.sessionID === parentId && matches(admitted.data.data.payload);
    if (accepted || (response.status === 409 && await verified())) {
      logger.log?.(`[nodes] delivered the ${entry.metadata.state} result of ${entry.sessionId} from ${node.name} to ${parentId}`);
      return 'delivered';
    }
    if (response.status === 404) {
      logger.log?.(`[nodes] dropped the result of ${entry.sessionId} from ${node.name}: session ${parentId} no longer exists`);
      return 'parent-gone';
    }
    if (response.ok) throw new Error(`OpenCode returned a different synthetic input for ${entry.sessionId}`);
    throw new Error(`OpenCode took the result of ${entry.sessionId} with ${response.status}`);
  };
}
