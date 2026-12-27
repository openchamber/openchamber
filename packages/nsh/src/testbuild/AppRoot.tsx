import { computed, effect, inputModality, signal, untracked, View } from "nsh";
import { Data } from "openchamber-native";
import { z } from "zod";

import { ChatScreen } from "../app/chat/ChatScreen";
import { deferredContextPanels } from "../app/deferred-context-panels";
import { bootLikeReact } from "../app/boot";
import { followOwnerOpenchamberControlStream } from "@/lib/ownerControlStream";
import { loadSurface } from "../app/load-surface";
import { lastSessionRestore } from "../app/last-session-restore";
import { memoryDebugOpen } from "../app/memory-debug/toggle";
import { followSubchatDirectory, openSessionDirectory } from "../app/open-session-directory";
import { reselectSession } from "../app/mobile-shell/session-sync";
import { CommentsProvider } from "../app/comments/CommentsProvider";
import { ComposerHost } from "../app/composer/ComposerHost";
import { createDraftExit, selectShownDraft } from "../app/draft/draft-exit";
import { DraftColumn } from "../app/draft/DraftColumn";
import { draftPanelDirectory } from "../app/draft/panel-directory";
import { connectSpacesJourney } from "../app/spaces/spaces-journey";
import { useAgentMemorySync } from "@/hooks/useAgentMemorySync";
import { useDraftRemoteTarget } from "@/lib/locations/useDraftRemoteTarget";
import { panelContentDirectory } from "@/lib/spaces/space-creation-requests";
import { useTerminalSessionKeepalive } from "@/hooks/useTerminalSessionKeepalive";
import { useDirectoryStore } from "@/stores/useDirectoryStore";
import { syncSessionList } from "../app/session-list-sync";
import { markOpenChatViewedOnFocus } from "../app/viewed-chats";
import { followActiveProject } from "../app/projects/follow-active-project";
import { useWorktreeTopology } from "../app/worktrees/worktree-topology";
import { onceTrue, UpdatePolling } from "../app/app-update";
import { SidebarScreen } from "../app/sidebar";
import { followNativeLists } from "../app/sidebar/native-loads";
import { workspaceNative } from "../app/sidebar/native-source";
import { AppShell } from "../app/shell";
import { holdPageLoadVisit } from "../app/chat/page-load-visit";
import { claimSessionReadAhead, hasWebSessionRoute, sessionReadAhead, watchWebSessionRoute } from "../app/web-session-route";
import { watchWebSettingsRoute } from "../app/web-settings-route";
import { isLinkIdentifier, requestMessageFocus } from "../chat/message-focus";
import { sessions as listed, status, transcript as live } from "../sources/desktop-data";
import { readableServer } from "../state/connection-bridge";
import { followFilesystemHome } from "../sources/filesystem-home";
import { desktopBridge } from "../desktop";
import { leadsTo } from "../desktop/links";
import { locale } from "../lib/i18n";
import { bridgePackagesUi } from "../state/app-bridges";
import { useAccountStoreConnection } from "@/hooks/useAccountStoreConnection";
import { usePartLoadFailedNotice } from "@/hooks/usePartLoadFailedNotice";
import { useRoutingSync } from "@/hooks/useRoutingSync";
import { getRuntimeKey } from "@/lib/runtime-switch";
import { sessionEvents } from "@/lib/sessionEvents";
import { useGlobalSessionsStore } from "@/stores/useGlobalSessionsStore";
import { useProjectsStore } from "@/stores/useProjectsStore";
import { trace, tracing } from "./trace";
import { normalizeContextPanelDirectoryKey, useUIStore } from "@/stores/useUIStore";
import { useEffectiveDirectory } from "@/hooks/useEffectiveDirectory";
import { useSessionUIStore } from "@/sync/session-ui-store";
import { restoreLastActiveSession } from "@/sync/last-session-restore";
import { memo, select, track } from "../state/bind";
import { useHook } from "../state/hooks/use-hook";
import { subscribeRuntimeEndpointChanged } from "../state/runtime-switch";
import { opensHostWindows } from "../app/connection/host-actions";
import { leaveArrowKeyRegion } from "../ui/arrow-key-region";
import { releaseButtonFocus } from "../ui/press-focus";
import { FireworksProvider } from "../ui/fireworks-context";
import { loadMarkdownRenderer } from "../ui/markdown-renderer";
import { Toaster } from "../ui/sonner";
import { ConfigUpdateScreen } from "../ui/config-update-overlay";
import { OpenCodeUpdateToast } from "../ui/open-code-update-toast";
import { OPENCODE_UPDATE_HOST } from "../app/opencode-update-host";
import { LayerOf, PageRoot } from "../web/page/page-root";
import { inPage } from "../web/page/seam";
import { EngineLayer, WhenStarted } from "../web/page/start/engine-part";
import { forgetConnection } from "./TestBuild";
import { useTestBuildDesktopShell } from "./desktop-shell";
import { useWebNotificationStream } from "@/hooks/useWebNotificationStream";
import { registerMenuActions } from "./menu-actions";
import { installPluginPaneHost } from "../app/guests";
import { forgetPressedSurface } from "../host/pressed-surface";
import { webContextWindowOwner } from "../host/web-context-window";
import { followIntegrationProviders, refreshIntegrationRegistries } from "../app/settings-pages/integration-registries";

const shellSessionSchema = z.object({
  sessionId: z.string().trim().min(1),
  directory: z.string().trim().optional().catch(undefined),
  messageId: z.string().refine(isLinkIdentifier).optional().catch(undefined),
  runtimeKey: z.string().trim().optional().catch(undefined),
  routed: z.boolean().optional().catch(undefined),
});
type ShellSession = z.infer<typeof shellSessionSchema>;

export function AppRoot(props: { onShowWired: () => void }) {
  const panelPage = webContextWindowOwner() !== null;
  if (panelPage) followOwnerOpenchamberControlStream();
  const chromeReady = signal(!hasWebSessionRoute());
  const settingsOpen = select(useUIStore, (state) => state.isSettingsDialogOpen);
  const settings = loadSurface(settingsOpen, () => import("./settings-surface"), () => useUIStore.getState().setSettingsDialogOpen(false));
  const directoryDialog = signal(false);
  const dialogsFailed = signal(false);
  const dialogAsked = select(useUIStore, (state) => state.isCommandPaletteOpen || state.isFileContentSearchOpen || state.isHelpDialogOpen || state.isAboutDialogOpen);
  const dialogs = loadSurface(
    () => chromeReady() && (!dialogsFailed() || directoryDialog() || dialogAsked()),
    () => import("./dialog-surfaces"),
    () => {
      directoryDialog.set(false);
      const ui = useUIStore.getState();
      ui.setCommandPaletteOpen(false);
      ui.setFileContentSearchOpen(false);
      ui.setHelpDialogOpen(false);
      ui.setAboutDialogOpen(false);
      dialogsFailed.set(true);
    },
  );
  const multirun = loadSurface(chromeReady, () => import("../app/multirun/MultirunScreen"));
  const memoryDebugShown = memoryDebugOpen();
  const memoryDebug = loadSurface(memoryDebugShown, () => import("../app/memory-debug"), () => memoryDebugShown.set(false));
  loadSurface(chromeReady, loadMarkdownRenderer);
  effect(() => {
    if (chromeReady()) return;
    // Keep navigation reachable on failed or declined links and stalled history.
    const timer = setTimeout(() => chromeReady.set(true), 5_000);
    return () => clearTimeout(timer);
  });
  bridgePackagesUi({ themed: true });
  useHook(useTerminalSessionKeepalive);
  installPluginPaneHost();
  followFilesystemHome();
  const markChatShown = bootLikeReact(panelPage ? "panel" : "app");
  useHook(() => useRoutingSync());
  useHook(usePartLoadFailedNotice);
  useHook(useAccountStoreConnection);
  const runtimeEpoch = signal(0);
  effect(() => subscribeRuntimeEndpointChanged(() => runtimeEpoch.update((count) => count + 1)));
  refreshIntegrationRegistries(runtimeEpoch);
  followIntegrationProviders();
  connectSpacesJourney();
  syncSessionList(() => readableServer() !== null);
  if (!panelPage) markOpenChatViewedOnFocus();
  useHook(() => useAgentMemorySync(useDirectoryStore((state) => state.currentDirectory) || null));

  // The new-session draft lives where React keeps it (useSessionUIStore.newSessionDraft), so every
  // screen that reads it (the context panel, the terminal, the header) sees the same draft.
  const draftState = select(useSessionUIStore, (state) => state.newSessionDraft);
  const draft = () => draftState().open;
  // Both native signals notify on every write with a fresh object (the session list on each refresh),
  // so the values everything below reads are held here and pass on only when they change.
  const sessionId = computed(() => {
    const id = live().session;
    return id && id !== sessionReadAhead() ? id : null;
  });
  // The sidebar's session list is scoped to the active project, so a session opened from another
  // project is missing from it and the directory fell back to the active project's path (the work
  // status and Changes then listed that project's files). React resolves the same directory from the
  // opened session's record; take it from the held sessions, then from the route, before that fallback.
  const heldDirectories = select(useGlobalSessionsStore, (state) => state.entityById);
  const routeDirectory = select(useSessionUIStore, (state) => state.currentSessionDirectory);
  const ownDirectory = computed(() => {
    const id = sessionId();
    if (!id) return status().project;
    return listed().items.find((item) => item.id === id)?.directory
      ?? heldDirectories().get(id)?.directory
      ?? routeDirectory()
      ?? status().project;
  });
  const sessionDirectory = openSessionDirectory({ sessionId, ownDirectory });
  if (!panelPage) followSubchatDirectory({ sessionId, directory: sessionDirectory });
  const sidebarFirst = untracked(chromeReady) || inPage();
  const sidebarReady = signal(sidebarFirst);
  const sidebarNative = sidebarFirst ? undefined : workspaceNative();
  if (sidebarNative) followNativeLists(() => sidebarNative);
  effect(() => {
    if (chromeReady() || (sessionId() && (draft() || live().failed || live().missing))) sidebarReady.set(true);
  });
  const panelDirectory = useHook(() => useEffectiveDirectory() ?? "");
  const directory = computed(() => (draft() ? draftPanelDirectory(draftState(), panelDirectory(), sessionDirectory()) : sessionDirectory()));
  const draftSpace = useHook(() => useDraftRemoteTarget());
  const terminalTarget = memo(() => {
    const key = normalizeContextPanelDirectoryKey(panelDirectory());
    const panel = key ? track(useUIStore).contextPanelByDirectory[key] : undefined;
    return panel?.tabs.find((tab) => tab.mode === "terminal")?.targetDirectory ?? null;
  });

  holdPageLoadVisit();
  let asked: string | null = null;
  effect(() => {
    live().session;
    asked = null;
  });
  const openNatively = (id: string) => {
    if ((asked ?? untracked(live).session) === id) return;
    asked = id;
    Data.openSession(id);
  };
  const openSession = (id: string) => {
    const reselected = untracked(live).session === id && reselectSession(id, untracked(sessionDirectory));
    if (!reselected && draft()) useSessionUIStore.getState().closeNewSessionDraft();
    openNatively(id);
    claimSessionReadAhead(id, listed().items.find((item) => item.id === id)?.directory ?? heldDirectories().get(id)?.directory ?? null);
  };
  // The draft opens with what its caller asks, as React's: the sidebar's Chats '+' targets Chats,
  // a project's '+' its directory, and no options the store's own default.
  type DraftOptions = Parameters<ReturnType<typeof useSessionUIStore.getState>["openNewSessionDraft"]>[0];
  const openDraft = (options?: DraftOptions) => {
    useSessionUIStore.getState().openNewSessionDraft(options);
  };
  const setDraftDir = (dir: string) => {
    useSessionUIStore.setState((state) => ({ newSessionDraft: { ...state.newSessionDraft, directoryOverride: dir } }));
  };
  // The open session goes where React keeps it (useSessionUIStore.currentSessionId), so the terminal,
  // the context panel and the header follow the same session React's do.
  // Only when the native open session itself changes: a row update or a list refresh of the same
  // session must not reselect it, and an open draft is never closed from here (setCurrentSession
  // closes it and would drop its Lead, context pins, folder and metadata).
  let mirroredId: string | null = null;
  effect(() => {
    if (panelPage) return;
    const id = sessionId();
    if (id === mirroredId) return;
    mirroredId = id;
    if (!id || untracked(draft)) return;
    const dir = untracked(sessionDirectory);
    if (untracked(() => useSessionUIStore.getState().currentSessionId) === id) return;
    untracked(() => void useSessionUIStore.getState().setCurrentSession(id, dir || null, { confirmedDirectory: true }));
  });
  if (tracing("sidebar")) {
    // The data the sidebar starts from: the native session list, the SDK's global sessions and the projects store.
    effect(() => trace("sidebar", "native-sessions", { status: status(), listed: listed().items.length, directories: [...new Set(listed().items.map((item) => item.directory))] }));
    const heldSessions = select(useGlobalSessionsStore, (state) => state.entityById.size);
    effect(() => trace("sidebar", "global-sessions", { held: heldSessions() }));
    const storeProjects = select(useProjectsStore, (state) => state.projects.map((project) => project.path));
    effect(() => trace("sidebar", "projects-store", storeProjects()));
  }
  // And back: a session picked through the store (palette, header dropdown, a link) opens natively.
  // A session the store lets go of (archived or deleted while open) leaves the center as React's
  // does: the draft takes it, so nothing more is typed into the closed session.
  const storeSession = select(useSessionUIStore, (state) => state.currentSessionId);
  let storeHeld: string | null = null;
  effect(() => {
    const id = storeSession();
    const released = storeHeld !== null && id === null;
    storeHeld = id;
    if (id && untracked(live).session !== id) untracked(() => openNatively(id));
    if (id) claimSessionReadAhead(id, useSessionUIStore.getState().currentSessionDirectory);
    if (!panelPage && released && untracked(() => live().session) !== null && !untracked(draft)) untracked(() => openDraft({ automatic: true }));
  });
  // "Add project" anywhere (sidebar, draft target, projects settings) asks through sessionEvents,
  // which React's SessionDialogs answers with the directory explorer; the test build answers here.
  effect(() => sessionEvents.onDirectoryRequest(() => directoryDialog.set(true)));

  effect(() => useSessionUIStore.subscribe((state, prev) => {
    const sessionSelected = Boolean(state.currentSessionId) && state.currentSessionId !== prev.currentSessionId;
    const draftOpened = Boolean(state.newSessionDraft?.open) && state.newSessionDraft !== prev.newSessionDraft;
    if (sessionSelected || draftOpened) useUIStore.getState().closeMainSurfaces();
  }));

  // Look runs with trace=composer: who closes the draft (the permission press found it closed).
  if (tracing("composer")) {
    effect(() => useSessionUIStore.subscribe((state, prev) => {
      const was = Boolean(prev.newSessionDraft?.open);
      const now = Boolean(state.newSessionDraft?.open);
      if (was === now) return;
      trace("composer", "draft-open", { now, currentSessionId: state.currentSessionId ?? null, stack: String(new Error().stack ?? "").split("\n").slice(1, 9) });
    }));
  }

  const restore = lastSessionRestore();
  const storeHoldsSession = () => Boolean(useSessionUIStore.getState().currentSessionId);

  effect(() => {
    if (!panelPage && !sessionId() && !untracked(draft) && !untracked(storeHoldsSession)) untracked(() => openDraft({ automatic: true }));
  });
  // The runtime switch on connect restores the session UI state (restoreForRuntimeSwitch), which
  // closes the draft the app had just opened: the composer still showed it, but its writes (the
  // permission mode, Chat) went nowhere. After the switch, with no session open, open it again.
  let firstConnect = true;
  effect(() => subscribeRuntimeEndpointChanged(() => queueMicrotask(() => {
    if (panelPage) return;
    if (firstConnect) {
      firstConnect = false;
      restore.begin();
    }
    if (!untracked(sessionId) && !untracked(draft) && !storeHoldsSession()) openDraft({ automatic: true });
  })));

  if (!panelPage) {
    followActiveProject();
    useHook(() => useWorktreeTopology());
  }
  const checksUpdates = onceTrue(() => !panelPage && readableServer() !== null);
  effect(() => registerMenuActions({ switchProject: (path) => Data.switchProject(path) }));

  const openShellSession = (target: ShellSession) => {
    if (target.runtimeKey && !leadsTo(target.runtimeKey, [status().server, getRuntimeKey()])) {
      const { runtimeKey, sessionId, messageId } = target;
      if (!target.routed && opensHostWindows()) void desktopBridge()?.invoke("desktop_open_host_session", { runtimeKey, sessionId, messageId });
      else console.warn(`[test build] session link for another server (${runtimeKey}) ignored`);
      return;
    }
    if (target.messageId) requestMessageFocus(target.sessionId, target.messageId);
    useSessionUIStore.getState().setCurrentSession(target.sessionId, target.directory || null);
  };
  effect(() => {
    const onOpenSession = (event: Event) => {
      const target = shellSessionSchema.safeParse(event instanceof CustomEvent ? event.detail : null);
      if (target.success) openShellSession(target.data);
    };
    window.addEventListener("openchamber:open-session", onOpenSession);
    return () => window.removeEventListener("openchamber:open-session", onOpenSession);
  });
  if (!panelPage) {
    effect(() => watchWebSessionRoute(undefined, () => chromeReady.set(true)));
    effect(() => watchWebSettingsRoute({ windowed: true }));
  }
  useHook(() => useWebNotificationStream({ enabled: !panelPage }));
  useTestBuildDesktopShell({
    onShowWired: props.onShowWired,
    onChangeServer: () => void forgetConnection(),
    openSession: computed(() => {
      const id = live().session;
      if (!id) return null;
      return { id, title: listed().items.find((item) => item.id === id)?.title ?? "" };
    }),
  });
  void desktopBridge()?.invoke("desktop_take_pending_session_links").then((links) => {
    for (const link of z.array(z.unknown()).catch([]).parse(links)) {
      const target = shellSessionSchema.safeParse(link);
      if (target.success) openShellSession(target.data);
    }
  });

  // The center is made again only when it switches between the draft and the chat, and the draft
  // composer only for a new draft. Reading draft() and sessionId() here directly rebuilt it on every
  // draft write and every transcript write (both are whole-object signals), and each new ChatColumn
  // saved a mid-restore "at end" over the session's remembered position.
  const exit = createDraftExit({ openedSession: sessionId, glides: () => !useUIStore.getState().isExpandedInput });
  const shownDraft = selectShownDraft();
  const showsDraft = computed(() => draft() || exit.exiting() || !sessionId());
  const draftKey = computed(() => shownDraft().draftId);
  const center = () =>
    showsDraft() ? (
      <DraftColumn draft={shownDraft} effectiveDirectory={sessionDirectory} testID="draft">
        {() => {
          void draftKey();
          return untracked(() => (
            <ComposerHost
              sessionId={null}
              directory={sessionDirectory() || status().project}
              draft
              onDirectoryChange={(dir) => dir && setDraftDir(dir)}
              onSent={(result) => {
                if (result.started) void useSessionUIStore.getState().setCurrentSession(result.sessionId, result.directory, { transition: "submitted-draft" });
              }}
            />
          ));
        }}
      </DraftColumn>
    ) : untracked(() => (
      <ChatScreen
        sessionId={sessionId()}
        directory={sessionDirectory() || null}
        openSession={(id) => openSession(id)}
        onAutoOpenDraft={() => openDraft({ automatic: true })}
        onFirstTranscriptFrame={() => {
          chromeReady.set(true);
          markChatShown();
        }}
        renderComposer={(input) => <ComposerHost sessionId={input.sessionId()} directory={input.directory() ?? ""} draft={false} btw
          sessionWorking={input.working} promptReadOnly={input.promptReadOnly} scrollToBottomOnSend={input.scrollToBottomOnSend}
          onFloatingPanelClearance={input.onFloatingPanelClearance} revertRow={input.revertRow} requests={input.requests} />}
      />
    ));

  const contextPanels = deferredContextPanels(chromeReady, () => import("./panel-surfaces"), (surfaces, panel) => {
    const { ContextPanelScreen, DiffScreen, WalkthroughScreen, GitScreen, FilesScreen, TerminalScreen, terminalScreenWiring } = surfaces;
    return (
      <ContextPanelScreen
        testID={panel.variant ? `context-window-panel-${panel.zone}` : panel.zone === "right" ? "context-panel" : `context-panel-${panel.zone}`}
        zone={panel.zone}
        variant={panel.variant}
        availableSize={panel.availableSize}
        detached={panel.detached}
        onDetach={panel.onDetach}
        git={(pane) => <GitScreen directory={() => (panelPage ? panelDirectory() : directory()) || null} tab={pane.tab} isActive={pane.visible} onDiffScopeChange={pane.onDiffScopeChange} />}
        terminal={(pane) => <TerminalScreen {...terminalScreenWiring} onLastTabClosed={pane.onLastTabClosed} visible={pane.visible()} inContextWindow={Boolean(panel.variant)} directory={terminalTarget() ?? panelContentDirectory(draftSpace(), (panelPage ? panelDirectory() : directory()) || null)} />}
        files={<FilesScreen directory={panelDirectory() || null} inContextWindow={Boolean(panel.variant)} />}
        diff={(pane) => <DiffScreen testID="context-diff" tab={pane.tab} visible={pane.visible} />}
        walkthrough={(pane) => <WalkthroughScreen testID="context-walkthrough" directory={pane.directory} visible={pane.visible} />}
      />
    );
  });

  return (
    <FireworksProvider>
    <CommentsProvider>
    <View class="flex-1 bg-background" onTouchStartCapture={() => { leaveArrowKeyRegion(); releaseButtonFocus(); forgetPressedSurface(); }} onFocusIn={() => { if (inputModality() === "keyboard") leaveArrowKeyRegion(); }}>
      {() => checksUpdates() ? <UpdatePolling /> : null}
      <AppShell
        testID="shell"
        chromeReady={chromeReady}
        onOpenAppMenu={(point) => void desktopBridge()?.invoke("desktop_show_app_menu", { ...point, locale: locale() })}
        renderSidebar={(slot) => sidebarReady() ? (
          <PageRoot surface="sidebar">{() => (
            <SidebarScreen
              testID="sidebar"
              native={sidebarNative}
              listControlsSlot={slot.listControlsSlot}
              isRevealed={slot.isRevealed}
              onSelectSession={openSession}
              onAddProject={() => sessionEvents.requestDirectoryDialog()}
            />
          )}</PageRoot>
        ) : null}
        center={<>{center()}{() => {
          const MultirunScreen = multirun()?.MultirunScreen;
          return MultirunScreen ? <MultirunScreen testID="multirun" /> : null;
        }}</>}
        restoreContextPanelOwner={() => { void restoreLastActiveSession({ refresh: false }); }}
        contextPanels={contextPanels}
      />
      <WhenStarted>
      {() => {
        const hosts = dialogs();
        if (!hosts) return null;
        const { ProjectPicker, CommandPalette, FindInFilesHost, HelpDialogHost, AboutDialogHost, SnippetQuickCreateDialog, SpaceAccessDialogHost, SpaceDialogHosts, AppQuestions } = hosts;
        return <>
          <ProjectPicker testID="add-project" open={directoryDialog()} onOpenChange={directoryDialog.set} />
          <CommandPalette />
          <FindInFilesHost />
          <HelpDialogHost />
          <AboutDialogHost />
          <SnippetQuickCreateDialog />
          <SpaceAccessDialogHost />
          <SpaceDialogHosts />
          <AppQuestions />
        </>;
      }}
      {() => {
        const SettingsSurface = settings()?.SettingsSurface;
        return SettingsSurface ? <LayerOf surface="settings"><SettingsSurface /></LayerOf> : null;
      }}
      {() => {
        const MemoryDebugHost = memoryDebugShown() ? memoryDebug()?.MemoryDebugHost : undefined;
        return MemoryDebugHost ? <MemoryDebugHost onClose={() => memoryDebugShown.set(false)} /> : null;
      }}
      <EngineLayer><Toaster /></EngineLayer>
      <OpenCodeUpdateToast {...OPENCODE_UPDATE_HOST} />
      <ConfigUpdateScreen />
      </WhenStarted>
    </View>
    </CommentsProvider>
    </FireworksProvider>
  );
}
