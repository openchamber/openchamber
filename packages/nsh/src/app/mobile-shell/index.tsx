import { computed, effect, platform, signal, untracked, UrlScheme, View } from "nsh";
import { Data } from "openchamber-native";

import { getRegisteredRuntimeAPIs } from "@/contexts/runtimeAPIRegistry";
import { useAccountStoreConnection } from "@/hooks/useAccountStoreConnection";
import { useEffectiveDirectory } from "@/hooks/useEffectiveDirectory";
import { useRoutingSync } from "@/hooks/useRoutingSync";
import { useTerminalSessionKeepalive } from "@/hooks/useTerminalSessionKeepalive";
import { useDraftRemoteTarget } from "@/lib/locations/useDraftRemoteTarget";
import { panelContentDirectory } from "@/lib/spaces/space-creation-requests";
import { useGlobalSessionsStore } from "@/stores/useGlobalSessionsStore";
import { useSessionUIStore } from "@/sync/session-ui-store";

import { followActiveProject } from "../projects/follow-active-project";
import { useWorktreeTopology } from "../worktrees/worktree-topology";
import { isLinkIdentifier, requestMessageFocus } from "../../chat/message-focus";
import { parseDeepLink, sessionDeepLinkTarget } from "../../desktop/links";
import { sessions as listed, status, transcript as live } from "../../sources/desktop-data";
import { readableServer } from "../../state/connection-bridge";
import { followFilesystemHome } from "../../sources/filesystem-home";
import { bridgePackagesUi } from "../../state/app-bridges";
import { memo, select } from "../../state/bind";
import { useHook } from "../../state/hooks/use-hook";
import { getRuntimeKey, subscribeRuntimeEndpointChanged } from "../../state/runtime-switch";
import { MobileToaster } from "../../ui/mobile-toaster";
import { OpenCodeUpdateToast } from "../../ui/open-code-update-toast";
import { SharedTrustConfirmHost } from "../../ui/shared-trust-confirm-dialog";
import { SpacePreparing } from "../../ui/space-preparing";
import { onceTrue, UpdatePolling } from "../app-update";
import { OPENCODE_UPDATE_HOST } from "../opencode-update-host";
import { bootLikeReact } from "../boot";
import { ChatScreen } from "../chat/ChatScreen";
import { ComposerHost } from "../composer/ComposerHost";
import { createDraftExit, selectShownDraft } from "../draft/draft-exit";
import { DraftScreen } from "../draft/DraftScreen";
import { draftPanelDirectory } from "../draft/panel-directory";
import { BoundEditor } from "../files";
import { installPluginPaneHost } from "../guests";
import { lastSessionRestore } from "../last-session-restore";
import { followSubchatDirectory, openSessionDirectory } from "../open-session-directory";
import { followIntegrationProviders, refreshIntegrationRegistries } from "../settings-pages/integration-registries";
import { MobileUpdatePage, SETTINGS_PAGE_REGISTRY } from "../settings-pages/pages";
import { AppQuestions } from "../shell/app-questions";
import { MachineWorkHost } from "../shell/machine-work-host";
import { SpaceAccessDialogHost } from "../spaces/space-access-dialog-host";
import { SpaceDialogHosts } from "../../ui/space-dialog-hosts";
import { connectSpacesJourney } from "../spaces/spaces-journey";
import { terminalScreenWiring } from "../../testbuild/terminal-wiring";
import { TerminalScreen } from "../terminal/TerminalScreen";
import { useAgentMemorySync } from "@/hooks/useAgentMemorySync";
import { usePartLoadFailedNotice } from "@/hooks/usePartLoadFailedNotice";
import { useDirectoryStore } from "@/stores/useDirectoryStore";
import { syncSessionList } from "../session-list-sync";
import { watchWebSessionRoute } from "../web-session-route";
import { watchWebSettingsRoute } from "../web-settings-route";
import { MobileShellView } from "./MobileShellView";
import { reselectSession, syncOpenSession } from "./session-sync";
import { MobileWorkspaceGit } from "./workspace-git";
import { EngineLayer } from "../../web/page/start/engine-part";

export { MobileShellView } from "./MobileShellView";
export type { MobileShellCenterInput, MobileShellViewProps } from "./MobileShellView";

export type MobileShellProps = {
  testID?: string;
};

export function MobileShell(props: MobileShellProps) {
  bridgePackagesUi({ themed: true });
  useHook(useTerminalSessionKeepalive);
  const markChatShown = bootLikeReact("phone");
  installPluginPaneHost();
  followFilesystemHome();
  useHook(() => useRoutingSync());
  if (platform.os === "web") useHook(usePartLoadFailedNotice);
  useHook(useAccountStoreConnection);
  connectSpacesJourney();
  refreshIntegrationRegistries(memo(() => readableServer() === null ? null : getRuntimeKey()));
  followIntegrationProviders();
  syncSessionList(() => readableServer() !== null);
  useHook(() => useAgentMemorySync(useDirectoryStore((state) => state.currentDirectory) || null));
  const connected = computed(() => readableServer() !== null);
  const checksUpdates = onceTrue(connected);
  const restore = lastSessionRestore();
  let firstConnect = true;
  effect(() => subscribeRuntimeEndpointChanged(() => queueMicrotask(() => {
    if (!firstConnect) return;
    firstConnect = false;
    restore.begin();
  })));

  followActiveProject();
  useHook(() => useWorktreeTopology());

  const draftState = select(useSessionUIStore, (state) => state.newSessionDraft);
  const draft = () => Boolean(draftState()?.open);
  // Both native signals notify on every write with a fresh object (the session list on each refresh),
  // so the values everything below reads are held here and pass on only when they change.
  const sessionId = computed(() => live().session || null);
  const sessionRow = () => listed().items.find((item) => item.id === live().session);
  const routeDirectory = select(useSessionUIStore, (state) => state.currentSessionId === null ? null : state.currentSessionDirectory);
  const heldDirectories = select(useGlobalSessionsStore, (state) => state.entityById);
  const ownDirectory = computed(() => sessionRow()?.directory ?? heldDirectories().get(live().session)?.directory ?? routeDirectory() ?? status().project);
  const sessionDirectory = openSessionDirectory({ sessionId, ownDirectory });
  followSubchatDirectory({ sessionId, directory: sessionDirectory });
  const draftDir = () => draftState()?.directoryOverride || sessionDirectory() || status().project;
  const effectiveDirectory = useHook(() => useEffectiveDirectory() ?? null);
  const directory = computed(() => (draft() ? draftPanelDirectory(draftState(), effectiveDirectory(), draftDir()) : sessionDirectory()) || null);
  const draftSpace = useHook(() => useDraftRemoteTarget());
  const workspaceDirectory = computed(() => panelContentDirectory(draftSpace(), directory()));
  const liveTitle = () => {
    const row = sessionRow();
    return row ? row.title?.trim() ?? "" : null;
  };

  const openSession = (id: string) => {
    if (live().session === id && reselectSession(id, sessionDirectory() || null)) return;
    if (untracked(draft)) useSessionUIStore.getState().closeNewSessionDraft();
    if (live().session !== id) Data.openSession(id);
  };
  const openAutomaticDraft = () => useSessionUIStore.getState().openNewSessionDraft({ automatic: true });
  const setDraftDir = (dir: string) => {
    useSessionUIStore.setState((state) => ({ newSessionDraft: { ...state.newSessionDraft, directoryOverride: dir } }));
  };

  syncOpenSession({ nativeSession: sessionId, nativeDirectory: () => sessionDirectory() || null, openNative: openSession });
  effect(() => watchWebSettingsRoute());
  const drawerVisible = signal(false);
  effect(() => {
    if (platform.os === "web") return watchWebSessionRoute(drawerVisible);
    return UrlScheme.on("open", ({ url }) => {
      const link = parseDeepLink(url);
      if (link?.type !== "session") return;
      const target = sessionDeepLinkTarget(link);
      if (!target.runtimeKey && isLinkIdentifier(target.sessionId) && target.messageId && isLinkIdentifier(target.messageId)) {
        requestMessageFocus(target.sessionId, target.messageId);
        void useSessionUIStore.getState().setCurrentSession(target.sessionId, null);
      }
    });
  });
  effect(() => {
    if (!sessionId() && !untracked(draft)) untracked(openAutomaticDraft);
  });

  // The session opens where it was created (a Chats draft starts in its own new folder).
  const started = (id: string, directory?: string | null) => void useSessionUIStore.getState().setCurrentSession(id, directory || draftDir() || null, { transition: "submitted-draft" });
  const exit = createDraftExit({ openedSession: sessionId, glides: () => false });
  const shownDraft = selectShownDraft();
  const showsDraft = computed(() => draft() || exit.exiting() || !sessionId());
  const draftKey = computed(() => shownDraft().draftId);

  return (
    <View class="flex-1 bg-background">
      {() => checksUpdates() ? <UpdatePolling /> : null}
      <MobileShellView
        testID={props.testID}
        sessionId={draft() ? null : sessionId()}
        directory={directory()}
        workspaceDirectory={workspaceDirectory()}
        workspaceDraftSpace={draftSpace()}
        workspaceFiles={getRegisteredRuntimeAPIs()?.files}
        renderWorkspaceChanges={(panel) => <MobileWorkspaceGit
          rootDirectory={panel.rootDirectory} sessionId={draft() ? null : sessionId()}
          visible={panel.visible} closing={panel.closing} initialDiff={panel.initialDiff}
          initialCommit={panel.initialCommit} onNavigatedToChat={panel.onNavigatedToChat}
          spacePreparing={draftSpace()?.kind === "preparing"} />}
        renderWorkspaceEditor={(editor) => <BoundEditor {...editor} />}
        renderWorkspaceTerminal={(visible) => <>{() => draftSpace()?.kind === "preparing"
          ? <SpacePreparing />
          : <TerminalScreen directory={workspaceDirectory()} visible={visible()} mobile
              terminalPreview={terminalScreenWiring.terminalPreview} attachTerminalSelection={terminalScreenWiring.attachTerminalSelection} />}</>}
        liveSessionTitle={draft() ? null : liveTitle()}
        onDrawerVisibilityChange={platform.os === "web" ? drawerVisible.set : undefined}
        onSelectSession={openSession}
        settingsPages={SETTINGS_PAGE_REGISTRY}
        renderUpdate={() => <MobileUpdatePage />}
        // Made again only when it switches between the draft and the chat, and the draft screen only
        // for a new draft: as in the test build's AppRoot, rebuilding on every transcript write
        // overwrote the remembered scroll position.
        center={(input) =>
          showsDraft() ? (
            <View class="flex-1">{() => {
              void draftKey();
              return untracked(() => (<View class="flex-1">
              <DraftScreen
                exiting={exit.exiting()}
                onDirectoryChange={(dir) => dir && setDraftDir(dir)}
              />
              <ComposerHost
                sessionId={null}
                directory={draftDir()}
                draft
                onSent={(result) => {
                  if (result.started) started(result.sessionId, result.directory);
                }}
              />
            </View>));
            }}</View>
          ) : untracked(() => (
            <ChatScreen
              sessionId={sessionId()}
              directory={sessionDirectory() || null}
              openSession={(id) => openSession(id)}
              onAutoOpenDraft={openAutomaticDraft}
              onFirstTranscriptFrame={markChatShown}
              registerParentSessionBack={input.registerParentSessionBack}
              renderComposer={(composer) => <ComposerHost sessionId={composer.sessionId()} directory={composer.directory() ?? ""} draft={false} btw
                promptReadOnly={composer.promptReadOnly} scrollToBottomOnSend={composer.scrollToBottomOnSend} onFloatingPanelClearance={composer.onFloatingPanelClearance} revertRow={composer.revertRow} requests={composer.requests} />}
            />
          ))
        }
      />
      <SpaceAccessDialogHost />
      <SpaceDialogHosts />
      <SharedTrustConfirmHost />
      <AppQuestions />
      <MachineWorkHost />
      <EngineLayer><MobileToaster /></EngineLayer>
      <OpenCodeUpdateToast {...OPENCODE_UPDATE_HOST} />
    </View>
  );
}
