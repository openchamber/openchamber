import { effect, keymap, signal, View } from "nsh";
import type { JSX, ViewProps, ViewRef } from "nsh";
import type { ComponentProps } from "react";

import type { ChatViewport as ReactChatViewport } from "@/components/chat/column/ChatViewport";
import { createTimelineRevealGate } from "@/components/chat/timelineRevealGate";
import type { RetryOverlay } from "@/components/chat/timeline/types";
import type { GlobalState } from "@/sync/types";
import { useSessionUIStore } from "@/sync/session-ui-store";

import { createComposerPresentation } from "../chat/composer-presentation";
import { select, snapshot } from "../state/bind";
import ChatEmptyState from "./chat-empty-state";
import { ChatQuoteHighlightLayer } from "./chat-quote-highlight-layer";
import { ChatSearchBar } from "./chat-search-bar";
import { ChatViewport } from "./chat-viewport";
import { ComposerSlot } from "./composer-slot";
import { LeadDigestRow } from "./lead-digest-row";
import { ReturnToParentButton } from "./return-to-parent-button";
import { resolveSessionPlaceholder } from "./session-placeholder";
import { TimelineDialog } from "./timeline-dialog";
import { WorkStatusPanel } from "./work-status-panel";

type Selection = { sessionId: string; directory: string | null };
type ViewportProps = ComponentProps<typeof ReactChatViewport>;
type TimelineState = Pick<ViewportProps,
  "renderedMessages" | "isLoadingOlder" | "showLoadOlderButton" | "canLoadEarlierPrompts" | "showPromptNavigator"
> & { canLoadEarlier: boolean; showScrollToBottom: boolean; userOwnsScroll: boolean; isProgrammaticFollowActive: boolean };
type WorkStatusPlacement = {
  directory?: string;
  managed?: boolean;
  overlayMountable?: boolean;
  showOverlay?: boolean;
  panelMountable?: boolean;
  showPanel?: boolean;
  reserved?: boolean;
  besidePanel?: boolean;
  renderInHost?: (renderPanel: () => JSX.Element) => JSX.Element;
};

export type ChatContainerProps = {
  active?: boolean;
  autoOpenDraft?: boolean;
  readOnly?: boolean;
  pinnedSession?: Selection;
  registerParentSessionBack?: (handler: (() => void) | null) => void;
  currentSelection?: Selection | null;
  effectiveSessionDirectory?: string;
  currentSessionKey?: string;
  liveSessionId?: string | null;
  draftOpen?: boolean;
  /** The session the draft's first send created (`useChatColumnSelection`); absent, read from the session UI store. */
  materializedDraftSessionId?: string | null;
  onAutoOpenDraft?: () => void;
  initError?: GlobalState["error"];
  isMobile?: boolean;
  isVSCode?: boolean;
  chatSurfaceMode?: "standard" | "mini-chat";
  isExpandedInput?: boolean;
  chatTypographyStyle?: ViewProps["style"];
  questionsInChat?: boolean;
  draftPresentationExiting?: boolean;
  draftLayoutVisible?: boolean;
  floatingComposer?: boolean;
  attachComposerSlot?: (node: ViewRef | null) => void;
  composerOverlayHeight?: number;
  onStatusOverlayNode?: (node: ViewRef | null) => void;
  timeline?: Partial<TimelineState>;
  sessionIsWorking?: boolean;
  sessionStatusType?: "idle" | "busy" | "retry";
  permissionCount?: number;
  retryOverlay?: RetryOverlay | null;
  streamingMessageId?: string | null;
  activeStreamingPhase?: ViewportProps["activeStreamingPhase"];
  loadStatus?: string;
  isSessionHydrating?: boolean;
  showsCachedRows?: boolean;
  spaceStopped?: boolean;
  authSessionExpired?: boolean;
  retrySessionLoad?: () => void;
  markReauthenticating?: () => void;
  spaceArchiveName?: string | null;
  promptReadOnly?: boolean;
  messageSelectionActive?: boolean;
  workStatus?: WorkStatusPlacement;
  timelineDialogOpen?: boolean;
  setTimelineDialogOpen?: (open: boolean) => void;
  openSession?: (sessionId: string, directory: string | null) => void;
  messageSearchEnabled?: boolean;
  searchShortcut?: string;
  revealGate?: ViewportProps["revealGate"];
  resumeToLatest?: () => void;
  resumeToLatestInstant?: () => void;
  scrollToBottomOnSend?: () => void;
  scrollByTurnOffset?: (offset: number) => void;
  scrollToMessage?: (messageId: string) => Promise<boolean>;
  onSelectTurn?: (turnId: string) => void;
  onLoadOlder?: () => void;
  onManualNavigation?: () => void;
  takeViewport?: () => void;
  onIsAtEndChange?: (isAtEnd: boolean) => void;
  onListMetricsChange?: ViewportProps["onListMetricsChange"];
  onTimelineDataChange?: () => void;
  attachColumnRoot?: (node: ViewRef | null) => void;
  viewportBindings?: Partial<Pick<Parameters<typeof ChatViewport>[0], "registerList" | "captureOutgoingPosition" | "scrollRef" | "messageListRef">>;
  renderChatInput?: Parameters<typeof ComposerSlot>[0]["renderChatInput"];
  renderTimeline?: Parameters<typeof ChatViewport>[0]["renderTimeline"];
  quoteNavigation?: Parameters<typeof ChatQuoteHighlightLayer>[0];
  searchScrollNode?: Parameters<typeof ChatSearchBar>[0]["scrollNode"];
  testID?: string;
};

const noop = () => undefined;
const emptyMessages: ViewportProps["renderedMessages"] = [];

export function ChatContainer(props: ChatContainerProps) {
  const pinned = () => props.pinnedSession !== undefined;
  const selection = () => props.currentSelection === undefined ? props.pinnedSession : props.currentSelection;
  const sessionId = () => selection()?.sessionId ?? null;
  const directory = () => props.effectiveSessionDirectory ?? selection()?.directory ?? undefined;
  const autoOpen = () => (props.autoOpenDraft ?? true) && !pinned();
  const draft = () => !pinned() && (props.draftOpen ?? false);
  const active = () => props.active ?? true;
  const currentKey = () => props.currentSessionKey ?? sessionId() ?? "";
  let gate = createTimelineRevealGate();
  let gateKey = currentKey();
  const search = signal<{ sessionId: string; request: number } | null>(null);
  const focused = signal(false);
  const areaHeight = signal<number | null>(null);
  let request = 0;
  const part = (name: string) => props.testID ? `${props.testID}-${name}` : undefined;
  const storedMaterializedDraft = select(useSessionUIStore, (state) => state.materializedDraftSessionId);
  const presentation = createComposerPresentation({
    draftOpen: draft,
    currentSessionId: sessionId,
    materializedDraftSessionId: () => pinned() ? null : props.materializedDraftSessionId !== undefined ? props.materializedDraftSessionId : storedMaterializedDraft(),
    expanded: () => !pinned() && (props.isExpandedInput ?? false),
    compactDraftLayout: () => (props.isMobile ?? false) || props.isVSCode === true || props.chatSurfaceMode === "mini-chat",
    clearMaterializedDraftSession: (id) => snapshot(useSessionUIStore).clearMaterializedDraftSession(id),
  });
  const attachComposerSlot = (node: ViewRef | null) => {
    if (node) presentation.slotRef(node);
    props.attachComposerSlot?.(node);
  };

  effect(() => {
    if (autoOpen() && !(props.liveSessionId ?? sessionId()) && !draft()) props.onAutoOpenDraft?.();
  });
  effect(() => {
    sessionId();
    search.set(null);
  });
  effect(() => {
    const id = sessionId();
    if (!id || !active() || !props.messageSearchEnabled || props.isVSCode || !focused()) return;
    return keymap.bind(props.searchShortcut ?? "mod+f", () => search.set({ sessionId: id, request: ++request }), {
      when: "always", overFocused: true,
    });
  });

  return () => {
    const id = sessionId();
    if (!id && !draft()) {
      return (
        <View testID={props.testID} class="h-full flex-col">
          {autoOpen() && !props.initError ? null : <ChatEmptyState initError={props.initError} />}
        </View>
      );
    }

    const path = directory();
    const sessionKey = currentKey();
    if (gateKey !== sessionKey) {
      gateKey = sessionKey;
      gate = createTimelineRevealGate();
    }
    const expanded = !pinned() && (props.isExpandedInput ?? false);
    const mobile = props.isMobile ?? false;
    const compact = mobile || props.isVSCode === true || props.chatSurfaceMode === "mini-chat";
    const draftExiting = props.draftPresentationExiting ?? presentation.draftPresentationExiting();
    const draftVisible = props.draftLayoutVisible ?? presentation.draftLayoutVisible();
    const floating = props.floatingComposer ?? presentation.floatingComposer();
    const working = props.sessionIsWorking ?? false;
    const status = props.sessionStatusType ?? "idle";
    const timeline = props.timeline;
    const messages = timeline?.renderedMessages ?? emptyMessages;
    const placeholder = resolveSessionPlaceholder({
      testID: props.testID,
      draftOpen: draft(), draftPresentationExiting: draftExiting, useCompactDraftLayout: compact,
      isDesktopExpandedInput: expanded, isSessionHydrating: props.isSessionHydrating ?? false,
      messageCount: messages.length, showsCachedRows: props.showsCachedRows ?? false, sessionIsWorking: working,
      spaceStopped: props.spaceStopped ?? false, effectiveSessionDirectory: path, loadStatus: props.loadStatus ?? "idle",
      authSessionExpired: props.authSessionExpired ?? false, retrySessionLoad: props.retrySessionLoad ?? noop,
      markReauthenticating: props.markReauthenticating,
    });
    const formsInChat = props.questionsInChat === true && !pinned() && placeholder === undefined && !expanded;
    const openSearch = search();
    const placement = props.workStatus;

    return (
      <View ref={props.attachColumnRoot} testID={props.testID} class="h-full min-h-0 flex-row" style={props.chatTypographyStyle}
        onLayout={({ bounds }) => areaHeight.set(bounds.size.height > 0 ? bounds.size.height : null)}>
        {props.quoteNavigation ? <ChatQuoteHighlightLayer {...props.quoteNavigation} sessionKey={sessionKey} /> : null}
        <View testID={part("surface")} class="relative h-full min-w-0 flex-1 flex-col"
          onFocusIn={() => focused.set(true)} onFocusOut={() => focused.set(false)}>
          <ReturnToParentButton sessionId={id} directory={path} hidden={pinned() && id === props.pinnedSession?.sessionId}
            openSession={props.openSession ?? noop} registerParentSessionBack={props.registerParentSessionBack} />
          {!pinned() && !draft() ? <LeadDigestRow sessionId={id} directory={path} /> : null}
          <ChatViewport {...props.viewportBindings} renderTimeline={props.renderTimeline} registerList={props.viewportBindings?.registerList ?? noop} captureOutgoingPosition={props.viewportBindings?.captureOutgoingPosition ?? noop} placeholder={placeholder} currentSessionId={id ?? ""} currentSessionKey={sessionKey}
            isDesktopExpandedInput={expanded} isMobile={mobile} formsInChat={formsInChat} tableExpansion={!pinned()}
            floatingComposer={floating} statusRowClearance={working ? props.composerOverlayHeight ?? 0 : 0}
            directory={path} renderedMessages={messages} isLoadingOlder={timeline?.isLoadingOlder ?? false}
            sessionIsWorking={working} streamingMessageId={props.streamingMessageId ?? null} activeStreamingPhase={props.activeStreamingPhase ?? null}
            retryOverlay={props.retryOverlay ?? null} revealGate={props.revealGate ?? gate}
            onIsAtEndChange={props.onIsAtEndChange ?? noop}
            onListMetricsChange={props.onListMetricsChange ?? noop}
            onTimelineDataChange={props.onTimelineDataChange ?? noop}
            scrollToBottom={props.resumeToLatestInstant ?? noop} onScrollbarDrag={props.onManualNavigation ?? noop}
            endPinningReleased={timeline?.userOwnsScroll ?? false} isProgrammaticFollowActive={timeline?.isProgrammaticFollowActive ?? false}
            showLoadOlderButton={timeline?.showLoadOlderButton ?? false} onLoadOlder={props.onLoadOlder ?? noop}
            onSelectTurn={props.onSelectTurn ?? noop} showPromptNavigator={timeline?.showPromptNavigator ?? false}
            canLoadEarlierPrompts={timeline?.canLoadEarlierPrompts ?? false} isLoadingOlderPrompts={timeline?.isLoadingOlder ?? false}
            onLoadEarlierPrompts={props.onLoadOlder ?? noop} />
          {id && openSearch?.sessionId === id && props.messageSearchEnabled ? (
            <View testID={part("search")} class="absolute end-3 top-2 z-20" style={{ pointerEvents: "box-none" }}>
              <ChatSearchBar sessionId={id} scrollNode={props.searchScrollNode ?? null} focusRequest={openSearch.request}
                onTakeViewport={props.takeViewport ?? noop} onClose={() => search.set(null)} />
            </View>
          ) : null}
          <ComposerSlot attachComposerSlot={attachComposerSlot} renderChatInput={props.renderChatInput} floatingComposer={floating} isDesktopExpandedInput={expanded}
            draftLayoutVisible={draftVisible} useCompactDraftLayout={compact} draftPresentationExiting={draftExiting}
            showRiders={!draftVisible && !expanded && messages.length > 0} showScrollToBottom={timeline?.showScrollToBottom ?? false}
            sessionIsWorking={working} onResumeToLatest={props.resumeToLatest ?? noop} userOwnsScroll={timeline?.userOwnsScroll ?? false}
            onStatusOverlayNode={props.onStatusOverlayNode}
            promptReadOnly={props.promptReadOnly ?? props.readOnly ?? false} messageSelectionActive={props.messageSelectionActive ?? false}
            currentSessionId={id} directory={path} isMobile={mobile} permissionCount={props.permissionCount ?? 0}
            spaceArchiveName={props.spaceArchiveName ?? null} sessionStatusType={status} active={active()} pinned={pinned()}
            scrollToBottomOnSend={props.scrollToBottomOnSend ?? noop} />
          {placement?.overlayMountable ? <WorkStatusPanel overlay visible={placement.showOverlay ?? false}
            sessionId={id} directory={placement.directory ?? null} repositoryEnabled={!placement.managed} availableHeight={() => areaHeight()} /> : null}
          <TimelineDialog open={props.timelineDialogOpen ?? false} onOpenChange={props.setTimelineDialogOpen ?? noop}
            onScrollToMessage={props.scrollToMessage} onScrollByTurnOffset={props.scrollByTurnOffset}
            onResumeToLatest={props.resumeToLatestInstant} canLoadEarlier={timeline?.canLoadEarlier}
            isLoadingEarlier={timeline?.isLoadingOlder} onLoadEarlier={props.onLoadOlder} />
        </View>
        {placement?.panelMountable ? placement.renderInHost?.(() => (
          <WorkStatusPanel visible={placement.showPanel ?? false} reserved={placement.reserved} besidePanel={placement.besidePanel}
            sessionId={id} directory={placement.directory ?? null} repositoryEnabled={!placement.managed} availableHeight={() => areaHeight()} />
        )) : null}
      </View>
    );
  };
}
