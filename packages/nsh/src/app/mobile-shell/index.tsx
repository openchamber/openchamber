import { computed, effect, platform, signal, untracked, UrlScheme, View } from "nsh";
import { Data } from "openchamber-native";

import { getRegisteredRuntimeAPIs } from "@/contexts/runtimeAPIRegistry";
import { useAccountStoreConnection } from "@/hooks/useAccountStoreConnection";
import { useRoutingSync } from "@/hooks/useRoutingSync";
import { useTerminalSessionKeepalive } from "@/hooks/useTerminalSessionKeepalive";
import { useDraftRemoteTarget } from "@/lib/locations/useDraftRemoteTarget";
import { panelContentDirectory } from "@/lib/spaces/space-creation-requests";
import { useSessionUIStore } from "@/sync/session-ui-store";
import { draftSessionMetadata } from "@/sync/draft-session-metadata";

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
import { SharedTrustConfirmHost } from "../../ui/shared-trust-confirm-dialog";
import { SpacePreparing } from "../../ui/space-preparing";
import { onceTrue, UpdatePolling } from "../app-update";
import { bootLikeReact } from "../boot";
import { ChatScreen } from "../chat/ChatScreen";
import { ComposerHost } from "../composer/ComposerHost";
import { createDraftExit, selectShownDraft } from "../draft/draft-exit";
import { DraftScreen } from "../draft/DraftScreen";
import { BoundEditor } from "../files";
import { installPluginPaneHost } from "../guests";
import { lastSessionRestore } from "../last-session-restore";
import { refreshIntegrationRegistries } from "../settings-pages/integration-registries";
import { MobileUpdatePage, SETTINGS_PAGE_REGISTRY } from "../settings-pages/pages";
import { AppQuestions } from "../shell/app-questions";
import { MachineWorkHost } from "../shell/machine-work-host";
import { SpaceAccessDialogHost } from "../spaces/space-access-dialog-host";
import { SpaceDialogHosts } from "../../ui/space-dialog-hosts";
import { connectSpacesJourney } from "../spaces/spaces-journey";
import { terminalScreenWiring } from "../../testbuild/terminal-wiring";
import { TerminalScreen } from "../terminal/TerminalScreen";
import { useAgentMemorySync } from "@/hooks/useAgentMemorySync";
import { useDirectoryStore } from "@/stores/useDirectoryStore";
import { syncSessionList } from "../session-list-sync";
import { watchWebSessionRoute } from "../web-session-route";
import { watchWebSettingsRoute } from "../web-settings-route";
import { MobileShellView } from "./MobileShellView";
import { syncOpenSession } from "./session-sync";
import { MobileWorkspaceGit } from "./workspace-git";

export { MobileShellView } from "./MobileShellView";
export type { MobileShellCenterInput, MobileShellViewProps } from "./MobileShellView";

export type MobileShellProps = {
  testID?: string;
};

const draftMetadataJson = (): string | null => {
  const metadata = draftSessionMetadata(useSessionUIStore.getState().newSessionDraft);
  return metadata ? JSON.stringify(metadata) : null;
};

export function MobileShell(props: MobileShellProps) {
  bridgePackagesUi({ themed: true });
  useHook(useTerminalSessionKeepalive);
  bootLikeReact();
  installPluginPaneHost();
  followFilesystemHome();
  useHook(() => useRoutingSync());
  useHook(useAccountStoreConnection);
  connectSpacesJourney();
  refreshIntegrationRegistries(memo(() => readableServer() === null ? null : getRuntimeKey()));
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
  const sessionDirectory = computed(() => sessionRow()?.directory ?? routeDirectory() ?? status().project);
  const draftDir = () => draftState()?.directoryOverride || sessionDirectory() || status().project;
  const directory = computed(() => (draft() ? draftDir() : sessionDirectory()) || null);
  const draftSpace = useHook(() => useDraftRemoteTarget());
  const workspaceDirectory = computed(() => panelContentDirectory(draftSpace(), directory()));
  const liveTitle = () => {
    const row = sessionRow();
    return row ? row.title?.trim() ?? "" : null;
  };

  const openSession = (id: string) => {
    if (untracked(draft)) useSessionUIStore.getState().closeNewSessionDraft();
    if (live().session !== id) Data.openSession(id);
  };
  const openDraft = () => useSessionUIStore.getState().openNewSessionDraft();
  const setDraftDir = (dir: string) => {
    useSessionUIStore.setState((state) => ({ newSessionDraft: { ...state.newSessionDraft, directoryOverride: dir } }));
  };

  syncOpenSession({ nativeSession: sessionId, nativeDirectory: () => sessionDirectory() || null, openNative: openSession });
  effect(() => watchWebSettingsRoute());
  const sessionsDrawerVisible = signal(false);
  effect(() => {
    if (platform.os === "web") return watchWebSessionRoute(sessionsDrawerVisible);
    return UrlScheme.on("open", ({ url }) => {
      const link = parseDeepLink(url);
      if (link?.type !== "session") return;
      const target = sessionDeepLinkTarget(link);
      if (!target.runtimeKey && isLinkIdentifier(target.sessionId) && target.messageId && isLinkIdentifier(target.messageId)) {
        requestMessageFocus(target.sessionId, target.messageId);
        openSession(target.sessionId);
      }
    });
  });
  effect(() => {
    if (!sessionId() && !untracked(draft)) untracked(openDraft);
  });

  // The session opens where it was created (a Chats draft starts in its own new folder).
  const started = (id: string, directory?: string | null) => void useSessionUIStore.getState().setCurrentSession(id, directory || draftDir() || null, { transition: "submitted-draft" });
  const exit = createDraftExit({ openedSession: sessionId, glides: () => false });
  const shownDraft = selectShownDraft();
  const showsDraft = computed(() => draft() || exit.exiting() || !sessionId());
  const draftKey = computed(() => shownDraft().draftId);
  // The shell's own directory: the draft is seeded from it only when it changes.
  const shellDir = () => sessionDirectory() || status().project;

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
        onSessionsDrawerVisibilityChange={platform.os === "web" ? sessionsDrawerVisible.set : undefined}
        onSelectSession={openSession}
        settingsPages={SETTINGS_PAGE_REGISTRY}
        renderUpdate={() => <MobileUpdatePage />}
        // Made again only when it switches between the draft and the chat, and the draft screen only
        // for a new draft: as in the test build's AppRoot, rebuilding on every draft or transcript
        // write re-seeded a picked Chat and overwrote the remembered scroll position.
        center={(input) =>
          showsDraft() ? (
            <View class="flex-1">{() => {
              void draftKey();
              return untracked(() => (<View class="flex-1">
              <DraftScreen
                directory={shellDir()}
                exiting={exit.exiting()}
                onStartSession={(request) => {
                  void Data.start(request.text, [], request.directory ?? draftDir() ?? null, null, null, null, draftMetadataJson()).then(started);
                }}
                onDirectoryChange={(dir) => dir && setDraftDir(dir)}
              />
              <ComposerHost
                sessionId={null}
                // The phone composer does not seed the draft; it sends to this directory, the draft's.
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
              onAutoOpenDraft={openDraft}
              registerParentSessionBack={input.registerParentSessionBack}
              renderComposer={(composer) => <ComposerHost sessionId={composer.sessionId()} directory={composer.directory() ?? ""} draft={false} btw
                scrollToBottomOnSend={composer.scrollToBottomOnSend} onFloatingPanelClearance={composer.onFloatingPanelClearance} revertRow={composer.revertRow} requests={composer.requests} />}
            />
          ))
        }
      />
      <SpaceAccessDialogHost />
      <SpaceDialogHosts />
      <SharedTrustConfirmHost sheet />
      <AppQuestions sheet />
      <MachineWorkHost />
      <MobileToaster />
    </View>
  );
}
