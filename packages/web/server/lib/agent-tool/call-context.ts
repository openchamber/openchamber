import type { ControlOptions } from '../openchamber-control/service.js';
import { asNonEmptyString } from '../shared/guards.js';
import type { AgentToolInput } from './runtime.js';

export interface AgentToolPayload {
  poolFence?: unknown;
  input?: AgentToolInput | null;
  tool?: unknown;
  contextDirectory?: unknown;
  sessionID?: unknown;
  contextSessionId?: unknown;
  callID?: unknown;
  messageID?: unknown;
}

export function callContext(action: string, payload: AgentToolPayload, sessionId: string | null, options: ControlOptions) {
  const result = { ...options };
  const callId = asNonEmptyString(payload.callID);
  const messageId = asNonEmptyString(payload.messageID);
  if (sessionId) result.contextSessionId = sessionId;
  if (callId) result.contextCallId = callId;
  if ((action === 'lead.publish' || action === 'lead.digest' || (action === 'report.send' && payload.poolFence)) && sessionId && messageId) result.contextMessageId = messageId;
  if (action === 'secret.run' && payload.tool === 'openchamber_secret') result.secretRunAuthorized = true;
  return result;
}
