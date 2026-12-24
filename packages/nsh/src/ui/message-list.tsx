import { cleanup, computed, effect, List, signal, untracked, View } from "nsh";
import type { Bounds, JSX, ListRef, ScrollEvent } from "nsh";

import type { MessageViewportAnchor, ViewportAnchorAlignment } from "@/components/chat/lib/scroll/messageViewportAnchor";
import { applyRetryOverlay } from "@/components/chat/lib/turns/applyRetryOverlay";
import { projectTurnRecords } from "@/components/chat/lib/turns/projectTurnRecords";
import { buildHistoryEntries } from "@/components/chat/lib/turns/timelineEntries";
import type { ChatMessageEntry, TurnGroupingContext, TurnProjectionResult } from "@/components/chat/lib/turns/types";
import type { StreamPhase } from "@/components/chat/message/types";
import { messageRowInputs, turnMessageState } from "@/components/chat/timeline/turnMessageRows";
import type { ListMetrics, MessageListHandle, RetryOverlay } from "@/components/chat/timeline/types";
import type { TimelineRevealGate } from "@/components/chat/timelineRevealGate";
import type { TimelineListHandle } from "@/hooks/useChatTimelineScroll";
import { isOperatorChildSession } from "@/lib/sessionOperatorChild";
import { useGlobalSessionsStore } from "@/stores/useGlobalSessionsStore";
import { useUIStore } from "@/stores/useUIStore";

import { select } from "../state/bind";
import ChatMessage from "./chat-message";
import type { ChatMessageProps } from "./chat-message";
import { FadeInDisabledProvider } from "./fade-in-on-reveal";
import type { ScrollTargetBindings } from "./overlay-scrollbar/overlay-scrollbar";
import { PendingWorkflowApprovals } from "./pending-workflow-approvals";
import type { PendingWorkflowApprovalsProps } from "./pending-workflow-approvals";
import { unreadReplyStart } from "./unread-reply-start";

export type { MessageListHandle, TimelineListHandle };

const AT_END_BAND_PX = 40;
const ESTIMATED_ROW_SIZE = 120;
const MESSAGE_JUMP_GAP_PX = 50;

type Position = { index: number; offset: number };
type UnreadReply = Omit<MessageViewportAnchor, "offsetTop">;

export type MessageListNative = {
  rowLayout?: (list: ListRef, index: number) => { offset: number; size: number } | null;
};

export type MessageListScrollContainerProps = Partial<ScrollTargetBindings> & { focusable?: boolean; class?: string };

export type MessageListProps = {
  sessionKey: string;
  messages: ChatMessageEntry[];
  sessionIsWorking?: boolean;
  activeStreamingMessageId?: string | null;
  activeStreamingPhase?: StreamPhase | null;
  retryOverlay?: RetryOverlay | null;
  isLoadingOlder: boolean;
  scrollToBottom?: () => void;
  directory?: string;
  registerList?: (list: TimelineListHandle | null) => void;
  endPinningReleased?: boolean;
  onIsAtEndChange?: (isAtEnd: boolean) => void;
  onListMetricsChange?: (metrics: ListMetrics) => void;
  onTimelineDataChange?: () => void;
  listHeader?: JSX.Element;
  listFooter?: JSX.Element;
  scrollContainerProps?: MessageListScrollContainerProps;
  stickyUserHeader?: boolean;
  tableExpansion?: boolean;
  revealGate?: TimelineRevealGate;
  ref?: (handle: MessageListHandle | null) => void;
  key?: string;
  testID?: string;
  baseDisplayMessages?: ChatMessageEntry[];
  turnGrouping?: ReadonlyMap<string, TurnGroupingContext>;
  unreadReply?: UnreadReply | null;
  shouldAnimateUserMessage?: (messageId: string) => boolean;
  onUserAnimationConsumed?: (messageId: string) => void;
  approvals?: Partial<PendingWorkflowApprovalsProps>;
  messageProps?: Partial<ChatMessageProps>;
  selectionMenu?: JSX.Element;
  native?: MessageListNative;
};

const NO_IDS: readonly string[] = [];

const activeTurnStart = (messages: readonly ChatMessageEntry[]): number => {
  for (let index = messages.length - 1; index >= 0; index -= 1) {
    if (messages[index].info.role === "user") return index;
  }
  return 0;
};

export function MessageList(props: MessageListProps) {
  const stickySetting = select(useUIStore, (state) => state.stickyUserHeader);
  const sticky = () => props.stickyUserHeader ?? stickySetting();
  const promptsAreOwn = select(useGlobalSessionsStore, (state) => isOperatorChildSession(state.entityById.get(props.sessionKey)));
  const showTurnChangedFiles = select(useUIStore, (state) => state.showTurnChangedFiles);
  const reviewTransferDirection = select(useGlobalSessionsStore, (state) => state.reviewTransferBySessionId.get(props.sessionKey) ?? null);

  const base = computed(() => props.baseDisplayMessages ?? props.messages);
  const display = computed(() => applyRetryOverlay(base(), props.retryOverlay?.sessionId === props.sessionKey ? props.retryOverlay : null));
  const indexById = computed(() => new Map(display().map((entry, index) => [entry.info.id, index] as const)));
  const stickyIndices = computed(() => (sticky() ? display().flatMap((entry, index) => (entry.info.role === "user" ? [index] : [])) : []));
  const liveStart = computed(() => (props.sessionIsWorking ? activeTurnStart(display()) : display().length));
  const liveMessageIds = computed(() => {
    if (!props.sessionIsWorking) return NO_IDS;
    return display().slice(liveStart()).flatMap((entry) => (entry.info.role === "assistant" ? [entry.info.id] : []));
  });

  let projection: TurnProjectionResult | null = null;
  const turnGrouping = computed(() => {
    if (props.turnGrouping) return props.turnGrouping;
    projection = projectTurnRecords(display(), { previousProjection: projection, showTurnChangedFiles: showTurnChangedFiles(), mergeHiddenUserTurns: true });
    const entries = buildHistoryEntries({
      staticTurns: projection.turns, lastTurnId: projection.lastTurnId, turnsWithLaterAssistant: new Set(), messages: display(),
      ungroupedMessageIds: projection.ungroupedMessageIds, hasStreamingTurn: false, trailingEntryFirstMessage: undefined, sessionPromptsAreOwn: promptsAreOwn(),
    }, []);
    const groups = new Map<string, TurnGroupingContext>();
    for (const entry of entries) {
      if (entry.kind !== "turn") continue;
      const { turn, isLastTurn, footerMovesOn } = entry;
      const state = turnMessageState(turn, isLastTurn ? props.activeStreamingMessageId : null);
      for (const message of turn.assistantMessages) {
        const { turnGroupingContext } = messageRowInputs(turn, state, message, { isLastTurn, footerMovesOn, sessionIsWorking: props.sessionIsWorking === true });
        if (turnGroupingContext) groups.set(message.info.id, turnGroupingContext);
      }
    }
    return groups;
  });

  let list: ListRef | null = null;
  let position: Position | null = null;
  let scroll = { offset: 0, viewport: 0, content: 0 };
  let atEnd: boolean | null = null;
  const releasedAhead = signal(false);
  const pinned = () => !(props.endPinningReleased || releasedAhead());
  const headerSize = signal(0);
  const footerSize = signal(0);

  effect(() => {
    void props.endPinningReleased;
    releasedAhead.set(false);
  });

  effect(() => {
    const metrics = { headerSize: headerSize(), footerSize: footerSize() };
    untracked(() => props.onListMetricsChange?.(metrics));
  });

  effect(() => {
    display();
    untracked(() => props.onTimelineDataChange?.());
  });

  const measure = () => {
    void list?.measureScrollPosition().then((next) => {
      position = next;
    });
  };

  const onScroll = (event: ScrollEvent) => {
    scroll = { offset: event.offset.y, viewport: event.size.height, content: event.contentSize.height };
    measure();
    const next = event.contentSize.height - event.offset.y - event.size.height <= AT_END_BAND_PX;
    if (next !== atEnd) {
      atEnd = next;
      props.onIsAtEndChange?.(next);
    }
    props.scrollContainerProps?.onScroll?.(event);
  };

  const scrollToRow = (index: number, viewOffset = 0) => {
    if (!list || index < 0 || index >= display().length) return false;
    list.scrollToIndex({ index, animated: false, viewPosition: 0, viewOffset });
    return true;
  };

  const anchorIndex = (anchor: { messageId: string }) => indexById().get(anchor.messageId);

  const alignViewportAnchor = (anchor: MessageViewportAnchor): ViewportAnchorAlignment => {
    const index = anchorIndex(anchor);
    if (index === undefined || !list) return "missing";
    if (position && position.index === index && Math.abs(-position.offset - anchor.offsetTop) <= 0.5) return "aligned";
    return scrollToRow(index, anchor.offsetTop) ? "moved" : "missing";
  };

  const handle: MessageListHandle = {
    scrollToTurnId: (turnId) => {
      const index = indexById().get(turnId);
      return index === undefined ? false : scrollToRow(index);
    },
    scrollToMessageId: (messageId) => {
      const index = indexById().get(messageId);
      return index === undefined ? false : scrollToRow(index, MESSAGE_JUMP_GAP_PX);
    },
    captureViewportAnchor: () => {
      const entry = position ? display()[position.index] : undefined;
      return entry && position ? { messageId: entry.info.id, offsetTop: -position.offset } : null;
    },
    restoreViewportAnchor: (anchor) => alignViewportAnchor(anchor) !== "missing",
    alignViewportAnchor,
    unreadReplyStart: () => unreadReplyStart(props.unreadReply, anchorIndex),
    hasMessageRow: (messageId) => indexById().has(messageId),
    holdViewportAnchor: (anchor) => {
      alignViewportAnchor(anchor);
    },
    isHistoryVirtualized: () => true,
    scrollToBottom: () => list?.scrollToEnd({ animated: false }),
  };

  const timelineList: TimelineListHandle = {
    getState: () => ({
      data: display(),
      scroll: scroll.offset,
      scrollLength: scroll.viewport,
      contentLength: scroll.content,
      positionAtIndex: (index) => (list ? props.native?.rowLayout?.(list, index)?.offset : undefined),
      sizeAtIndex: (index) => (list ? props.native?.rowLayout?.(list, index)?.size : undefined),
    }),
    getScrollableNode: () => null,
    rows: () => display(),
    resumeEnd: () => releasedAhead.set(false),
    releaseEnd: () => {
      if (!pinned()) return;
      releasedAhead.set(true);
      measure();
    },
    scrollToEnd: (options) => list?.scrollToEnd({ animated: options?.animated === true }),
    scrollToOffset: ({ offset, animated }) => list?.scrollToOffset({ offset, animated: animated === true }),
    scrollToIndex: ({ index, animated, viewPosition, viewOffset }) => list?.scrollToIndex({ index, animated: animated === true, viewPosition, viewOffset }),
  };

  const bind = (node: ListRef) => {
    list = node;
    props.scrollContainerProps?.ref?.(Object.assign(node, { zoomTo: () => undefined }));
    untracked(() => {
      props.registerList?.(timelineList);
      props.ref?.(handle);
    });
  };

  cleanup(() => {
    list = null;
    props.registerList?.(null);
    props.ref?.(null);
  });

  const id = (part: string) => (props.testID ? `${props.testID}-${part}` : undefined);
  const isUser = (entry: ChatMessageEntry) => entry.info.role === "user";

  return (
    <FadeInDisabledProvider disabled>
      <View class={`relative min-h-0 flex-1 ${props.scrollContainerProps?.class ?? ""}`}>
        <List
          testID={props.testID}
          ref={bind}
          each={display()}
          keyExtractor={(entry: ChatMessageEntry) => entry.info.id}
          stickyHeaderIndices={stickyIndices()}
          estimatedItemSize={ESTIMATED_ROW_SIZE}
          initialScrollAtEnd
          maintainVisibleContentPosition={{ autoscrollToBottomThreshold: pinned() ? AT_END_BAND_PX : undefined }}
          scrollbar={props.scrollContainerProps?.scrollbar}
          focusable={props.scrollContainerProps?.focusable}
          onScroll={onScroll}
          onScrollDragStart={() => props.scrollContainerProps?.onScrollDragStart?.()}
          onWheel={() => props.scrollContainerProps?.onWheel?.()}
          onLayout={(event: { bounds: Bounds }) => props.scrollContainerProps?.onLayout?.(event)}
          class="flex-1"
          header={() => (
            <View testID={id("header")} onLayout={({ bounds }) => headerSize.set(bounds.size.height)}>
              {props.listHeader}
            </View>
          )}
          footer={() => (
            <View testID={id("footer")} onLayout={({ bounds }) => footerSize.set(bounds.size.height)}>
              <PendingWorkflowApprovals
                {...props.approvals}
                sessionId={props.sessionKey}
                messages={base()}
                liveMessageIds={liveMessageIds()}
                directory={props.directory}
              />
              {props.listFooter}
            </View>
          )}
        >
          {(entry: () => ChatMessageEntry, index: () => number) => (
            <View testID={id(`row-${entry().info.id}`)} class="w-full">
              <ChatMessage
                {...props.messageProps}
                testID={id(`message-${entry().info.id}`)}
                message={entry()}
                nextMessage={display()[index() + 1]}
                scrollToBottom={props.scrollToBottom}
                turnGroupingContext={turnGrouping().get(entry().info.id)}
                isInActiveTurn={index() >= liveStart()}
                activeStreamingPhase={entry().info.id === props.activeStreamingMessageId ? props.activeStreamingPhase ?? null : null}
                animateUserOnMount={isUser(entry()) && props.shouldAnimateUserMessage?.(entry().info.id) === true}
                onUserAnimationConsumed={props.onUserAnimationConsumed}
                reviewTransferDirection={reviewTransferDirection()}
                stickyTurnHeader={sticky() && isUser(entry())}
              />
            </View>
          )}
        </List>
        {props.selectionMenu}
      </View>
    </FadeInDisabledProvider>
  );
}

export default MessageList;
