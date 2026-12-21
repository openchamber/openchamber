import type { ControlOptions } from '../openchamber-control/service.js';
import { asNonEmptyString } from '../shared/guards.js';
import type { AgentToolPayload } from './runtime.js';

export function callContext(action: string, payload: AgentToolPayload, sessionId: string | null, options: ControlOptions) {
  const result = { ...options };
  const callId = asNonEmptyString(payload.callID);
  const messageId = asNonEmptyString(payload.messageID);
  if (sessionId) result.contextSessionId = sessionId;
  if (callId) result.contextCallId = callId;
  if (action === 'lead.publish' && sessionId && messageId) result.contextMessageId = messageId;
  if (action === 'secret.run' && payload.tool === 'openchamber_secret') result.secretRunAuthorized = true;
  return result;
}
