import { buildDispatchResultMessage, dispatchResultBody } from '../dispatch-results/message.js';
import type { OutboxEntry } from '../node-self/outbox.js';
import type { Delivery } from './outbox-reader.js';
import type { NodeRecord } from './registry.js';
import type { WatchReports } from '../watch/contracts.js';

const DELIVERY_TIMEOUT_MS = 15_000;

export type WorkflowAgentResults = (entry: OutboxEntry, node: NodeRecord) => Promise<Delivery>;

export function createResultDelivery({ buildOpenCodeUrl, getOpenCodeAuthHeaders, isSessionArchived, watchReports, onSessionReport = () => undefined, workflowAgents = () => null, fetchImpl = fetch, logger = console }: {
  watchReports?: WatchReports | undefined;
  onSessionReport?: ((parentSessionId: string) => void) | undefined;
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
    const message = buildDispatchResultMessage({
      sessionId: entry.metadata.sessionID,
      title: entry.metadata.title ?? '',
      outcome: { state: entry.metadata.state, text: '', errorMessage: '' },
      body: dispatchResultBody(entry.text),
      status: entry.metadata.status,
      origin: { kind: 'node', id: node.id, name: node.name },
      chosenByAuto: entry.metadata.chosenByAuto,
      wakesLead: entry.metadata.wakesLead,
    });
    if (entry.metadata.assignment) message.metadata.assignment = entry.metadata.assignment;
    if (entry.metadata.wait) message.metadata.wait = entry.metadata.wait;
    const deferred = await watchReports?.accept(parentId, entry.id, message, entry.wake);
    onSessionReport(parentId);
    if (deferred) return 'delivered';
    const archived = await Promise.resolve(isSessionArchived(parentId)).catch(() => false);
    const response = await fetchImpl(String(buildOpenCodeUrl(`/api/session/${encodeURIComponent(parentId)}/synthetic`, '')), {
      method: 'POST',
      headers: { Accept: 'application/json', 'Content-Type': 'application/json', ...getOpenCodeAuthHeaders() },
      body: JSON.stringify({ id: entry.id, ...message, delivery: 'steer', resume: entry.wake && archived !== true }),
      signal: AbortSignal.timeout(DELIVERY_TIMEOUT_MS),
    });
    await response.body?.cancel().catch(() => undefined);
    if (response.status === 404) {
      logger.log?.(`[nodes] dropped the result of ${entry.sessionId} from ${node.name}: session ${parentId} no longer exists`);
      return 'parent-gone';
    }
    if (!response.ok && response.status !== 409) throw new Error(`OpenCode took the result of ${entry.sessionId} with ${response.status}`);
    logger.log?.(`[nodes] delivered the ${entry.metadata.state} result of ${entry.sessionId} from ${node.name} to ${parentId}`);
    return 'delivered';
  };
}
