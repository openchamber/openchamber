import type { createSessionAssistRuntime } from '../session-assist/runtime.js';
import type { TurnNotificationVerdict } from '../session-work/runtime.js';
import { keepNewest } from './push-tags.js';
import type { NotificationTriggerEvent, TriggerInfo } from './runtime.js';
import { createTurnReplies } from './session-target.js';

const ASSISTANT_STEP_CACHE_LIMIT = 500;
type Send = (event: NotificationTriggerEvent, options: { verdict: Promise<TurnNotificationVerdict | null> | undefined }) => Promise<void>;

export function createAssistantReplies(send: Send) {
  const assistantStepMeta = new Map<string, { agent: string; modelID: string }>();
  const turnReplies = createTurnReplies(ASSISTANT_STEP_CACHE_LIMIT);
  const published = new Map<string, { id: string; text: string }>();

  const rememberAssistantStep = (info: TriggerInfo | undefined) => {
    if (!info || info.role !== 'assistant') return;
    const id = String(info.id ?? '');
    if (!id) return;
    turnReplies.remember(String(info.sessionID ?? ''), id);
    const agent = String(info.agent ?? info.mode ?? '');
    const modelID = String(info.modelID ?? '');
    if (!agent && !modelID) return;
    assistantStepMeta.delete(id);
    assistantStepMeta.set(id, { agent, modelID });
    keepNewest(assistantStepMeta, ASSISTANT_STEP_CACHE_LIMIT);
  };

  const withRememberedStep = (info: TriggerInfo | undefined) => {
    const remembered = info ? assistantStepMeta.get(String(info.id ?? '')) : undefined;
    if (!remembered || !info) return info;
    const merged = { ...info };
    if (!merged.agent && !merged.mode) {
      merged.agent = remembered.agent;
      merged.mode = remembered.agent;
    }
    if (!merged.modelID) merged.modelID = remembered.modelID;
    return merged;
  };

  const peek = (sessionId: string) => published.get(sessionId)?.id ?? turnReplies.peek(sessionId);

  const recoveredPublication = (
    sessionID: string,
    directory: string,
    assist: ReturnType<typeof createSessionAssistRuntime>['processPayload'],
    idle?: NotificationTriggerEvent,
  ) => {
    const id = peek(sessionID);
    if (!idle && !id) return;
    const verdict = assist({ type: 'session.status', properties: { sessionID, status: { type: 'idle' } } }, directory, id);
    return send(idle ?? { type: 'session.idle', properties: { sessionID, directory } }, { verdict });
  };

  return {
    rememberAssistantStep,
    withRememberedStep,
    peek,
    recoveredPublication,
    rememberPublication(sessionId: string, id: string, text: string) {
      published.set(sessionId, { id, text });
      keepNewest(published, ASSISTANT_STEP_CACHE_LIMIT);
    },
    forgetPublication(sessionId: string) {
      published.delete(sessionId);
    },
    take(sessionId: string) {
      const replyId = turnReplies.take(sessionId);
      const publication = published.get(sessionId);
      published.delete(sessionId);
      return { id: publication?.id ?? replyId, text: publication?.text };
    },
    forget(sessionId: string) {
      turnReplies.forget(sessionId);
      published.delete(sessionId);
    },
    forgetAll() {
      turnReplies.forgetAll();
      published.clear();
    },
  };
}
