import type { ProjectActionsRunner } from "@/components/layout/useProjectActionsRunner";
import { guardGuestPageLeave } from "@/lib/guests/page-dirty";
import { showOpenCodeStatus } from "@/lib/openCodeStatus";
import {
  addProject,
  copyCurrentSessionId,
  openArchive,
  openMultiRun,
  openNewWorktreeDialog,
  openNotes,
  openOverview,
  openTodos,
  pinCurrentSession,
  reloadUi,
  restartOpenCode,
  showContextUsage,
  toggleReasoningTraces,
  toggleSessionGoal,
} from "@/lib/paletteCommands";
import { resolveProjectActionIconName } from "@/lib/projectActions";
import { shortcutRegistry } from "@/lib/shortcuts/registry";
import type { ShortcutActionId } from "@/lib/shortcuts/schema";
import { machineProjectInView } from "@/lib/worktrees/machineProjectInView";
import { useDirectoryStore } from "@/stores/useDirectoryStore";
import { useUIStore } from "@/stores/useUIStore";
import { openOrToggleLeadDraft } from "@/sync/session-lead";
import { useSessionUIStore } from "@/sync/session-ui-store";

import { toggleMemoryDebug } from "../memory-debug/toggle";
import { t } from "../../lib/i18n";
import { translateUi } from "../../lib/i18n/ui-translate";
import { snapshot } from "../../state/bind";
import type { PaletteEntry } from "../../ui/command-palette/command-palette";
import type { IconName } from "../../ui/icon";
import { icons } from "../../ui/icons";
import { copySessionLink } from "../../ui/session-menu-actions";
import { createDraftQuickWorktree } from "../draft/quick-worktree";
import type { PaletteCommand } from "./palette";

const isIconName = (name: string): name is IconName => name in icons;

type Invoke = () => void;

const command = (id: string, title: string, icon: PaletteEntry["icon"], shortcutId: ShortcutActionId | undefined, action: Invoke): PaletteCommand => (
  { id, title, icon, shortcutId, onSelect: () => { action(); } }
);
const secondary = (...entry: Parameters<typeof command>): PaletteCommand => ({ ...command(...entry), secondary: true });

export type PaletteCommandSources = {
  isMobile: boolean;
  overviewAvailable: boolean;
  directory: string | null;
  projectActions: ProjectActionsRunner | null;
};

const inOpenSidebar = (action: "collapse_sessions_all" | "expand_sessions_all") => () => {
  snapshot(useUIStore).setSidebarOpen(true);
  queueMicrotask(() => { shortcutRegistry.invoke(action); });
};

const copyLinkOfCurrentSession = () => {
  const sessionId = snapshot(useSessionUIStore).currentSessionId;
  if (sessionId) void copySessionLink(sessionId);
};

function projectActionCommands(runner: ProjectActionsRunner | null): PaletteCommand[] {
  if (!runner?.available) return [];
  return [
    secondary("open-project-actions", t("commandPalette.item.openProjectActions"), "play", "open_project_actions", () => snapshot(useUIStore).setProjectActionsDialogOpen(true)),
    ...runner.actions.flatMap((action): PaletteCommand[] => {
      const run = runner.runOf(action);
      if (run?.status === "stopping") return [];
      const icon = resolveProjectActionIconName(action);
      return [secondary(
        `project-action:${action.id}`,
        t(run ? "commandPalette.item.stopProjectAction" : "commandPalette.item.runProjectAction", { name: action.name }),
        run ? "stop" : isIconName(icon) ? icon : "play",
        undefined,
        () => {
          if (run) {
            runner.stop(action);
            return;
          }
          runner.select(action);
          runner.run(action);
        },
      )];
    }),
  ];
}

export function paletteCommands({ isMobile, overviewAvailable, directory, projectActions }: PaletteCommandSources): PaletteCommand[] {
  const ui = () => snapshot(useUIStore);
  return [
    command("new-session", t("commandPalette.item.newSession"), "add", "new_chat", () => {
      guardGuestPageLeave(() => {
        ui().setSessionSwitcherOpen(false);
        snapshot(useSessionUIStore).openNewSessionDraft();
      });
    }),
    command("new-worktree", t("commandPalette.item.quickWorktree"), "flashlight", "new_chat_worktree", () => createDraftQuickWorktree(machineProjectInView())),
    command("new-worktree-dialog", t("commandPalette.item.newWorktreeDialog"), "worktree", "open_new_worktree_dialog", openNewWorktreeDialog),
    command("new-lead", t("commandPalette.item.newLead"), "lead", "new_lead", () => openOrToggleLeadDraft()),
    secondary("toggle-session-goal", t("settings.openchamber.keyboardShortcuts.action.toggle_session_goal.label"), "target", "toggle_session_goal", toggleSessionGoal),
    command("add-project", t("commandPalette.item.addProject"), "folder-add", "add_project", addProject),
    command("toggle-sidebar", t(isMobile ? "commandPalette.item.showSessionSwitcher" : "commandPalette.item.toggleSidebar"), "layout-left", "toggle_sidebar", () => {
      if (isMobile) ui().setSessionSwitcherOpen(!ui().isSessionSwitcherOpen);
      else ui().toggleSidebar();
    }),
    command("toggle-terminal", t("commandPalette.item.toggleTerminal"), "terminal-box", "toggle_terminal", () => {
      if (directory) ui().openContextSurface(directory, "terminal");
    }),
    command("context-usage", t("commandPalette.item.showContextUsage"), "pie-chart", "show_context_usage", showContextUsage),
    secondary("cycle-theme", t("commandPalette.item.cycleTheme"), "palette", "cycle_theme", () => { shortcutRegistry.invoke("cycle_theme"); }),
    secondary("toggle-reasoning-traces", t("commandPalette.item.toggleReasoningTraces"), "brain-ai-3", "toggle_reasoning_traces", toggleReasoningTraces),
    secondary("open-status", t("commandPalette.item.showOpenCodeStatus"), "pulse", "show_opencode_status", showOpenCodeStatus),
    command("open-settings", t("commandPalette.item.openSettings"), "settings-3", "open_settings", () => ui().setSettingsDialogOpen(true)),
    ...(overviewAvailable ? [secondary("open-overview", t("overview.title"), "compass-3", "open_overview", openOverview)] : []),
    secondary("open-source-board", t("sourceBoard.title"), "git-pull-request", "toggle_source_board", () => ui().setSourceBoardOpen(true)),
    secondary("reload-ui", t("commandPalette.item.reloadUi"), "refresh", "reload_ui", reloadUi),
    secondary("collapse-sessions-all", t("sessions.sidebar.header.displayMode.collapseAll"), "contract-up-down", "collapse_sessions_all", inOpenSidebar("collapse_sessions_all")),
    secondary("expand-sessions-all", t("sessions.sidebar.header.displayMode.expandAll"), "expand-up-down", "expand_sessions_all", inOpenSidebar("expand_sessions_all")),
    secondary("pin-session", t("commandPalette.item.pinSession"), "pushpin", "pin_current_session", pinCurrentSession(translateUi)),
    secondary("copy-session-id", t("commandPalette.item.copySessionId"), "file-copy", "copy_current_session_id", copyCurrentSessionId(translateUi)),
    secondary("copy-session-link", t("commandPalette.item.copySessionLink"), "link", undefined, copyLinkOfCurrentSession),
    secondary("open-multi-run", t("commandPalette.item.openMultiRun"), "arrows-merge", "open_multi_run", openMultiRun),
    secondary("open-archive", t("commandPalette.item.openArchive"), "archive", "open_archive", openArchive),
    secondary("open-notes", t("commandPalette.item.openNotes"), "sticky-note", "open_notes", openNotes),
    secondary("open-todos", t("commandPalette.item.openTodos"), "checkbox-circle", "open_todos", openTodos),
    secondary("restart-opencode", t("commandPalette.item.restartOpenCode"), "restart", "restart_opencode", restartOpenCode(translateUi)),
    secondary("toggle-memory-debug", t("commandPalette.item.toggleMemoryDebug"), "bug", undefined, toggleMemoryDebug),
    ...projectActionCommands(projectActions),
  ];
}
