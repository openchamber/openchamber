// The application shortcuts React registers in useKeyboardShortcuts (packages/ui/src/hooks),
// each with React's handler on the shared stores and helpers. The shortcut bridge
// (host/shortcut-bridge.ts) binds every action in `shortcutRegistry` to its effective combo
// (`getEffectiveShortcutCombo` with the user's `shortcutOverrides`), so the keys, their
// customization and `mod` per platform are React's; nothing here names a combo. Typing in a
// text field is the bridge's concern too: it passes the key on to the field there.
//
// What differs from React:
// - No VS Code branches: NSH's desktop shell is never the VS Code webview (AppShell passes
//   `isVSCode={false}`), so `isVSCodeRuntime()` is false here.
// - `hasActiveBtwComposer()` is a DOM query in React; here the composer that shows the /btw
//   composer says so (`app/btw/btw-state.ts`).
// - cycle_theme drops React's requestAnimationFrame focus restore: NSH's theme switch
//   (state/theme-bridge.ts) changes native colors and moves no focus.
import { cleanup, computed, effect, platform, untracked } from "nsh";
import { useContext } from "react";

import { focusChatInput } from "@/components/chat/composer/editor/dom";

import { desktopBridge } from "../../desktop";
import { TYPING_KEYS, typedKey } from "../../lib/typing-keys";
import { composerWantsLetters, redirectKeyToComposer } from "../composer/composer-key-redirect";
import { keepTypedAhead } from "../composer/typed-ahead";
import { ThemeSystemContext } from "@/contexts/theme-system-context";
import { cycleThinkingVariant } from "@/lib/cycleThinkingVariant";
import { getNextFavoriteModel } from "@/lib/modelRefs";
import { navigateSessionHistory } from "@/lib/sessionNavigationHistory";
import { activateAdjacentSessionTab, closeSessionTabAndActivateNeighbour } from "@/lib/sessionTabs";
import { shortcutRegistry, type ShortcutHandler } from "@/lib/shortcuts/registry";
import type { ShortcutActionId } from "@/lib/shortcuts/schema";
import type { ThemeMode } from "@/types/theme";
import { activeSpaceTarget, providersOfSpaceOffer, spaceModelOffer } from "@/lib/spaces/space-model-offer";
import { machineProjectInView } from "@/lib/worktrees/machineProjectInView";
import { toggleExpandedContextZone } from "@/lib/workspace/toggleExpandedZone";
import { createDraftQuickWorktree } from "../draft/quick-worktree";
import { hasActiveBtwComposer } from "../btw/btw-state";
import { useConfigStore } from "@/stores/useConfigStore";
import { useDirectoryStore } from "@/stores/useDirectoryStore";
import { useGlobalSessionsStore } from "@/stores/useGlobalSessionsStore";
import { normalizeContextPanelDirectoryKey, useUIStore } from "@/stores/useUIStore";
import { useSelectionStore } from "@/sync/selection-store";
import { openOrToggleLeadDraft } from "@/sync/session-lead";
import { guardGuestPageLeave } from "@/lib/guests/page-dirty";
import { useSessionUIStore } from "@/sync/session-ui-store";

import { lettersTaken } from "../../host/focus";
import { bindAccepted } from "../../host/shortcut-bridge";
import { select } from "../../state/bind";
import { useHook } from "../../state/hooks/use-hook";
import { dialogOpen } from "../../ui/dialog/open-dialogs";
import { menuOpen } from "../../ui/dropdown-menu/menu-window-dismiss";
import { TypedLetters } from "../../ui/typed-letters";
import { markOutsideComposerPick } from "../composer/composer-choices";
import { requestRecordingToggle } from "../composer/composer-recording";
import { requestSidebarSessionSearch } from "../sidebar/search-request";

export type HeldGlobalShortcut = { readonly id: ShortcutActionId; readonly reason: string };

/** React's global shortcuts NSH leaves unregistered: no real behavior to run here yet. */
export const HELD_GLOBAL_SHORTCUTS: readonly HeldGlobalShortcut[] = [
  { id: "new_mini_chat", reason: "File > New Mini Chat carries this chord on the desktop (desktop/menu.ts), so registering it here would open the window twice; a browser has no mini chat windows." },
];

/** React's global shortcuts another NSH unit already registers; registering them again here would add a second handler. */
export const GLOBAL_SHORTCUTS_OWNED_ELSEWHERE: readonly { readonly id: ShortcutActionId; readonly owner: string }[] = [
  { id: "abort_run", owner: "app/composer/ComposerHost.tsx (React's double-Escape priming through useComposerAbortEscape)" },
  { id: "search_prompt_history", owner: "app/composer/prompt-history.ts (bound while the composer has the focus, as React routes the key to the composer that holds it)" },
  { id: "cycle_agent", owner: "app/composer/ComposerHost.tsx (bound while the composer editor has the focus and no popup takes the list keys, as React's ModelControls binds it on the chat input)" },
  { id: "add_selection_to_chat", owner: "app/chat/selection-toolbar.ts, while a text selection's menu shows (React's registerActiveSelectionToolbar; without one React finds no DOM selection to add here)" },
];

// useKeyboardShortcuts' hasOverlayOpen, read from the same store.
const overlayOpen = (state: ReturnType<typeof useUIStore.getState>): boolean =>
  state.isCommandPaletteOpen
    || state.isFileContentSearchOpen
    || state.isHelpDialogOpen
    || state.isProjectActionsDialogOpen
    || state.isSessionSwitcherOpen
    || state.isAboutDialogOpen
    || state.isSettingsDialogOpen
    || state.isTimelineDialogOpen
    || state.runOverviewKey !== null
    || state.isImagePreviewOpen;

export const hasOverlayOpen = (): boolean => overlayOpen(useUIStore.getState());

function cycleFavoriteModel(delta: number): boolean | void {
  if (hasActiveBtwComposer()) return false;
  const state = useUIStore.getState();
  if (hasOverlayOpen()) return false;
  const config = useConfigStore.getState();
  const next = getNextFavoriteModel(
    state.favoriteModels,
    providersOfSpaceOffer(spaceModelOffer(activeSpaceTarget()), config.providers),
    state.hiddenModels,
    { providerID: config.currentProviderId, modelID: config.currentModelId },
    delta,
  );
  if (!next) return false;
  config.setProvider(next.providerID);
  config.setModel(next.modelID);
  const sessionId = useSessionUIStore.getState().currentSessionId;
  if (sessionId) {
    const selection = useSelectionStore.getState();
    selection.saveSessionModelSelection(sessionId, next.providerID, next.modelID);
    const agentName = selection.getSessionAgentSelection(sessionId) || config.currentAgentName;
    if (agentName) selection.saveAgentModelForSession(sessionId, agentName, next.providerID, next.modelID);
    selection.pickSessionModel(sessionId, next.providerID, next.modelID);
  }
  state.addRecentModel(next.providerID, next.modelID);
  state.setLastSelectedModel(next.providerID, next.modelID, config.activeDirectoryKey);
  // The footer's dropdowns count a pick so the next prompt carries it; a shortcut's pick must too,
  // or the prompt keeps the session's previous model while the footer shows the new one.
  markOutsideComposerPick(sessionId);
}

// React's handler closes over the hook values currentSessionId and currentDirectory; these
// read the same stores at key time.
const currentSessionId = () => useSessionUIStore.getState().currentSessionId;
const currentDirectory = () => useDirectoryStore.getState().currentDirectory;
const draftHere = () => {
  const sessionId = currentSessionId();
  // The directory store is empty until a file view reads it, so a draft opened from a session fell
  // back to the chat target and lost the project in its heading. The session already names its own.
  const directory = currentDirectory()
    ?? (sessionId ? useGlobalSessionsStore.getState().activeSessions.find((entry) => entry.id === sessionId)?.directory ?? null : null);
  return sessionId && directory ? { directoryOverride: directory } : undefined;
};

type GlobalShortcutId = (typeof GLOBAL_SHORTCUT_IDS)[number];
type GlobalShortcutHandlers = Readonly<Record<GlobalShortcutId, ShortcutHandler>>;

function globalShortcutHandlers(cycleTheme: ShortcutHandler): GlobalShortcutHandlers {
  return {
    open_project_actions: () => {
      const state = useUIStore.getState();
      if (state.isMobile) return false;
      state.setProjectActionsDialogOpen(!state.isProjectActionsDialogOpen);
    },
    // React's handler without its VS Code exception. The palette is mounted by the app root
    // (testbuild/AppRoot.tsx) and opens from isCommandPaletteOpen.
    open_command_palette: () => {
      useUIStore.getState().toggleCommandPalette();
    },
    // ChatColumn mounts the Conversation Timeline and opens it from isTimelineDialogOpen.
    open_timeline_dialog: () => {
      useUIStore.getState().setTimelineDialogOpen(true);
    },
    // React's handler without its VS Code exception. The shell mounts SourceBoardView from isSourceBoardOpen.
    toggle_source_board: () => {
      const state = useUIStore.getState();
      if (state.isMobile) return false;
      state.setSourceBoardOpen(!state.isSourceBoardOpen);
    },
    open_session_list: () => {
      const state = useUIStore.getState();
      if (state.isMobile) {
        state.setSessionSwitcherOpen(true);
        return;
      }
      if (state.isSidebarOpen) {
        requestSidebarSessionSearch();
        return;
      }
      state.setSessionDropdownOpen(true);
    },
    // ChatColumn mounts the rail (app/chat/prompt-navigation.tsx), which opens from isPromptNavigatorPanelOpen.
    toggle_prompt_navigator: () => {
      const state = useUIStore.getState();
      if (!state.promptNavigatorEnabled || state.isMobile || hasOverlayOpen()) return false;
      state.togglePromptNavigatorPanel();
    },
    // The app root mounts HelpDialogHost (app/help), which opens from isHelpDialogOpen.
    open_help: () => {
      useUIStore.getState().toggleHelpDialog();
    },
    switch_session_previous: () => {
      if (useUIStore.getState().sessionTabsEnabled && activateAdjacentSessionTab(-1)) return;
      return navigateSessionHistory(-1) ? undefined : false;
    },
    switch_session_next: () => {
      if (useUIStore.getState().sessionTabsEnabled && activateAdjacentSessionTab(1)) return;
      return navigateSessionHistory(1) ? undefined : false;
    },
    session_history_back: (event) => {
      if (event.defaultPrevented) return false;
      return navigateSessionHistory(-1) ? undefined : false;
    },
    session_history_forward: (event) => {
      if (event.defaultPrevented) return false;
      return navigateSessionHistory(1) ? undefined : false;
    },
    close_session_tab: () => {
      if (!useUIStore.getState().sessionTabsEnabled) return false;
      const sessionId = currentSessionId();
      if (sessionId) closeSessionTabAndActivateNeighbour(sessionId);
    },
    new_chat: () => {
      guardGuestPageLeave(() => {
        useUIStore.getState().setSessionSwitcherOpen(false);
        useSessionUIStore.getState().openNewSessionDraft(draftHere());
      });
    },
    new_chat_worktree: () => {
      guardGuestPageLeave(() => {
        useUIStore.getState().setSessionSwitcherOpen(false);
        void createDraftQuickWorktree(machineProjectInView());
      });
    },
    new_lead: () => {
      guardGuestPageLeave(() => {
        useUIStore.getState().setSessionSwitcherOpen(false);
        openOrToggleLeadDraft(draftHere());
      });
    },
    new_mini_chat: () => {
      const bridge = desktopBridge();
      if (!bridge?.commands.has("desktop_open_draft_mini_chat_window")) return false;
      void bridge.invoke("desktop_open_draft_mini_chat_window", { directory: "", projectId: "" });
    },
    cycle_theme: cycleTheme,
    // React's handleSettingsShortcut without its VS Code exception.
    open_settings: () => {
      const state = useUIStore.getState();
      state.setSettingsDialogOpen(!state.isSettingsDialogOpen);
    },
    toggle_sidebar: () => {
      const state = useUIStore.getState();
      if (state.isMobile) state.setSessionSwitcherOpen(!state.isSessionSwitcherOpen);
      else state.toggleSidebar();
    },
    // ComposerHost registers the main composer as focusChatInput's forwarder.
    focus_input: () => {
      focusChatInput();
    },
    toggle_terminal: () => {
      const directory = currentDirectory();
      if (useUIStore.getState().isMobile || !directory) return false;
      useUIStore.getState().openContextSurface(normalizeContextPanelDirectoryKey(directory), "terminal");
    },
    toggle_context_panel_expanded: () => {
      const directory = currentDirectory();
      if (useUIStore.getState().isMobile || !directory) return false;
      toggleExpandedContextZone(directory);
    },
    open_model_selector: () => {
      if (hasActiveBtwComposer()) return false;
      const state = useUIStore.getState();
      if (hasOverlayOpen()) return false;
      state.setModelSelectorOpen(!state.isModelSelectorOpen);
    },
    cycle_thinking_variant: () => {
      if (hasActiveBtwComposer()) return false;
      if (hasOverlayOpen()) return false;
      const sessionId = currentSessionId();
      if (!cycleThinkingVariant(sessionId)) return false;
      markOutsideComposerPick(sessionId);
    },
    cycle_favorite_model_forward: () => cycleFavoriteModel(1),
    cycle_favorite_model_backward: () => cycleFavoriteModel(-1),
    // ChatColumn and ComposerHost read isExpandedInput: the composer fills the column. The
    // composer leaves the key to this handler and reports Escape and send back to the store.
    expand_input: () => {
      if (hasActiveBtwComposer()) return false;
      if (useUIStore.getState().isMobile) return false;
      useUIStore.getState().toggleExpandedInput();
    },
    toggle_dictation: () => {
      if (hasActiveBtwComposer() || hasOverlayOpen()) return false;
      requestRecordingToggle();
    },
  };
}

/** The actions this module registers, in React's order. */
export const GLOBAL_SHORTCUT_IDS = [
  "open_command_palette",
  "open_timeline_dialog",
  "toggle_source_board",
  "open_session_list",
  "toggle_prompt_navigator",
  "open_help",
  "open_project_actions",
  "switch_session_previous",
  "switch_session_next",
  "session_history_back",
  "session_history_forward",
  "close_session_tab",
  "new_chat",
  "new_chat_worktree",
  "new_lead",
  "new_mini_chat",
  "cycle_theme",
  "open_settings",
  "toggle_sidebar",
  "focus_input",
  "toggle_terminal",
  "toggle_context_panel_expanded",
  "open_model_selector",
  "cycle_thinking_variant",
  "cycle_favorite_model_forward",
  "cycle_favorite_model_backward",
  "expand_input",
  "toggle_dictation",
] as const satisfies readonly ShortcutActionId[];

// React's cycle: light, dark, system, light.
const NEXT_THEME_MODE: Readonly<Record<ThemeMode, ThemeMode>> = { light: "dark", dark: "system", system: "light" };

export const MINI_CHAT_SHORTCUT_IDS: readonly GlobalShortcutId[] = [
  "focus_input", "new_mini_chat", "new_chat", "open_model_selector", "cycle_thinking_variant", "cycle_favorite_model_forward",
  "cycle_favorite_model_backward", "toggle_dictation",
];

/** Registers the global shortcuts for the app window's lifetime: mount it once, off phones. */
export function GlobalShortcuts(props: { ids?: readonly GlobalShortcutId[] }) {
  const themeSystem = useHook(() => useContext(ThemeSystemContext));
  const cycleTheme: ShortcutHandler = () => {
    const theme = untracked(themeSystem);
    if (!theme) return false;
    theme.setThemeMode(NEXT_THEME_MODE[theme.themeMode]);
  };
  const handlers = globalShortcutHandlers(cycleTheme);
  const stops: (() => void)[] = [];
  for (const id of props.ids ?? GLOBAL_SHORTCUT_IDS) stops.push(shortcutRegistry.register(id, handlers[id]));
  // React's input redirect (hooks/useKeyboardShortcuts → inputRedirect.redirectKey): a printable character
  // typed while no text field holds the keyboard belongs to the composer, wherever the press landed.
  const typeIntoComposer = (character: string, shift: boolean) => {
    if (hasOverlayOpen()) return;
    redirectKeyToComposer(typedKey(character, shift));
  };
  const covered = () => menuOpen() || dialogOpen();
  if (platform.os === "web") {
    // Each character is bound by itself: the browser types the layout's own into the field the key focused.
    // `passThrough` lets the key on when the composer declines. All in one call: the engine takes its whole table anew with each one.
    const typing = Object.fromEntries(TYPING_KEYS.map(({ combo, character, shift }) => [combo, () => typeIntoComposer(character, shift)]));
    effect(() => {
      if (covered()) return;
      return bindAccepted(typing, { when: "notEditing", passThrough: true });
    });
  }
  keepTypedAhead(hasOverlayOpen);
  cleanup(() => stops.forEach((stop) => stop()));
  if (platform.os === "web") return null;
  const overlay = select(useUIStore, overlayOpen);
  // A typed letter goes nowhere else, so it is taken only while the composer would take it.
  const active = computed(() => !covered() && !overlay() && !lettersTaken() && composerWantsLetters());
  return TypedLetters({ active, onLetter: (letter) => typeIntoComposer(letter, false) });
}
