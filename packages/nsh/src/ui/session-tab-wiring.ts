import { useMachineHubProject } from "@/components/layout/useMachineHubProject";
import { toggleSessionRead } from "@/components/session/sessionReadActions";
import { openSessionInSidePanel } from "@/components/session/sessionSidePanel";
import { isChatDirectoryForHome } from "@/lib/chatDirectories";
import { registerCloseTabTarget } from "@/lib/closeTabTarget";
import { nodeIdOfLocation } from "@/lib/locations/location";
import { useMultiRunMemberIds } from "@/lib/multirun/useMultiRuns";
import type { Session } from "@/lib/opencode/model";
import { PROJECT_ICON_MAP, resolveProjectColor } from "@/lib/projectGlyphs";
import { resolveProjectForSessionDirectory } from "@/lib/projectResolution";
import { sessionTabChatsScope, sessionTabScopeFor, sessionTabSeedFor } from "@/lib/sessionTabScope";
import { activateSessionTabByIndex, closeSessionTabAndActivateNeighbour } from "@/lib/sessionTabs";
import { formatShortcutOnPlatform, type ShortcutDisplayPlatform } from "@/lib/shortcuts/combo";
import { getEffectiveShortcutCombo } from "@/lib/shortcuts/effectiveCombo";
import { useSpaceProjectDirectory } from "@/lib/spaces/spaces-store";
import { useDirectoryStore } from "@/stores/useDirectoryStore";
import { resolveGlobalSessionDirectory } from "@/stores/useGlobalSessionsStore";
import { useProjectsStore } from "@/stores/useProjectsStore";
import { useSessionDraftsStore } from "@/stores/useSessionDraftsStore";
import { useUIStore } from "@/stores/useUIStore";
import { collectSessionAndAncestorIds, useSessionTurnActivity } from "@/sync/global-session-status";
import { useGlobalBlockingRequestsStore } from "@/sync/global-blocking-requests";
import { useSessionMarkedUnread, useSessionUnread } from "@/sync/session-unread";
import { useSessionUIStore } from "@/sync/session-ui-store";
import { useIsSessionAiRenamePending } from "@/sync/use-session-ai-rename";
import { platform, token } from "nsh";

import { translateUi } from "../lib/i18n/ui-translate";
import { memo, select, snapshot } from "../state/bind";
import { useHook } from "../state/hooks/use-hook";
import type { SessionProjectMark } from "./session-project-icon";

const SHORTCUT_PLATFORM: ShortcutDisplayPlatform = platform.os === "macos" ? "macos" : platform.os === "windows" ? "windows" : "other";
const NO_AREA = { current: null };
const BEHIND_OTHER_TABS = -1;

type BlockingState = ReturnType<typeof useGlobalBlockingRequestsStore.getState>;

function pendingRequestOf(state: BlockingState, id: string): "permission" | "form" | null {
  let result: "permission" | "form" | null = null;
  for (const [sessionId, pending] of state.bySession) {
    if (sessionId !== id && !collectSessionAndAncestorIds(sessionId).includes(id)) continue;
    if (pending.permissions.length > 0) return "permission";
    if (pending.forms.length > 0 || pending.pages.length > 0) result = "form";
  }
  return result;
}

export function useSessionTabWiring(session: () => Session) {
  const id = () => session().id;
  const directory = memo(() => resolveGlobalSessionDirectory(session()));
  const homeDirectory = select(useDirectoryStore, (state) => state.homeDirectory);
  const isChat = () => isChatDirectoryForHome(directory(), homeDirectory());
  const project = useHook(() => {
    const at = directory();
    const projects = useProjectsStore((state) => state.projects);
    const worktrees = useSessionUIStore((state) => state.availableWorktreesByProject);
    const space = useSpaceProjectDirectory(at);
    const machine = useMachineHubProject(at, session().projectID || null);
    return !at || isChat() ? null : resolveProjectForSessionDirectory(projects, worktrees, at, space ?? machine);
  });
  return {
    activity: useHook(() => useSessionTurnActivity(id())),
    pendingRequest: select(useGlobalBlockingRequestsStore, (state) => pendingRequestOf(state, id())),
    unread: useHook(() => useSessionUnread(id())),
    markedUnread: useHook(() => useSessionMarkedUnread(id())),
    aiRenaming: useHook(() => useIsSessionAiRenamePending(id(), directory())),
    project,
    projectMark: (): SessionProjectMark => {
      if (isChat()) return { kind: "chat" };
      const owner = project();
      if (!owner) return { kind: nodeIdOfLocation(directory()) ? "server" : "none" };
      const glyph = owner.icon ? PROJECT_ICON_MAP[owner.icon] : undefined;
      return {
        kind: "project",
        id: owner.id,
        glyph: glyph || "folder",
        color: resolveProjectColor(owner.color) ?? (glyph ? undefined : token("muted-foreground")),
      };
    },
  };
}

export function useSessionTabsWiring() {
  const currentSessionId = select(useSessionUIStore, (state) => state.currentSessionId);
  const overrides = select(useUIStore, (state) => state.shortcutOverrides);
  const drafts = select(useSessionDraftsStore, (state) => state.drafts);
  return {
    runMembers: useHook(() => useMultiRunMemberIds(currentSessionId())),
    draftText: (draftId: string) => drafts().find((draft) => draft.id === draftId)?.text ?? "",
    currentDirectory: () => snapshot(useDirectoryStore).currentDirectory,
    closeShortcut: () => formatShortcutOnPlatform(
      platform.os === "web" ? getEffectiveShortcutCombo("close_session_tab", overrides()) : "mod+w", "", SHORTCUT_PLATFORM,
    ) || undefined,
    newChatShortcut: () => formatShortcutOnPlatform(getEffectiveShortcutCombo("new_chat", overrides()), "", SHORTCUT_PLATFORM) || undefined,
  };
}

export const sessionTabScope = { chats: sessionTabChatsScope, forDirectory: sessionTabScopeFor, seed: sessionTabSeedFor };
export const closeSessionTab = closeSessionTabAndActivateNeighbour;
export const activateSessionTab = (index: number): void => { activateSessionTabByIndex(index); };
export const toggleTabRead = (sessionId: string, unread: boolean): void => toggleSessionRead(sessionId, unread, translateUi);
export const openTabInSidePanel = openSessionInSidePanel;
export const registerTabCloseTarget = (close: () => void): (() => void) => registerCloseTabTarget(close, NO_AREA, BEHIND_OTHER_TABS);
