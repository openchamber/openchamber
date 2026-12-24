import { clearLastActiveSession } from "@/sync/last-session-cache";
import { useSessionUIStore, type NewSessionDraftState } from "@/sync/session-ui-store";

import { getRuntimeKey } from "../../state/runtime-switch";
import { keepDraftTarget } from "../draft/draft-target";
import { keepCaretIn } from "./first-sends";

export function reopenDraft(draft: NewSessionDraftState, sessionId: string, directory: string): void {
  const store = useSessionUIStore.getState();
  if (store.currentSessionId !== sessionId) return;
  const directoryOverride = draft.target === "chat" ? draft.directoryOverride : draft.directoryOverride ?? directory;
  keepCaretIn(draft.draftId);
  keepDraftTarget(draft.draftId);
  useSessionUIStore.setState({ newSessionDraft: { ...draft, directoryOverride, preparedChatDirectory: null, pendingWorktreeRequestId: null } });
  void store.setCurrentSession(null, directoryOverride);
  clearLastActiveSession(getRuntimeKey());
}
