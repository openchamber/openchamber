import { computed, effect, platform, untracked, type Accessor } from "nsh";
import type { MenuItem } from "nsh/desktop";
import { shellInfo } from "nsh/updater";
import { useContext } from "react";
import { z } from "zod";

import { ThemeSystemContext } from "@/contexts/theme-system-context";
import { guardGuestPageLeave } from "@/lib/guests/page-dirty";
import { sessionEvents } from "@/lib/sessionEvents";
import { readOrderedActiveSessions, stepSession } from "@/lib/sessionListOrder";
import { getNativeMenuShortcutCombos } from "@/lib/shortcuts";
import type { ShortcutActionId } from "@/lib/shortcuts/schema";
import { useDirectoryStore } from "@/stores/useDirectoryStore";
import { resolveGlobalSessionDirectory, useGlobalSessionsStore } from "@/stores/useGlobalSessionsStore";
import { normalizeContextPanelDirectoryKey, useUIStore } from "@/stores/useUIStore";
import { useUpdateStore } from "@/stores/useUpdateStore";
import { isSessionUnread } from "@/sync/session-unread";
import { useSessionUIStore } from "@/sync/session-ui-store";
import type { ThemeMode } from "@/types/theme";

import { GLOBAL_SHORTCUT_IDS } from "../app/shell/global-shortcuts";
import { invokeActiveSelectionAddToChat } from "../app/chat/selection-toolbar";
import { toggleMemoryDebug } from "../app/memory-debug/toggle";
import { followViewedMiniChats } from "../app/viewed-chats";
import { configureDesktopMenu, desktopBridge, localServerSupported } from "../desktop";
import { linkRuntimeKey } from "../desktop/links";
import { watchCloseTabTargets } from "../host/close-tab-place";
import { invokeShortcutAction } from "../host/shortcut-bridge";
import { locale, t } from "../lib/i18n";
import { runZoomCommand } from "../lib/zoom";
import { select } from "../state/bind";
import { useHook } from "../state/hooks/use-hook";
import { sessions as listed, status } from "../sources/desktop-data";
import { toast } from "../ui/toast";
import { registeredMenuShortcutIds } from "./menu-actions";
import { ownServer, realOpencodeData, runsOnOwnServer, setOwnServer, setRealOpencodeData } from "./own-server";

const SHORTCUT_FOR_MENU_ACTION = {
  "new-session": "new_chat",
  "new-worktree-session": "new_chat_worktree",
  "open-right-sidebar-git": "open_git_panel",
  "toggle-terminal": "toggle_terminal",
  "toggle-context-panel-expanded": "toggle_context_panel_expanded",
  "toggle-sidebar": "toggle_sidebar",
  "go-back": "session_history_back",
  "go-forward": "session_history_forward",
  "previous-project": "previous_project",
  "next-project": "next_project",
  "download-logs": "show_diagnostics",
} as const satisfies Record<string, ShortcutActionId>;
const shortcutForMenuAction = new Map<string, ShortcutActionId>(Object.entries(SHORTCUT_FOR_MENU_ACTION));

const menuActionSchema = z.string().catch("");
const draftTargetSchema = z.object({ directory: z.string().trim().catch(""), projectId: z.string().trim().catch("") }).catch({ directory: "", projectId: "" });
const zoomSchema = z.enum(["zoom-in", "zoom-out", "zoom-reset"]);

const THEME_FOR_MENU_ACTION = { "theme-light": "light", "theme-dark": "dark", "theme-system": "system" } as const satisfies Record<string, ThemeMode>;
const themeForMenuAction = new Map<string, ThemeMode>(Object.entries(THEME_FOR_MENU_ACTION));

function contextPanelKey(): string | null {
  const directory = useDirectoryStore.getState().currentDirectory;
  return directory ? normalizeContextPanelDirectoryKey(directory) : null;
}

// The menu follows sidebar order, independently of tab and history shortcuts.
function navigateMenuSession(direction: -1 | 1): void {
  const next = stepSession(readOrderedActiveSessions(), useSessionUIStore.getState().currentSessionId, direction);
  if (!next) return;
  useUIStore.getState().setSessionSwitcherOpen(false);
  useSessionUIStore.getState().setCurrentSession(next.id, resolveGlobalSessionDirectory(next));
}

const STORE_MENU_ACTIONS = {
  settings: () => useUIStore.getState().setSettingsDialogOpen(true),
  "previous-session": () => navigateMenuSession(-1),
  "next-session": () => navigateMenuSession(1),
  "add-selection-to-chat": invokeActiveSelectionAddToChat,
  about: () => useUIStore.getState().setAboutDialogOpen(true),
  "help-dialog": () => useUIStore.getState().toggleHelpDialog(),
  "toggle-memory-debug": toggleMemoryDebug,
  "command-palette": () => useUIStore.getState().toggleCommandPalette(),
  "change-workspace": () => sessionEvents.requestDirectoryDialog(),
  "toggle-right-sidebar": () => {
    const key = contextPanelKey();
    if (key) useUIStore.getState().toggleContextPanel(key);
  },
  "open-right-sidebar-files": () => {
    const key = contextPanelKey();
    if (key) useUIStore.getState().openContextSurface(key, "file");
  },
} as const satisfies Record<string, () => void>;
let checkingForUpdates = false;
async function checkForUpdatesFromMenu(): Promise<void> {
  if (checkingForUpdates) return;
  checkingForUpdates = true;
  try {
    await useUpdateStore.getState().checkForUpdates();
    const { available, error } = useUpdateStore.getState();
    if (error) toast.error(t("sessions.sidebar.updateCheck.errorTitle"), { description: error });
    else if (!available) toast.success(t("sessions.sidebar.updateCheck.latestVersion"));
  } finally {
    checkingForUpdates = false;
  }
}

const storeMenuActions = new Map<string, () => void>(Object.entries(STORE_MENU_ACTIONS));

function offeredMenuActions(): ReadonlySet<string> {
  const registered = new Set<ShortcutActionId>([...GLOBAL_SHORTCUT_IDS, ...registeredMenuShortcutIds()]);
  const byShortcut = Object.entries(SHORTCUT_FOR_MENU_ACTION).filter(([, id]) => registered.has(id)).map(([action]) => action);
  return new Set([...byShortcut, ...Object.keys(STORE_MENU_ACTIONS), ...(platform.os !== "macos" || shellInfo().version != null ? ["check-for-updates"] : []),
    ...zoomSchema.options, ...(desktopBridge()?.commands.has("desktop_open_draft_mini_chat_window") ? ["new-mini-chat"] : []),
    ...(desktopBridge()?.commands.has("desktop_new_window") ? ["new-window"] : []),
    ...Object.keys(THEME_FOR_MENU_ACTION)]);
}

function serverLabel(server: string): string {
  try {
    return new URL(server).host || server;
  } catch {
    return server;
  }
}

const useThemeSystem = () => useContext(ThemeSystemContext);

export type TestBuildDesktopShell = {
  onShowWired: () => void;
  onChangeServer: () => void;
  openSession: Accessor<{ id: string; title: string } | null>;
};

export function useTestBuildDesktopShell(props: TestBuildDesktopShell): void {
  const themeSystem = useHook(useThemeSystem);
  const bridge = desktopBridge();
  if (!bridge) return;
  followViewedMiniChats();
  const offered = offeredMenuActions();

  const openId = computed(() => props.openSession()?.id ?? "");
  effect(() => {
    const hasSession = openId() !== "";
    const usesOwnServer = ownServer();
    const usesRealData = realOpencodeData();
    const appItems: MenuItem[] = [
      { label: "What works in this test build", onSelect: props.onShowWired },
      ...(runsOnOwnServer() ? [] : [{ label: "Change server…", onSelect: props.onChangeServer, disabled: usesOwnServer }]),
      ...(!runsOnOwnServer() && localServerSupported()
        ? [
            { label: "Use the app's own server", checked: usesOwnServer, onSelect: () => void setOwnServer(!usesOwnServer) },
            {
              label: "Own server: use my real OpenCode data (a second server on your live sessions and keys)",
              checked: usesRealData,
              disabled: !usesOwnServer,
              onSelect: () => void setRealOpencodeData(!usesRealData),
            },
          ]
        : []),
      {
        label: "Send test notification for this session",
        disabled: !hasSession,
        onSelect: () => {
          const session = untracked(props.openSession);
          if (!session) return;
          void bridge.invoke("desktop_notify", { title: "OpenChamber NSH Test", body: session.title || session.id, sessionId: session.id, runtimeKey: linkRuntimeKey(status().server), tag: "openchamber-test-session" });
        },
      },
    ];
    configureDesktopMenu({ offered, appItems });
  });

  const overrides = select(useUIStore, (state) => state.shortcutOverrides);
  effect(() => void bridge.invoke("desktop_set_menu_shortcuts", { shortcuts: getNativeMenuShortcutCombos(overrides()) }));
  effect(() => {
    const language = locale();
    void bridge.invoke("desktop_set_locale", { locale: language });
    void bridge.invoke("desktop_set_tray_locale", { locale: language });
  });
  effect(() => watchCloseTabTargets((active) => void bridge.invoke("desktop_set_close_tab_target", { active })));

  effect(() => {
    const onMenuAction = (event: Event) => {
      const action = menuActionSchema.parse(event instanceof CustomEvent ? event.detail : null);
      const shortcut = shortcutForMenuAction.get(action);
      if (shortcut) {
        invokeShortcutAction(shortcut);
        return;
      }
      const theme = themeForMenuAction.get(action);
      if (theme) {
        untracked(themeSystem)?.setThemeMode(theme);
        return;
      }
      storeMenuActions.get(action)?.();
    };
    const onZoom = (event: Event) => {
      const command = zoomSchema.safeParse(event instanceof CustomEvent ? event.detail : null);
      if (command.success) runZoomCommand(command.data);
    };
    const onNewSession = (event: Event) => {
      const { directory, projectId } = draftTargetSchema.parse(event instanceof CustomEvent ? event.detail : null);
      const inProject = Boolean(directory || projectId);
      guardGuestPageLeave(() => {
        useUIStore.getState().setSessionSwitcherOpen(false);
        useSessionUIStore.getState().openNewSessionDraft({
          target: inProject ? "project" : "chat",
          selectedProjectId: projectId || null,
          directoryOverride: directory || null,
          preserveDirectoryOverride: Boolean(directory),
        });
      });
    };
    const onCheckForUpdates = () => void checkForUpdatesFromMenu();
    window.addEventListener("openchamber:menu-action", onMenuAction);
    window.addEventListener("openchamber:zoom", onZoom);
    window.addEventListener("openchamber:check-for-updates", onCheckForUpdates);
    window.addEventListener("openchamber:open-draft-session", onNewSession);
    return () => {
      window.removeEventListener("openchamber:menu-action", onMenuAction);
      window.removeEventListener("openchamber:zoom", onZoom);
      window.removeEventListener("openchamber:check-for-updates", onCheckForUpdates);
      window.removeEventListener("openchamber:open-draft-session", onNewSession);
    };
  });

  const unread = select(useGlobalSessionsStore, (state) => state.entityById);
  effect(() => {
    const entities = unread();
    const sessions = listed().items.filter((session) => !session.parentId).map((session) => ({
      id: session.id,
      title: session.title,
      status: session.busy ? "busy" : "idle",
      unseen: isSessionUnread(entities.get(session.id)) ? 1 : 0,
      hasError: false,
      directory: session.directory,
      subtitle: "",
    }));
    void bridge.invoke("desktop_tray_update", {
      sessions,
      approvals: [],
      instanceName: serverLabel(status().server),
      usage: null,
      dockBadgeCount: sessions.reduce((sum, session) => sum + session.unseen, 0),
    });
  });
  void bridge.invoke("desktop_tray_actions_ready");
}
