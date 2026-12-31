import type { TranslatedEvent } from './lib/event-stream/translate-v2.js';
import type { createMessageQueueRuntime } from './lib/message-queue/runtime.js';
import type { createNotificationTriggerRuntime } from './lib/notifications/runtime.js';
import type { MetadataDecider } from './lib/openchamber-sessions/session-metadata-store.js';
import { type SessionAssistOptions } from './lib/session-assist/runtime.js';
import type { createChatReplies } from './lib/session-lead/chat-replies.js';
interface SessionTurns extends Pick<SessionAssistOptions, 'buildOpenCodeUrl' | 'getOpenCodeAuthHeaders' | 'isSessionArchived' | 'lineage' | 'getTargets'> {
    isLead: NonNullable<SessionAssistOptions['isLead']>;
    evaluateTurn: NonNullable<SessionAssistOptions['evaluateTurn']>;
    updateSessionMetadataWith: (id: string, decide: MetadataDecider, options: {
        directory: string | undefined;
    }) => Promise<{
        changed: boolean;
    }>;
    broadcast: (event: {
        type: 'openchamber:session-assist';
        properties: {
            sessionID: string;
            directory: string | null;
            pending: boolean;
        };
    }) => void;
    notifications: Pick<ReturnType<typeof createNotificationTriggerRuntime>, 'rememberPublication' | 'recoveredPublication' | 'peekTurnReply' | 'maybeSendPushForTrigger'>;
    queue: () => Pick<ReturnType<typeof createMessageQueueRuntime>, 'load' | 'sessionSnapshot'>;
}
export declare function createSessionTurns({ isLead, evaluateTurn, updateSessionMetadataWith, broadcast, notifications, queue, ...options }: SessionTurns): {
    sessionAssistRuntime: {
        processPayload: (payload: import("./lib/session-assist/runtime.js").AssistEvent | null | undefined, directoryHint?: string, notificationReplyId?: string) => Promise<import("./lib/session-work/runtime.js").TurnNotificationVerdict | null> | undefined;
        onRevertCommitted: (sessionId: string, directory: string) => void;
        stop: () => void;
        hasLiveWork: () => boolean;
    };
    lead: {
        notifyReply: (sessionId: string, id: string, text: string) => void;
        recoveredReply: (owner: string, directory: string) => void;
        queuedMessages: (owner: string) => Promise<import("./lib/message-queue/runtime.js").PublicQueuedItem[]>;
    };
    begin: (translated: readonly TranslatedEvent[], directory: string, replies: Pick<ReturnType<typeof createChatReplies>, 'deferIdle'>) => {
        process(payload: TranslatedEvent): void;
        finish(): void;
    };
};
export {};
