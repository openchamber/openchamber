import { cleanup, effect, untracked, View, computed, signal } from "nsh";
import type { ViewRef } from "nsh";
import { Data } from "openchamber-native";

import { resolveChatPromptReadOnly } from "@/components/chat/chatPromptReadOnly";
import { useSessionPlace } from "@/components/session/useSessionPlace";
import { isChatDirectoryPath } from "@/lib/chatDirectories";
import { opencodeClient } from "@/lib/opencode/client";
import { normalizePath } from "@/lib/pathNormalization";
import { useGlobalSessionsStore } from "@/stores/useGlobalSessionsStore";
import { useUIStore } from "@/stores/useUIStore";

import type { TranscriptView } from "../../chat/Transcript";
import { phoneSurface } from "../../host/phone-surface";
import { t } from "../../lib/i18n";
import { panelPermissions, unreadHistory } from "../../sources/native-signals";
import { memo, select } from "../../state/bind";
import { ChatScrollFadeEnd } from "../../ui/chat-scroll-fade-end";
import { useHook } from "../../state/hooks/use-hook";
import { captureRuntimeInstance } from "../../state/runtime-switch";
import { InChatText } from "../../ui/root-size";
import { useStatusOverlayHeight } from "../../ported/components/chat/column/useStatusOverlayHeight";
import type { FloatingPanelClearance } from "../../ui/composer-floating-panel";
import { ComposerSlot } from "../../ui/composer-slot";
import { sideChatFocused } from "../../ui/permission-keys";
import { SideChatSessionLine } from "../../ui/side-chat-session-line";
import { BtwMessages } from "../btw/LiveBtwBody";
import { createSideSearch } from "../btw/side-search";
import { claimSideSession, createSideTranscript } from "../btw/side-session";
import { EngineArea } from "../../web/page/start/engine-part";
import { ReadOnlySessionRows } from "../composer/read-only-rows";
import { createChatComposer } from "../chat/chat-composer";
import { createAssistantStatus } from "../chat/assistant-status";
import { promptAccess } from "../chat/prompt-access";
import { createChatRequests } from "../composer/chat-requests";
import { ComposerHost } from "../composer/ComposerHost";
import { createPanelClearance } from "../composer/panel-clearance";

type ChatSurfaceProps = { sessionId: string; directory: string; panelDirectory: () => string; readOnly?: () => boolean; testID?: string };

const NO_CARDS = { permissions: () => [], forms: () => [] };

export function ChatSurface(props: ChatSurfaceProps) {
  const holds = claimSideSession(true, props.sessionId);
  const place = useHook(() => {
    const listed = useGlobalSessionsStore((state) => state.entityById.get(props.sessionId));
    return useSessionPlace({
      sessionId: props.sessionId,
      session: listed,
      fallbackDirectory: props.directory,
      chatContext: isChatDirectoryPath(normalizePath(listed?.directory ?? null)),
      activeProjectFallback: false,
    });
  });
  const session = select(useGlobalSessionsStore, (state) => state.entityById.get(props.sessionId));
  const known = memo(() => session() !== undefined);
  effect(() => {
    const { sessionId, directory } = props;
    if (known()) return;
    const controller = new AbortController();
    const sameRuntime = captureRuntimeInstance();
    void opencodeClient.getSession(sessionId, directory, controller.signal).then((read) => {
      const store = useGlobalSessionsStore.getState();
      if (!controller.signal.aborted && sameRuntime() && !store.entityById.has(sessionId)) store.upsertSession(read);
    }).catch(() => undefined);
    return () => controller.abort();
  });
  return (
    <View testID={props.testID} role="region" accessibilityLabel={t("contextPanel.iframe.sessionChatTitle", { sessionID: props.sessionId })} class="min-h-0 flex-1 flex-col">
      <SideChatSessionLine sessionId={props.sessionId} directory={props.directory} place={place()} />
      <EngineArea class="min-h-0 flex-1">
      {() => holds() ? untracked(() => (
        <InChatText.Provider value>
          <View class="group/chat-text min-h-0 flex-1 flex-col"><SideChat {...props} /></View>
        </InChatText.Provider>
      )) : null}
      </EngineArea>
    </View>
  );
}

function SideChat(props: ChatSurfaceProps) {
  const part = (suffix: string) => (props.testID ? `${props.testID}-${suffix}` : undefined);
  const { sessionId, directory } = props;
  const store = createSideTranscript(true, sessionId, null, false);
  const session = select(useGlobalSessionsStore, (state) => state.entityById.get(sessionId));
  const allowSubagents = select(useUIStore, (state) => state.allowPromptingSubagentSessions);
  const access = promptAccess({ sessionId: () => sessionId, directory: () => directory, session });
  const readOnly = memo(() => access.readOnly() || resolveChatPromptReadOnly(session(), allowSubagents(), props.readOnly?.() ?? false));
  const clearance = signal<FloatingPanelClearance | null>(null);
  const publishClearance = createPanelClearance(clearance.set);
  const requests = createChatRequests({
    pinned: true, sessionId: () => sessionId, directory: () => directory, onClearanceChange: publishClearance,
  });
  const working = () => store.running() && !requests.held();
  const status = createAssistantStatus({
    sessionId: () => sessionId,
    directory: () => directory,
    working,
    messages: store.messages,
    permissions: () => panelPermissions().items,
    sessionModel: () => {
      const model = session()?.model;
      return model ? { providerId: model.providerID, modelId: model.id } : null;
    },
  });
  const atEnd = signal(true);
  const empty = computed(() => store.rows().length === 0);
  const statusOverlay = useHook(() => useStatusOverlayHeight());
  const tail = createChatComposer(() => sessionId, { expanded: () => false, working, readOnly });
  const search = createSideSearch(store, sessionId, directory, part("messages"));
  let view: TranscriptView | null = null;
  let slot: ViewRef | null = null;
  const phone = phoneSurface();
  const focusChanged = (focused: boolean) => {
    if (focused) search.surface.onFocusIn();
    else search.surface.onFocusOut();
    sideChatFocused.set(focused);
  };
  cleanup(() => sideChatFocused.set(false));
  return (
    <View class="relative min-h-0 flex-1 flex-col" focusable={false} {...search.surface} onFocusIn={() => focusChanged(true)} onFocusOut={() => focusChanged(false)}>
      <BtwMessages
        testID={part("messages")}
        store={store}
        requests={NO_CARDS}
        historyRead={() => !unreadHistory().sidePanel}
        sessionId={sessionId}
        directory={directory}
        working={false}
        column={{
          tailReserve: () => tail.tailInset() + (clearance()?.tailReserve ?? 0),
          floor: () => slot,
          waiting: requests.asking,
          onAtEndChange: (next) => atEnd.set(next),
        }}
        onView={(next) => {
          view = next;
          search.onView(next);
        }}
        onUserScroll={search.onUserScroll}
        history={search.history}
        overlay={search.bar}
        filePanelDirectory={props.panelDirectory}
        refetch={async () => Data.followSide(true, sessionId)}
      />
      <ChatScrollFadeEnd
        composerInset={tail.height() + (clearance()?.clearance ?? 0)}
        liveTail={working() && atEnd()}
        statusRowClearance={working() ? statusOverlay().composerOverlayHeight : 0}
      />
      <ComposerSlot
        testID={part("composer")}
        pinned
        attachComposerSlot={(node) => { slot = node; }}
        renderChatInput={(input) => tail.render(() => (
          <ComposerHost
            pinned
            testID={part("composer-host")}
            sessionId={sessionId}
            directory={directory}
            draft={false}
            sessionWorking={store.running}
            promptReadOnly={readOnly}
            requests={requests}
            onFloatingPanelClearance={(next) => publishClearance("composer", next)}
            scrollToBottomOnSend={() => input.scrollToBottom()}
          />
        ))}
        floatingComposer
        floatingPanelClearance={clearance()?.clearance ?? 0}
        onLayout={tail.onLayout}
        glideStyle={tail.glideStyle()}
        onStatusOverlayNode={(node) => statusOverlay().onStatusOverlayNode(node)}
        onStatusOverlayLayout={(event) => statusOverlay().onStatusOverlayLayout(event)}
        isDesktopExpandedInput={false}
        draftLayoutVisible={false}
        useCompactDraftLayout={phone}
        draftPresentationExiting={false}
        showRiders={!empty()}
        showScrollToBottom={!atEnd()}
        sessionIsWorking={working()}
        status={status()}
        onResumeToLatest={() => view?.toEnd()}
        userOwnsScroll={!atEnd()}
        promptReadOnly={readOnly()}
        messageSelectionActive={false}
        currentSessionId={sessionId}
        directory={directory}
        isMobile={phone}
        permissionCount={requests.permissions().length}
        permissionDock={requests.permissionDock}
        formDock={requests.formDock}
        spaceArchiveName={access.spaceArchiveName()}
        outsideFolder={access.outsideFolder()}
        folderMove={access.folderMove}
        readOnlyRows={readOnly() ? (
          <ReadOnlySessionRows sessionId={sessionId} directory={directory} folderInBanner={access.outsideFolder() !== undefined} busy={store.running()} />
        ) : null}
        sessionStatusType={store.running() ? "busy" : "idle"}
        active
        operatorChild={access.operatorChild()}
        onAbortOperation={(id) => Data.abort(id).catch(() => undefined)}
        scrollToBottomOnSend={() => view?.sent()}
      />
    </View>
  );
}
