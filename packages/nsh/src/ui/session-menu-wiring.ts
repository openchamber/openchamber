import { useMachineActionUnavailable } from "@/components/session/sidebar/works/useMachineActionUnavailable";
import { useGuestActions } from "@/hooks/useGuestSurfaces";
import { useHasPairedMachines, useMachines } from "@/hooks/useMachines";
import { guestSessionActions, type GuestActionEntry } from "@/lib/guests/actions";
import { guardGuestPageLeave } from "@/lib/guests/page-dirty";
import { runGuestSessionAction } from "@/lib/guests/session-action";
import { nodeIdOfLocation } from "@/lib/locations/location";
import { movedToOf } from "@/lib/locations/machine-work-api";
import { nodeProjectsOn, useNodesStore } from "@/lib/locations/nodes-store";
import type { Session } from "@/lib/opencode/model";
import { formatDirectoryName } from "@/lib/utils";
import { useIsGitRepo } from "@/stores/useGitStore";
import { useProjectsStore } from "@/stores/useProjectsStore";
import { useSessionTabsStore } from "@/stores/useSessionTabsStore";
import { useUIStore } from "@/stores/useUIStore";
import { useSessionTurnActivity } from "@/sync/global-session-status";
import { useSessionUIStore } from "@/sync/session-ui-store";
import { useSessionMessageRecordsForExport } from "@/sync/use-sync";
import type { WorktreeMetadata } from "@/types/worktree";

import { desktopBridge } from "../desktop";
import { translateUi } from "../lib/i18n/ui-translate";
import { memo, select, snapshot } from "../state/bind";
import { useHook } from "../state/hooks/use-hook";
import { toast } from "./toast";

const MINI_CHAT_COMMAND = "desktop_open_session_mini_chat_window";

export type SessionMenuTarget = {
  session: Session;
  directory: string | null;
  archived: boolean;
  projectId: string | null;
  currentWorktree: WorktreeMetadata | null;
};

export function useSessionGuestActions(target: { readonly session: Session; readonly directory: string | null; readonly projectPath: string | null }) {
  const isCurrent = select(useSessionUIStore, (state) => state.currentSessionId === target.session.id);
  const entries = useHook(() => useGuestActions([target.directory, target.projectPath]));
  const loadRecords = useHook(() => useSessionMessageRecordsForExport());
  return {
    entries: () => guestSessionActions(entries(), isCurrent()),
    run: (entry: GuestActionEntry) => {
      const { session, directory } = target;
      const load = loadRecords();
      void runGuestSessionAction({
        entry,
        t: translateUi,
        session: { id: session.id, title: session.title, directory },
        loadRecords: async () => (directory ? load({ directory, sessionID: session.id }).catch(() => null) : null),
        onLoadFailed: () => toast.error(translateUi("sessions.sidebar.session.export.failedLoadHistory")),
      });
    },
  };
}

export function useSessionMenuWiring(target: SessionMenuTarget) {
  const isStreaming = useHook(() => useSessionTurnActivity(target.session.id) !== null);
  const unavailable = useHook(() => useMachineActionUnavailable(target.directory));
  const hasMachines = useHook(() => useHasPairedMachines());
  const machines = useHook(() => useMachines());
  const directoryIsRepo = useHook(() => useIsGitRepo(target.directory || null));
  const nodes = select(useNodesStore, (state) => state.nodes);
  const project = select(useProjectsStore, (state) => state.projects.find((entry) => entry.id === target.projectId) ?? null);
  const guests = useSessionGuestActions({
    get session() { return target.session; },
    get directory() { return target.directory; },
    get projectPath() { return project()?.path ?? null; },
  });
  const tabsEnabled = select(useUIStore, (state) => state.sessionTabsEnabled);
  const hasKeptTab = select(useSessionTabsStore, (state) => state.tabIds.includes(target.session.id) && state.previewTabId !== target.session.id);

  const openInNewTab = () => {
    const { session, directory } = target;
    guardGuestPageLeave(() => {
      snapshot(useUIStore).closeMainSurfaces();
      snapshot(useSessionTabsStore).pinTab(session.id);
      const ui = snapshot(useSessionUIStore);
      if (ui.currentSessionId !== session.id) void ui.setCurrentSession(session.id, directory);
    });
  };

  const openMiniChat = () => {
    const { session, directory } = target;
    if (!directory) return;
    void desktopBridge()?.invoke(MINI_CHAT_COMMAND, { sessionId: session.id, directory })
      .catch((error: Error) => console.warn("[session-menu] failed to open mini chat window", error));
  };

  const machineDirectory = memo(() => {
    const { session, directory } = target;
    if (!hasMachines() || !directory || directoryIsRepo() === false || movedToOf(session.metadata, session.id) !== null) return null;
    return project()?.path ?? target.currentWorktree?.projectDirectory ?? directory;
  });

  return {
    isStreaming,
    unavailable,
    machines,
    holding: memo(() => {
      const directory = machineDirectory();
      return new Set(directory ? nodeProjectsOn(nodes(), directory).map(({ node }) => node.id) : []);
    }, (a, b) => a.size === b.size && [...a].every((id) => b.has(id))),
    machineMove: () => {
      const directory = machineDirectory();
      return directory ? {
        directory,
        source: nodeIdOfLocation(target.directory),
        projectLabel: project()?.label?.trim() || formatDirectoryName(directory, null) || directory,
      } : null;
    },
    guestActions: () => guests.entries().map((entry) => ({
      key: `${entry.nodeId ?? "local"}:${entry.guest.id}:${entry.action.id}`,
      label: entry.action.label,
      icon: entry.icon,
      iconSrc: entry.iconSrc,
      run: () => guests.run(entry),
    })),
    canOpenInNewTab: () => !target.archived && tabsEnabled() && !hasKeptTab(),
    openInNewTab,
    openMiniChat: desktopBridge()?.commands.has(MINI_CHAT_COMMAND) ? openMiniChat : undefined,
  };
}
