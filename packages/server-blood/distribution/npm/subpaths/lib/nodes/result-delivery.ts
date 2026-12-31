import { buildDispatchResultMessage, dispatchResultBody } from '../dispatch-results/message.js';
import { formatSyntheticConflictWarning, sendSyntheticWithConflictRecovery } from '../opencode/synthetic-conflict.js';
import { hasProperties } from '../shared/guards.js';
import type * as API from '../../../contracts/lib/nodes/result-delivery.js';
export type { WorkflowAgentResults } from '../../../contracts/lib/nodes/result-delivery.js';

export const createResultDelivery: typeof API.createResultDelivery = ({
  delegations, watchReports, workflowAgents, onSessionReport, isSessionArchived, buildOpenCodeUrl,
  getOpenCodeAuthHeaders, logger = console, fetchImpl = fetch,
}) => async (entry, node) => {
  const { recipient, sessionId, metadata, wake } = entry;
  if (recipient.kind === 'workflow-agent') return workflowAgents?.()?.(entry, node) ?? 'skipped';
  const parent = recipient.sessionId;
  const link = delegations.find(node.id, sessionId) ?? delegations.findClosed(node.id, sessionId);
  if (link?.parentSessionId !== parent) return 'skipped';
  const message = buildDispatchResultMessage({
    sessionId, title: metadata.title ?? '', body: dispatchResultBody(entry.text), status: metadata.status,
    outcome: { state: metadata.state, text: '', errorMessage: '' },
    origin: { kind: 'node', id: node.id, name: node.name },
    chosenByAuto: metadata.chosenByAuto, wakesLead: metadata.wakesLead, cause: metadata.cause,
  });
  Object.assign(message.metadata, {
    ...(metadata.assignment && { assignment: metadata.assignment }),
    ...(metadata.lastReply !== undefined && { lastReply: metadata.lastReply }),
    ...(metadata.wait && { wait: metadata.wait }),
    ...(metadata.leftover && { leftover: true }),
    ...(metadata.oneShot && { oneShot: true }),
  });
  const deferred = await watchReports?.accept(parent, entry.id, message, wake);
  onSessionReport?.(parent);
  if (deferred) return 'delivered';
  delete message.metadata.leftover;
  delete message.metadata.oneShot;
  const archived = await Promise.resolve(isSessionArchived(parent)).catch(() => false);
  const route = `/api/session/${encodeURIComponent(parent)}/synthetic`;
  try {
    await sendSyntheticWithConflictRecovery(entry.id, {
      onConflict: event => logger.warn?.(formatSyntheticConflictWarning('nodes', { sessionID: parent, entityId: sessionId }, event)),
      async send(id) {
        const response = await fetchImpl(String(buildOpenCodeUrl(route, '')), {
          method: 'POST', signal: AbortSignal.timeout(15000),
          headers: { Accept: 'application/json', 'Content-Type': 'application/json', ...getOpenCodeAuthHeaders() },
          body: JSON.stringify({ id, ...message, delivery: 'steer', resume: wake && archived !== true }),
        });
        await response.body?.cancel().catch(() => undefined);
        const { status } = response;
        if (!response.ok) throw Object.assign(new Error(`OpenCode took the result of ${sessionId} with ${status}`), { status });
      },
    });
  } catch (error) {
    if (!hasProperties(error) || error.status !== 404) throw error;
    logger.log?.(`[nodes] dropped the result of ${sessionId} from ${node.name}: session ${parent} no longer exists`);
    return 'parent-gone';
  }
  logger.log?.(`[nodes] delivered the ${metadata.state} result of ${sessionId} from ${node.name} to ${parent}`);
  return 'delivered';
};
