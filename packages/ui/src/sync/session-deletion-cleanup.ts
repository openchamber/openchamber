import { getRuntimeKey } from '@/lib/runtime-switch';
import { clearChatDraft, createChatDraftIdentity } from '@/lib/chatDraftPersistence';
import { createMessageQueueTarget, isServerOwnedMessageQueue, useMessageQueueStore } from '@/stores/messageQueueStore';
import { retireQueuedRows } from '@/stores/messageQueuePanels';
import { createInputHistoryIdentity, useInputHistoryStore } from '@/stores/useInputHistoryStore';
import { useSessionFoldersStore } from '@/stores/useSessionFoldersStore';
import { useInlineCommentDraftStore } from '@/stores/useInlineCommentDraftStore';
import { useSessionMultiSelectStore } from '@/stores/useSessionMultiSelectStore';
import { useSessionTabsStore } from '@/stores/useSessionTabsStore';
import { forgetCachedTranscript } from './transcript-cache';

export const cleanupPersistedSessionState = (identity: {
  runtimeKey: string;
  directory: string;
  sessionId: string;
}): void => {
  if (identity.runtimeKey !== getRuntimeKey() || !identity.directory || identity.directory === 'global' || !identity.sessionId) return;

  const queueTarget = createMessageQueueTarget(identity.sessionId, identity.directory, identity.runtimeKey);
  if (queueTarget) {
    if (isServerOwnedMessageQueue()) useMessageQueueStore.getState().forgetQueue(queueTarget);
    else {
      retireQueuedRows(useMessageQueueStore.getState().getQueueForTarget(queueTarget).map(({ id }) => id));
      useMessageQueueStore.getState().clearQueue(queueTarget);
    }
  }
  useSessionFoldersStore.getState().removeSessionEverywhere(identity.runtimeKey, identity.sessionId);
  useSessionMultiSelectStore.getState().removeMany([identity.sessionId]);
  useSessionTabsStore.getState().removeTabs([identity.sessionId], identity.runtimeKey);
  useInlineCommentDraftStore.getState().clearSessionDrafts(identity.runtimeKey, identity.directory, identity.sessionId);
  const inputHistoryIdentity = createInputHistoryIdentity(identity.runtimeKey, identity.directory, identity.sessionId);
  if (inputHistoryIdentity) useInputHistoryStore.getState().clearSession(inputHistoryIdentity);
  const chatDraftIdentity = createChatDraftIdentity(identity.runtimeKey, identity.directory, identity.sessionId);
  if (chatDraftIdentity) clearChatDraft(chatDraftIdentity, true);
  void forgetCachedTranscript(identity.runtimeKey, identity.sessionId);
};
