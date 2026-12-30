import { buildDispatchResultMessage, dispatchResultBody } from '../dispatch-results/message.js';
import { formatSyntheticConflictWarning, sendSyntheticWithConflictRecovery } from '../opencode/synthetic-conflict.js';
import type { OutboxEntry } from '../node-self/outbox.js';
import type { Delegations } from './delegations.js';
import type { Delivery } from './outbox-reader.js';
import type { NodeRecord } from './registry.js';
import type { WatchReports } from '../watch/contracts.js';

const DELIVERY_TIMEOUT_MS = 15_000;

export type WorkflowAgentResults = (entry: OutboxEntry, node: NodeRecord) => Promise<Delivery>;

const hasStatusNumber = (value: unknown): value is { status: number } =>
  value !== null && typeof value === 'object' && 'status' in value && typeof value.status === 'number';

export function createResultDelivery({ delegations, buildOpenCodeUrl, getOpenCodeAuthHeaders, isSessionArchived, watchReports, onSessionReport = () => undefined, workflowAgents = () => null, fetchImpl = fetch, logger = console }: {
  delegations: Pick<Delegations, 'find' | 'findClosed'>;
  watchReports?: WatchReports | undefined;
  onSessionReport?: ((parentSessionId: string) => void) | undefined;
  buildOpenCodeUrl: (route: string, query: string) => string | URL;
  getOpenCodeAuthHeaders: () => Record<string, string>;
  isSessionArchived: (sessionId: string) => boolean | Promise<boolean>;
  workflowAgents?: () => WorkflowAgentResults | null;
  fetchImpl?: typeof fetch;
  logger?: { log?: (message: string) => void; warn?: (message: string) => void };
}) {
  return async (entry: OutboxEntry, node: NodeRecord): Promise<Delivery> => {
    const { recipient } = entry;
    if (recipient.kind === 'workflow-agent') return workflowAgents()?.(entry, node) ?? 'skipped';
    const record = delegations.find(node.id, entry.sessionId) ?? delegations.findClosed(node.id, entry.sessionId);
    if (record?.parentSessionId !== recipient.sessionId) return 'skipped';
    const parentId = record.parentSessionId;
    const message = buildDispatchResultMessage({
      sessionId: entry.sessionId,
      title: entry.metadata.title ?? '',
      outcome: { state: entry.metadata.state, text: '', errorMessage: '' },
      body: dispatchResultBody(entry.text),
      status: entry.metadata.status,
      origin: { kind: 'node', id: node.id, name: node.name },
      chosenByAuto: entry.metadata.chosenByAuto,
      wakesLead: entry.metadata.wakesLead,
      cause: entry.metadata.cause,
    });
    if (entry.metadata.assignment) message.metadata.assignment = entry.metadata.assignment;
    if (entry.metadata.lastReply !== undefined) message.metadata.lastReply = entry.metadata.lastReply;
    if (entry.metadata.wait) message.metadata.wait = entry.metadata.wait;
    if (entry.metadata.leftover) message.metadata.leftover = true;
    if (entry.metadata.oneShot) message.metadata.oneShot = true;
    const deferred = await watchReports?.accept(parentId, entry.id, message, entry.wake);
    onSessionReport(parentId);
    if (deferred) return 'delivered';
    delete message.metadata.leftover;
    delete message.metadata.oneShot;
    const archived = await Promise.resolve(isSessionArchived(parentId)).catch(() => false);
    const resume = entry.wake && archived !== true;
    try {
      await sendSyntheticWithConflictRecovery(entry.id, {
        send: async (id) => {
          const response = await fetchImpl(String(buildOpenCodeUrl(`/api/session/${encodeURIComponent(parentId)}/synthetic`, '')), {
            method: 'POST',
            headers: { Accept: 'application/json', 'Content-Type': 'application/json', ...getOpenCodeAuthHeaders() },
            body: JSON.stringify({ id, ...message, delivery: 'steer', resume }),
            signal: AbortSignal.timeout(DELIVERY_TIMEOUT_MS),
          });
          await response.body?.cancel().catch(() => undefined);
          if (!response.ok) throw Object.assign(new Error(`OpenCode took the result of ${entry.sessionId} with ${response.status}`), { status: response.status });
        },
        onConflict: (event) => logger.warn?.(formatSyntheticConflictWarning('nodes', { sessionID: parentId, entityId: entry.sessionId }, event)),
      });
    } catch (error) {
      if (hasStatusNumber(error) && error.status === 404) {
        logger.log?.(`[nodes] dropped the result of ${entry.sessionId} from ${node.name}: session ${parentId} no longer exists`);
        return 'parent-gone';
      }
      throw error;
    }
    logger.log?.(`[nodes] delivered the ${entry.metadata.state} result of ${entry.sessionId} from ${node.name} to ${parentId}`);
    return 'delivered';
  };
}
