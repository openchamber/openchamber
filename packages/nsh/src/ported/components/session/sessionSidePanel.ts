import { getChatsRoot } from "@/lib/chatDirectories";
import { useContextWindowStore } from "@/lib/contextWindow/store";
import { resolveGlobalSessionDirectory, useGlobalSessionsStore } from "@/stores/useGlobalSessionsStore";
import { useDirectoryStore } from "@/stores/useDirectoryStore";
import { useUIStore } from "@/stores/useUIStore";
import { getAttachedSessionDirectory } from "@/sync/session-worktree-contract";
import { useSessionUIStore } from "@/sync/session-ui-store";
import { useSessionWorktreeStore } from "@/sync/session-worktree-store";

// packages/ui's components/session/sessionSidePanel and the
// resolveEffectiveDirectory it reads, from hooks/useEffectiveDirectory. That
// hook module also imports sync/sync-context, the per-event sync layer NSH runs
// in Rust (shared-modules.json "hot"). The current session's directory comes
// from the global session list, which NSH fills from the native lists, where
// packages/ui reads the live sync map.
const resolveEffectiveDirectory = (): string | undefined => {
  const followedDirectory = useContextWindowStore.getState().followedDirectory;
  if (followedDirectory) return followedDirectory;
  const sessionUI = useSessionUIStore.getState();
  const currentSessionId = sessionUI.currentSessionId;
  const directoryState = useDirectoryStore.getState();
  const newSessionDraft = sessionUI.newSessionDraft;

  if (currentSessionId) {
    const session = useGlobalSessionsStore.getState().entityById.get(currentSessionId);
    const currentSessionDirectory = session ? resolveGlobalSessionDirectory(session) ?? undefined : undefined;
    if (currentSessionDirectory) return currentSessionDirectory;
    const attachmentDirectory = getAttachedSessionDirectory(useSessionWorktreeStore.getState().getAttachment(currentSessionId));
    if (attachmentDirectory) return attachmentDirectory;
    const worktreePath = sessionUI.worktreeMetadata.get(currentSessionId)?.path;
    if (worktreePath) return worktreePath;
  }

  if (newSessionDraft?.open && (newSessionDraft.bootstrapPendingDirectory || newSessionDraft.directoryOverride)) {
    return (newSessionDraft.bootstrapPendingDirectory || newSessionDraft.directoryOverride) ?? undefined;
  }

  if (newSessionDraft?.open && newSessionDraft.target === "chat") {
    return newSessionDraft.preparedChatDirectory ?? getChatsRoot() ?? undefined;
  }

  const fallbackDirectory = currentSessionId
    ? sessionUI.currentSessionDirectory ?? directoryState.currentDirectory
    : directoryState.currentDirectory;
  return fallbackDirectory ?? undefined;
};

export const openSessionInSidePanel = (sessionId: string, sessionDirectory: string, title: string): void => {
  const panelDirectory = resolveEffectiveDirectory() ?? sessionDirectory;
  useUIStore.getState().openContextPanelTab(panelDirectory, {
    mode: "chat",
    dedupeKey: `session:${sessionId}`,
    label: title,
    sessionTitleFallback: title,
    targetDirectory: sessionDirectory,
  });
};
