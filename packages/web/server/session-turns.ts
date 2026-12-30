import type { TranslatedEvent } from './lib/event-stream/translate-v2.js';
import type { createMessageQueueRuntime } from './lib/message-queue/runtime.js';
import type { createNotificationTriggerRuntime } from './lib/notifications/runtime.js';
import type { MetadataDecider } from './lib/openchamber-sessions/session-metadata-store.js';
import { createSessionAssistRuntime, sessionAssistPatch, type SessionAssistOptions } from './lib/session-assist/runtime.js';
import type { createChatReplies } from './lib/session-lead/chat-replies.js';
import { isString } from './lib/shared/object-guards.js';

interface SessionTurns extends Pick<SessionAssistOptions, 'buildOpenCodeUrl' | 'getOpenCodeAuthHeaders' | 'isSessionArchived' | 'lineage' | 'getTargets'> {
  isLead: NonNullable<SessionAssistOptions['isLead']>;
  evaluateTurn: NonNullable<SessionAssistOptions['evaluateTurn']>;
  updateSessionMetadataWith: (id: string, decide: MetadataDecider, options: { directory: string | undefined }) => Promise<{ changed: boolean }>;
  broadcast: (event: { type: 'openchamber:session-assist'; properties: { sessionID: string; directory: string | null; pending: boolean } }) => void;
  notifications: Pick<ReturnType<typeof createNotificationTriggerRuntime>,
    'rememberPublication' | 'recoveredPublication' | 'peekTurnReply' | 'maybeSendPushForTrigger'>;
  queue: () => Pick<ReturnType<typeof createMessageQueueRuntime>, 'load' | 'sessionSnapshot'>;
}

export function createSessionTurns({
  isLead, evaluateTurn, updateSessionMetadataWith, broadcast, notifications, queue, ...options
}: SessionTurns) {
  const sessionAssistRuntime = createSessionAssistRuntime({
    ...options,
    getSmallModelService: async () => import('./lib/small-model/index.js'),
    persistSessionAssist: (sessionID, directory, assist, reason) =>
      updateSessionMetadataWith(sessionID, sessionAssistPatch(assist, reason), { directory }),
    isLead,
    evaluateTurn: async (input) => {
      if (input.assist.recap && await isLead(input.sessionId)) input.assist.recap = false;
      return evaluateTurn(input);
    },
    onPendingChange: ({ sessionId, directory, pending }) => broadcast({
      type: 'openchamber:session-assist',
      properties: { sessionID: sessionId, directory: directory || null, pending },
    }),
  });

  const lead = {
    notifyReply: notifications.rememberPublication,
    recoveredReply: (owner: string, directory: string) => {
      void notifications.recoveredPublication(owner, directory, sessionAssistRuntime.processPayload);
    },
    queuedMessages: async (owner: string) => {
      const messages = queue();
      await messages.load();
      return messages.sessionSnapshot(owner).items;
    },
  };

  const begin = (translated: readonly TranslatedEvent[], directory: string, replies: Pick<ReturnType<typeof createChatReplies>, 'deferIdle'>) => {
    const idle = translated.find(payload => payload.type === 'session.idle');
    const props = idle?.properties;
    const owner = isString(props?.sessionID) && !('aborted' in props && props.aborted === true) ? props.sessionID : undefined;
    const waitingForPublication = owner && replies.deferIdle(owner, () => {
      void notifications.recoveredPublication(owner, directory, sessionAssistRuntime.processPayload, idle);
    });
    const replyId = !waitingForPublication && owner ? notifications.peekTurnReply(owner) : undefined;
    let verdict: ReturnType<typeof sessionAssistRuntime.processPayload>;
    return {
      process(payload: TranslatedEvent) {
        if (waitingForPublication && payload.type === 'session.status') return;
        verdict = sessionAssistRuntime.processPayload(payload, directory || payload.properties?.directory || '', replyId) ?? verdict;
      },
      finish() {
        if (idle && !waitingForPublication) void notifications.maybeSendPushForTrigger(idle, { verdict });
      },
    };
  };

  return { sessionAssistRuntime, lead, begin };
}
