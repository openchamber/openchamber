import { deleteChatDirectory } from "@/lib/chatDirectories";
import type { ChatDraftIdentity } from "@/lib/chatDraftPersistence";
import { isOpencodeNotFound, opencodeClient } from "@/lib/opencode/client";
import { recoverUnconfirmedSends, trackUnconfirmedSend, type UnconfirmedSendServer } from "@/lib/unconfirmedSends";
import { useGlobalSessionsStore } from "@/stores/useGlobalSessionsStore";
import { useSessionDraftsStore } from "@/stores/useSessionDraftsStore";
import { isChatDirectoryStillReferenced, waitForConnectionOrThrow } from "@/sync/session-actions";

import { captureRuntimeInstance, isTransientRuntimeKey } from "../../state/runtime-switch";
import { settleStorageWrites } from "../../state/storage";
import type { ComposerMessage } from "../../ui/composer/Composer";

export type TrackedSend = ReturnType<typeof trackSendOf>;

export function trackSend(identity: ChatDraftIdentity | null, message: ComposerMessage): TrackedSend | null {
  return identity && message.text ? trackSendOf(identity, message) : null;
}

function trackSendOf(identity: ChatDraftIdentity, message: ComposerMessage) {
  const { progress, settle } = trackUnconfirmedSend({
    identity,
    text: message.text,
    confirmedMentions: message.confirmedMentions ?? [],
    attachmentNames: message.attachments.map((attachment) => attachment.filename),
  });
  return {
    settle,
    progress: {
      ...progress,
      requestLeaving: async () => {
        progress.requestLeaving();
        await settleStorageWrites();
      },
    },
  };
}

const absentOnNotFound = async <T>(read: Promise<T>, absent: T): Promise<T> => {
  try {
    return await read;
  } catch (error) {
    if (isOpencodeNotFound(error)) return absent;
    throw error;
  }
};

const serverOfThisRuntime = (): UnconfirmedSendServer => ({
  isCurrent: captureRuntimeInstance(),
  ready: waitForConnectionOrThrow,
  sessionDirectory: (sessionId) => absentOnNotFound(
    opencodeClient.getSessionUnscoped(sessionId).then((session) => session.directory ?? null),
    null,
  ),
  hasMessage: (sessionId, messageId, directory) => absentOnNotFound(
    opencodeClient.getSessionMessage(sessionId, messageId, directory).then(() => true),
    false,
  ),
  hasSessionsIn: async (directory) => {
    const sessions = useGlobalSessionsStore.getState();
    if (!sessions.hasLoaded) await sessions.loadSessions();
    if (!useGlobalSessionsStore.getState().hasLoaded) throw new Error("The session list did not load");
    return isChatDirectoryStillReferenced(directory, new Set());
  },
  deleteChatDirectory,
});

export function recoverInterruptedSends(runtimeKey: string, composer: {
  shown: () => ChatDraftIdentity | null;
  restore: (target: ChatDraftIdentity, text: string, confirmedMentions: Set<string>) => void;
}): void {
  if (isTransientRuntimeKey(runtimeKey)) return;
  void recoverUnconfirmedSends(runtimeKey, {
    ...composer,
    discardDraft: (workDraftId) => void useSessionDraftsStore.getState().discard(workDraftId).catch(() => undefined),
  }, serverOfThisRuntime()).catch((error: Error) => console.warn("[composer] interrupted sends were not recovered", error));
}
