import { isOpencodeNotFound, normalizeOpencodeError, opencodeClient } from "@/lib/opencode/client";
import type { SteerWithdrawal } from "@/sync/pending-steer-actions";

export const opencodeInbox = {
  cancelInboxItem: async (sessionId: string, inboxId: string, directory: string): Promise<void> => {
    try {
      await opencodeClient.getScopedSdkClient(directory).session.inbox.cancel({ sessionID: sessionId, inboxID: inboxId });
    } catch (error) {
      throw normalizeOpencodeError("session.inbox.cancel", error);
    }
  },
  getSessionMessage: (sessionId: string, messageId: string, directory: string) => opencodeClient.getSessionMessage(sessionId, messageId, directory),
};

const CONFIRM_ATTEMPTS = 2;

export async function withdrawFromInbox(sessionId: string, messageId: string, directory: string): Promise<SteerWithdrawal> {
  try {
    await opencodeInbox.cancelInboxItem(sessionId, messageId, directory);
  } catch (error) {
    return { outcome: "failed", error };
  }
  let lastError: unknown;
  for (let attempt = 0; attempt < CONFIRM_ATTEMPTS; attempt += 1) {
    try {
      await opencodeInbox.getSessionMessage(sessionId, messageId, directory);
      return { outcome: "delivered" };
    } catch (error) {
      if (isOpencodeNotFound(error)) return { outcome: "withdrawn" };
      lastError = error;
    }
  }
  return { outcome: "unknown", error: lastError };
}
