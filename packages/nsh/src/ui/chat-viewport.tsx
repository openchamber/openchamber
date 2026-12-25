import { computed, effect, signal, untracked, View, windowSize } from "nsh";
import type { JSX, ScrollRef, ViewRef } from "nsh";

import { FLOATING_COMPOSER_DEFAULT_TAIL_INSET_PX } from "@/components/chat/composer/state/composerTailInset";
import type { StreamPhase } from "@/components/chat/message/types";
import type { RetryOverlay } from "@/components/chat/timeline/types";
import type { TimelineRevealGate } from "@/components/chat/timelineRevealGate";
import type { Message, Part } from "@/lib/opencode/model";

import { ChatHistoryHeader } from "./chat-history-header";
import { ChatScrollFadeEnd } from "./chat-scroll-fade-end";
import { ChatScrollFadeTop } from "./chat-scroll-fade-top";
import { KeepAlive, KeepAliveVisible } from "./keep-alive/keep-alive";
import type { KeepAliveRetentionProps } from "./keep-alive/keep-alive";
import MessageList from "./message-list";
import type { MessageListHandle, TimelineListHandle } from "./message-list";
import { OverlayScroll } from "./overlay-scrollbar/overlay-scrollbar";
import { PromptNavigatorRail } from "./prompt-navigator-rail";
import { SessionErrorNotice } from "./session-error-notice";
import { SessionRecapNote } from "./session-recap-spacer";
import { TranscriptForms } from "./transcript-forms";
import { chatColumnWidth, columnMaxWidth } from "./chat-column-width";

type SessionMessageRecord = { info: Message; parts: Part[] };
type ScrollMetrics = { readonly headerSize: number; readonly footerSize: number };
export type PromptRail = { promptTurnIds: string[]; promptPreviewsByTurnId: Map<string, Part[]>; railActiveTurnId: string | null };
const NO_RAIL: PromptRail = { promptTurnIds: [], promptPreviewsByTurnId: new Map(), railActiveTurnId: null };
type ComposerInsets = { height: number; tail: number; floatingReserve: number; floatingClearance: number; recapOccluded?: boolean };

export type ChatViewportProps = {
  placeholder?: JSX.Element;
  currentSessionId: string;
  currentSessionKey: string;
  isDesktopExpandedInput: boolean;
  isMobile: boolean;
  formsInChat: boolean;
  tableExpansion: boolean;
  floatingComposer: boolean;
  statusRowClearance: number;
  directory?: string;
  scrollRef?: (scroll: ScrollRef | null) => void;
  messageListRef?: (list: MessageListHandle | null) => void;
  registerList: (list: TimelineListHandle | null, sessionKey?: string) => void;
  captureOutgoingPosition: () => void;
  onIsAtEndChange: (isAtEnd: boolean) => void;
  onListMetricsChange: (metrics: ScrollMetrics) => void;
  onTimelineDataChange: () => void;
  renderedMessages: SessionMessageRecord[];
  isLoadingOlder: boolean;
  sessionIsWorking: boolean;
  streamingMessageId: string | null;
  activeStreamingPhase: StreamPhase | null;
  retryOverlay: RetryOverlay | null;
  scrollToBottom: () => void;
  onScrollbarDrag: () => void;
  endPinningReleased: boolean;
  revealGate: TimelineRevealGate;
  isProgrammaticFollowActive: boolean;
  showLoadOlderButton: boolean;
  onLoadOlder: () => void;
  onSelectTurn: (turnId: string) => void;
  showPromptNavigator: boolean;
  canLoadEarlierPrompts: boolean;
  isLoadingOlderPrompts: boolean;
  onLoadEarlierPrompts: () => void;
  runtimeKey?: string;
  desktop?: boolean;
  mobileSurface?: boolean;
  retainTimeline?: (sessionId: string) => boolean;
  timelineRevealed?: boolean;
  onTimelineRoot?: (node: ViewRef) => void;
  composerInsets?: ComposerInsets;
  messageSelecting?: boolean;
  promptRail?: PromptRail;
  promptRailProps?: Partial<Parameters<typeof PromptNavigatorRail>[0]>;
  recap?: Partial<Parameters<typeof SessionRecapNote>[0]>;
  errorNotice?: Partial<Parameters<typeof SessionErrorNotice>[0]>;
  transcriptForms?: Partial<Parameters<typeof TranscriptForms>[0]>;
  renderTimeline?: (slot: TimelineSlot) => JSX.Element;
  testID?: string;
};

export type TimelineSlot = {
  sessionId: string;
  sessionKey: string;
  directory?: string;
  listHeader: JSX.Element;
  listFooter: JSX.Element;
  scrollContainerProps: Parameters<NonNullable<Parameters<typeof OverlayScroll>[0]["renderTarget"]>>[0] & { focusable: boolean };
};

function RetainedTranscript(props: KeepAliveRetentionProps & { retain?: ChatViewportProps["retainTimeline"] }) {
  const wanted = () => props.visible() || props.retain?.(props.entryKey) === true;
  effect(() => {
    if (!wanted()) untracked(() => props.evict(props.entryKey));
  });
  return () => wanted() ? props.children() : null;
}

const FLOATING_COMPOSER_GAP_PX = 80;

function TranscriptEntry(props: { owner: ChatViewportProps; cacheKey: string; onOffset: (offset: number) => void }) {
  const snapshot = signal({ ...props.owner });
  const shown = KeepAliveVisible();
  const localScroll = signal<ScrollRef | null>(null);
  const localList = signal<MessageListHandle | null>(null);
  effect(() => {
    if (props.owner.currentSessionId === props.cacheKey) snapshot.set({ ...props.owner });
  });
  const id = (part: string) => snapshot().testID ? `${snapshot().testID}-${part}` : undefined;
  const tail = () => {
    const { composerInsets, floatingComposer, sessionIsWorking, isMobile } = snapshot();
    if (!floatingComposer) return isMobile ? 40 : windowSize().height * 0.1;
    const rest = composerInsets?.tail ?? FLOATING_COMPOSER_DEFAULT_TAIL_INSET_PX;
    const inset = sessionIsWorking ? Math.max(rest, (composerInsets?.height ?? 0) + FLOATING_COMPOSER_GAP_PX) : rest;
    return inset + (composerInsets?.floatingReserve ?? 0);
  };
  const active = () => shown() && props.owner.currentSessionId === props.cacheKey;
  effect(() => {
    if (!active()) return;
    const scroll = localScroll();
    const list = localList();
    const { scrollRef, messageListRef } = untracked(snapshot);
    if (scroll) scrollRef?.(scroll);
    if (list) messageListRef?.(list);
  });
  const header = () => (
    <ChatHistoryHeader
      testID={id("history-header")}
      buttonTestID={id("load-older")}
      shown={snapshot().showLoadOlderButton}
      loading={snapshot().isLoadingOlder}
      onLoadOlder={snapshot().onLoadOlder}
    />
  );
  const footer = () => {
    const { currentSessionId: sessionId, directory, isMobile, floatingComposer, formsInChat, composerInsets } = snapshot();
    return (
      <>
        <SessionErrorNotice {...snapshot().errorNotice} sessionId={sessionId} directory={directory} />
        {formsInChat && sessionId ? <TranscriptForms {...snapshot().transcriptForms} sessionId={sessionId} directory={directory} testID={id("forms")} /> : null}
        <View testID={id("tail")} class="relative shrink-0" style={{ height: tail() }}>
          {floatingComposer && sessionId ? (
            <View
              class={`absolute inset-x-0 top-0 items-center transition-opacity duration-300 ${composerInsets?.recapOccluded ? "opacity-0" : snapshot().messageSelecting ? "opacity-40" : ""}`}
              style={{ pointerEvents: "none" }}
            >
              <View class="w-full px-3" style={{ maxWidth: columnMaxWidth(chatColumnWidth()) }}>
                <SessionRecapNote {...snapshot().recap} sessionId={sessionId} directory={directory} isMobile={isMobile} />
              </View>
            </View>
          ) : null}
        </View>
      </>
    );
  };
  return (
    <Each of={[snapshot().currentSessionKey]}>
      {(sessionKey: () => string) => (
        <OverlayScroll
          class="min-h-0 flex-1"
          suppressVisibility={!active() || snapshot().isProgrammaticFollowActive}
          userIntentOnly
          thumbTestID={id("scroll-thumb")}
          onThumbDragStart={() => { if (active()) snapshot().onScrollbarDrag(); }}
          onScroll={({ y }) => { if (active()) props.onOffset(y); }}
          ref={localScroll.set}
          renderTarget={(bindings) => snapshot().renderTimeline ? snapshot().renderTimeline?.({
            sessionId: snapshot().currentSessionId,
            sessionKey: sessionKey(),
            directory: snapshot().directory,
            listHeader: header,
            listFooter: footer,
            scrollContainerProps: { ...bindings, focusable: true },
          }) : (
            <MessageList
              testID={id("messages")}
              ref={localList.set}
              sessionKey={snapshot().currentSessionId}
              messages={snapshot().renderedMessages}
              sessionIsWorking={snapshot().sessionIsWorking}
              activeStreamingMessageId={snapshot().streamingMessageId}
              activeStreamingPhase={snapshot().activeStreamingPhase}
              retryOverlay={snapshot().retryOverlay}
              isLoadingOlder={snapshot().isLoadingOlder}
              scrollToBottom={snapshot().scrollToBottom}
              endPinningReleased={snapshot().endPinningReleased}
              directory={snapshot().directory}
              tableExpansion={snapshot().tableExpansion}
              revealGate={snapshot().revealGate}
              registerList={(list: TimelineListHandle | null) => snapshot().registerList(list, sessionKey())}
              onIsAtEndChange={(atEnd: boolean) => { if (active()) snapshot().onIsAtEndChange(atEnd); }}
              onListMetricsChange={(metrics: ScrollMetrics) => { if (active()) snapshot().onListMetricsChange(metrics); }}
              onTimelineDataChange={() => { if (active()) snapshot().onTimelineDataChange(); }}
              listHeader={header}
              listFooter={footer}
              scrollContainerProps={{ ...bindings, focusable: true }}
            />
          )}
        />
      )}
    </Each>
  );
}

export function ChatViewport(props: ChatViewportProps) {
  const scrolled = signal(false);
  const visible = () => props.placeholder === undefined && !(props.desktop && props.isDesktopExpandedInput);
  const id = (part: string) => props.testID ? `${props.testID}-${part}` : undefined;
  const margin = () => (props.composerInsets?.height ?? 0) + (props.composerInsets?.floatingClearance ?? 0);
  return (
    <View testID={props.testID} class="relative min-h-0 flex-1">
      {props.placeholder}
      <View
        testID={id("timeline")}
        ref={props.onTimelineRoot}
        accessibilityElementsHidden={props.isDesktopExpandedInput}
        class={`relative min-h-0 ${props.isDesktopExpandedInput ? "absolute inset-0 opacity-0 pointer-events-none" : "flex-1"} ${props.placeholder === undefined ? "" : "hidden"} ${props.timelineRevealed === false ? "opacity-0" : ""}`}
      >
        <View class="absolute inset-0">
          <Each of={[props.runtimeKey ?? "local"]}>
            {() => (
              <KeepAlive
                cacheKey={visible() ? props.currentSessionId : null}
                capacity={props.mobileSurface ?? props.isMobile ? 1 : 4}
                onBeforeHide={() => {
                  scrolled.set(false);
                  props.captureOutgoingPosition();
                  props.scrollRef?.(null);
                  props.messageListRef?.(null);
                }}
                retention={props.desktop ? (entry) => <RetainedTranscript {...entry} retain={props.retainTimeline} /> : undefined}
              >
                {(cacheKey) => <TranscriptEntry owner={props} cacheKey={cacheKey} onOffset={(offset) => scrolled.set(offset > 1)} />}
              </KeepAlive>
            )}
          </Each>
          {() => scrolled() ? (
            <ChatScrollFadeTop testID={id("fade-top")} />
          ) : null}
          <ChatScrollFadeEnd
            testID={id("fade-end")}
            composerInset={margin()}
            liveTail={props.sessionIsWorking && props.isProgrammaticFollowActive}
            statusRowClearance={props.statusRowClearance}
          />
          <PromptRailSlot
            testID={id("navigator")}
            shown={visible() && props.showPromptNavigator}
            rail={props.promptRail}
            railProps={props.promptRailProps}
            sessionId={props.currentSessionId}
            directory={props.directory}
            onSelectTurn={props.onSelectTurn}
            canLoadEarlier={props.canLoadEarlierPrompts}
            isLoadingOlder={props.isLoadingOlderPrompts}
            onLoadEarlier={props.onLoadEarlierPrompts}
          />
        </View>
      </View>
    </View>
  );
}

/** React ChatViewport's rail: drawn over the transcript once the session has three prompts. */
export function PromptRailSlot(props: {
  shown: boolean;
  rail: PromptRail | undefined;
  railProps?: Partial<Parameters<typeof PromptNavigatorRail>[0]>;
  sessionId: string;
  directory?: string;
  onSelectTurn: (turnId: string) => void;
  canLoadEarlier: boolean;
  isLoadingOlder: boolean;
  onLoadEarlier: () => void;
  testID?: string;
}) {
  // Only whether it shows remounts the rail: new prompts or a new active turn reach it as props,
  // so an open panel stays open while the transcript scrolls under it.
  const shown = computed(() => props.shown && (props.rail?.promptTurnIds.length ?? 0) >= 3);
  const rail = () => props.rail ?? NO_RAIL;
  return () => {
    return shown() ? (
      <PromptNavigatorRail
        {...props.railProps}
        testID={props.testID}
        sessionId={props.sessionId}
        directory={props.directory}
        turnIds={rail().promptTurnIds}
        previewsByTurnId={rail().promptPreviewsByTurnId}
        activeTurnId={rail().railActiveTurnId}
        onSelectTurn={props.onSelectTurn}
        canLoadEarlier={props.canLoadEarlier}
        isLoadingOlder={props.isLoadingOlder}
        onLoadEarlier={props.onLoadEarlier}
      />
    ) : null;
  };
}
