import React from "react";
import type { ListRef } from "nsh";

import type { Message, Part } from "@/lib/opencode/model";
import { keepCommandSubagentReports } from "@/lib/opencode/subagent-run";
import { dropReplyCommandRows } from "@/lib/opencode/reply-command";
import type { useSessionMessageLoader } from "@/sync/sync-context";
import type { MessageListHandle } from "@/components/chat/MessageList";
import type { ChatMessageEntry } from "@/components/chat/lib/turns/types";
import { buildTurnWindowModel, updateTurnWindowModelIncremental, type TurnWindowModel } from "@/components/chat/lib/turns/windowTurns";
// The timeline controller reads its scroll container and is hand work too: its port lives beside
// this one, under the same path as in packages/ui.
import { useChatTimelineController, type UseChatTimelineControllerResult } from "../hooks/useChatTimelineController";

const HISTORY_TRIM_DELAY_MS = 3000;

const turnModelCache = new WeakMap<ChatMessageEntry[], TurnWindowModel>();

type TimelineControllerArgs = Parameters<typeof useChatTimelineController>[0];

/**
 * React adds a passive `scroll` listener to `scrollNode` while it exists. NSH has no listeners on
 * a view: the transcript list passes `onHistoryScroll` as its `onScroll`, which reaches the
 * controller only while `scrollNode` is set, as React's listener does.
 */
export const useColumnHistory = ({
  active,
  currentSessionId,
  currentSessionKey,
  effectiveSessionDirectory,
  messageLoader,
  sessionMessages,
  historyMeta,
  sessionIsWorking,
  scrollRef,
  scrollNode,
  messageListRef,
  loadMoreMessages,
  goToBottom,
  onManualNavigation,
  isPinned,
  showScrollButton,
  nearContentStart,
  activeTurnChangeRef,
  loadHistoryUntilMessageRef,
  sessionStartTimes,
}: {
  active: boolean;
  currentSessionId: string | null;
  currentSessionKey: string | null;
  effectiveSessionDirectory: string | undefined;
  messageLoader: ReturnType<typeof useSessionMessageLoader>;
  /**
   * Stands for React's `useSessionStartTimes(effectiveSessionDirectory)` (`sync/sync-context.tsx`,
   * which reaches the sync layer's per-event modules). The host builds it from the native session
   * rows (`Data.sessions()`, each row's `created`) for the same directory.
   */
  sessionStartTimes: { get(sessionId: string): number | undefined };
  sessionMessages: Array<{ info: Message; parts: Part[] }>;
  historyMeta: TimelineControllerArgs["historyMeta"];
  sessionIsWorking: boolean;
  scrollRef: React.RefObject<ListRef | null>;
  scrollNode: ListRef | null;
  messageListRef: React.RefObject<MessageListHandle | null>;
  loadMoreMessages: TimelineControllerArgs["loadMoreMessages"];
  goToBottom: TimelineControllerArgs["goToBottom"];
  onManualNavigation: () => void;
  isPinned: boolean;
  showScrollButton: boolean;
  nearContentStart: boolean;
  activeTurnChangeRef: React.MutableRefObject<(turnId: string | null) => void>;
  loadHistoryUntilMessageRef: React.MutableRefObject<UseChatTimelineControllerResult["loadHistoryUntilMessage"]>;
}) => {
  const viewportMessages = React.useMemo(
    () => dropReplyCommandRows(keepCommandSubagentReports(sessionMessages, (childSessionID) => sessionStartTimes.get(childSessionID))),
    [sessionStartTimes, sessionMessages],
  );

  const previousTurnWindowModelRef = React.useRef<TurnWindowModel | null>(null);
  const previousMessagesRef = React.useRef<ChatMessageEntry[] | null>(null);
  const previousTurnWindowKeyRef = React.useRef<string | null>(null);
  const turnWindowModel = React.useMemo(() => {
    if (previousTurnWindowKeyRef.current !== currentSessionKey) {
      previousTurnWindowKeyRef.current = currentSessionKey;
      previousTurnWindowModelRef.current = null;
      previousMessagesRef.current = null;
    }
    const cached = turnModelCache.get(viewportMessages);
    if (cached) {
      previousTurnWindowModelRef.current = cached;
      previousMessagesRef.current = viewportMessages;
      return cached;
    }
    const next = updateTurnWindowModelIncremental(previousTurnWindowModelRef.current, previousMessagesRef.current, viewportMessages)
      ?? buildTurnWindowModel(viewportMessages);
    previousTurnWindowModelRef.current = next;
    previousMessagesRef.current = viewportMessages;
    if (viewportMessages.length > 0) turnModelCache.set(viewportMessages, next);
    return next;
  }, [viewportMessages, currentSessionKey]);

  const timelineController = useChatTimelineController({
    sessionId: currentSessionId,
    sessionKey: currentSessionKey,
    messages: viewportMessages,
    turnWindowModel,
    historyMeta,
    scrollRef,
    messageListRef,
    loadMoreMessages,
    goToBottom,
    releaseAutoFollow: onManualNavigation,
    isPinned,
    showScrollButton,
  });

  const newestTurnId = timelineController.turnIds[timelineController.turnIds.length - 1] ?? null;
  const isPinnedRef = React.useRef(isPinned);
  isPinnedRef.current = isPinned;
  React.useEffect(() => {
    if (!active || !currentSessionId || !effectiveSessionDirectory) return;
    const timer = setTimeout(() => {
      if (!isPinnedRef.current) return;
      messageLoader.trimHistory({ directory: effectiveSessionDirectory, sessionID: currentSessionId });
    }, HISTORY_TRIM_DELAY_MS);
    return () => clearTimeout(timer);
  }, [active, currentSessionId, effectiveSessionDirectory, messageLoader, sessionIsWorking, newestTurnId]);
  React.useEffect(() => {
    if (isPinned || !currentSessionId || !effectiveSessionDirectory) return;
    return messageLoader.retainSessionHistory({ directory: effectiveSessionDirectory, sessionID: currentSessionId }, "browsing");
  }, [currentSessionId, effectiveSessionDirectory, isPinned, messageLoader]);

  const handleHistoryScroll = timelineController.handleHistoryScroll;
  const onHistoryScroll = React.useCallback(() => {
    if (!scrollNode) return;
    handleHistoryScroll();
  }, [handleHistoryScroll, scrollNode]);

  const resumeToLatestInstant = React.useCallback(() => {
    goToBottom("instant", { takeViewport: true });
  }, [goToBottom]);

  const showLoadOlderButton = timelineController.historySignals.canLoadEarlier && nearContentStart;
  const timelineLoadEarlier = timelineController.loadEarlier;
  const handleLoadOlderClick = React.useCallback(() => {
    onManualNavigation();
    void timelineLoadEarlier({ userInitiated: true });
  }, [onManualNavigation, timelineLoadEarlier]);

  React.useEffect(() => {
    activeTurnChangeRef.current = timelineController.handleActiveTurnChange;
  }, [activeTurnChangeRef, timelineController.handleActiveTurnChange]);
  const controllerLoadHistoryUntilMessage = timelineController.loadHistoryUntilMessage;
  loadHistoryUntilMessageRef.current = async (messageId, options) => {
    const release = currentSessionId && effectiveSessionDirectory
      ? messageLoader.retainSessionHistory({ directory: effectiveSessionDirectory, sessionID: currentSessionId }, "browsing")
      : null;
    try {
      return await controllerLoadHistoryUntilMessage(messageId, options);
    } finally {
      release?.();
    }
  };

  return {
    timelineController,
    controllerLoadHistoryUntilMessage,
    resumeToLatestInstant,
    showLoadOlderButton,
    handleLoadOlderClick,
    onHistoryScroll,
  };
};
