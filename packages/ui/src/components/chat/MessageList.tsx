import React from 'react';

import { useUIStore } from '@/stores/useUIStore';
import { FadeInDisabledProvider } from './message/FadeInOnReveal';
import { streamPerfCount, streamPerfMark } from '@/stores/utils/streamDebug';
import type { StreamPhase } from './message/types';
import { useGlobalSessionsStore } from '@/stores/useGlobalSessionsStore';
import type { ChatMessageEntry } from './lib/turns/types';
import { LiveTailSource } from './timeline/LiveTailSource';
import { createLiveTailStore } from './timeline/liveTailStore';
import { RowsSnapshot } from './timeline/RowsSnapshot';
import { useStableEvent } from './timeline/useStableEvent';
import { useTurnExpansion } from './timeline/useTurnExpansion';
import { useDisplayMessages } from './timeline/useDisplayMessages';
import { useTimelineRows } from './timeline/useTimelineRows';
import { useApprovalFooter } from './timeline/useApprovalFooter';
import { useUserSendAnimation } from './timeline/useUserSendAnimation';
import { useTimelineRowIndexes } from './timeline/useTimelineRowIndexes';
import { useFoldMotion } from '@/hooks/useFoldMotion';
import { useScrollHoverPause } from '@/hooks/useScrollHoverPause';
import { useUnattendedTitles } from '@/hooks/useUnattendedTitles';
import { findUnreadReplyRow } from './lib/turns/unreadReply';
import { toggleFromShown } from './lib/turns/stepExpansion';
import { useMessageListHandle } from './timeline/useMessageListHandle';
import { useTranscriptList } from '@/hooks/useTranscriptList';
import { useHiddenRows, type HiddenRowsReport } from '@/hooks/useHiddenRows';
import { useTranscriptTail } from '@/hooks/useTranscriptTail';
import { DelegatedTooltip } from '@/components/ui/row-tooltip';
import { IslandHost } from './engine/native/IslandHost';
import { SubagentHistoryContext } from './message/parts/toolRow/subagentChildSession';
import { projectSubagentHistory, type SubagentHistory } from '@/lib/opencode/subagent-run';
import { TranscriptSelectionMenu } from './engine/native/TranscriptSelectionMenu';
import { IslandHub } from './engine/native/islandHub';
import { useNativeContext } from './engine/native/useNativeContext';
import type { TimelineListHandle } from '@/hooks/useChatTimelineScroll';
import type { RowsMotionIntent } from './engine/rowMotion';
import type {
    ListMetrics,
    MessageListHandle,
    RetryOverlay,
    TimelineScrollContainerProps,
} from './timeline/types';

export type { MessageListHandle } from './timeline/types';

interface MessageListProps {
    sessionKey: string;
    messages: ChatMessageEntry[];
    subagentHistory?: SubagentHistory;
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
    onHiddenRows?: HiddenRowsReport;
    catchesUpOnPress?: boolean;
    listHeader?: React.ReactNode;
    listFooter?: React.ReactNode;
    scrollContainerProps?: TimelineScrollContainerProps;
    stickyUserHeader?: boolean;
}

const MessageList = React.forwardRef<MessageListHandle, MessageListProps>(({
    sessionKey,
    messages: sourceMessages,
    subagentHistory,
    sessionIsWorking = false,
    activeStreamingMessageId = null,
    activeStreamingPhase = null,
    retryOverlay = null,
    scrollToBottom,
    directory,
    registerList,
    endPinningReleased = false,
    onIsAtEndChange,
    onListMetricsChange,
    onTimelineDataChange,
    onHiddenRows,
    catchesUpOnPress = false,
    listHeader,
    listFooter,
    scrollContainerProps,
    stickyUserHeader: stickyUserHeaderProp,
}, ref) => {
    streamPerfMark('react.message_list_render');
    streamPerfCount('ui.message_list.render');
    const showTurnChangedFiles = useUIStore((state) => state.showTurnChangedFiles);
    const showReasoningTraces = useUIStore((state) => state.showReasoningTraces);
    const collapsibleThinkingBlocks = useUIStore((state) => state.collapsibleThinkingBlocks);
    const stickyUserHeaderSetting = useUIStore((state) => state.stickyUserHeader);
    const stickyUserHeader = stickyUserHeaderProp ?? stickyUserHeaderSetting;
    const reviewTransferDirection = useGlobalSessionsStore((state) => {
        return state.reviewTransferBySessionId.get(sessionKey) ?? null;
    });
    const stableScrollToBottom = useStableEvent(() => {
        scrollToBottom?.();
    });

    const { turnExpansion, toggleTurnActivity, expandTurnActivity } = useTurnExpansion();
    const { messages, reports } = React.useMemo(() => subagentHistory
        ? { messages: sourceMessages, reports: subagentHistory }
        : projectSubagentHistory(sourceMessages), [sourceMessages, subagentHistory]);
    const { baseDisplayMessages, displayMessages } = useDisplayMessages(
        messages,
        sessionKey,
        directory,
        retryOverlay,
    );
    const { allEntries, trailingStreamingEntry, rows, stickyRowIndices, unreadSince, expandedTurns } = useTimelineRows(sessionKey, displayMessages, {
        showTurnChangedFiles,
        showReasoningTraces,
        stickyUserHeader,
        sessionIsWorking,
        directory,
        turnExpansion,
    });
    const footerWithApprovals = useApprovalFooter(sessionKey, directory, baseDisplayMessages, trailingStreamingEntry, listFooter);

    const [liveTail] = React.useState(createLiveTailStore);
    const listRef = React.useRef<TimelineListHandle | null>(null);
    const motionRef = React.useRef<((intent: RowsMotionIntent) => void) | null>(null);
    const { shouldAnimateUserMessage, onUserAnimationConsumed } = useUserSendAnimation(sessionKey, messages);

    const indexes = useTimelineRowIndexes(rows, allEntries);
    const expandedTurnsRef = React.useRef(expandedTurns);
    expandedTurnsRef.current = expandedTurns;
    const handle = useMessageListHandle(ref, {
        sessionKey,
        listRef,
        rows,
        indexes,
        expandTurnActivity: React.useCallback((key: string) => expandedTurnsRef.current.get(key) !== true && expandTurnActivity(key), [expandTurnActivity]),
        unreadReply: React.useMemo(() => findUnreadReplyRow(allEntries, rows, unreadSince, sessionIsWorking), [allEntries, rows, sessionIsWorking, unreadSince]),
    });

    const toggleShownStep = useStableEvent((key: string, options?: { open?: boolean; deep?: boolean }) => toggleTurnActivity(key, toggleFromShown(rows, expandedTurns, key, options)));
    const { toggle: toggleWithMotion, captureSelfClosing } = useFoldMotion(listRef, motionRef, toggleShownStep);

    const rowContext = React.useMemo(() => ({
        scrollToBottom: stableScrollToBottom,
        turnExpansion: expandedTurns,
        onToggleTurnActivity: toggleWithMotion,
        shouldAnimateUserMessage,
        onUserAnimationConsumed,
        reviewTransferDirection,
        streamingTailKey: trailingStreamingEntry?.key ?? null,
        liveTail,
        sessionIsWorking,
        activeStreamingMessageId,
        activeStreamingPhase,
    }), [
        activeStreamingMessageId,
        activeStreamingPhase,
        liveTail,
        onUserAnimationConsumed,
        reviewTransferDirection,
        sessionIsWorking,
        shouldAnimateUserMessage,
        stableScrollToBottom,
        toggleWithMotion,
        trailingStreamingEntry?.key,
        expandedTurns,
    ]);

    const [hub] = React.useState(() => new IslandHub());
    const nativeContext = useNativeContext(hub, sessionKey, directory);

    const transcript = useTranscriptList({
        sessionKey,
        rows,
        stickyRowIndices,
        endPinningReleased,
        showReasoningTraces,
        collapsibleThinkingBlocks,
        registerList,
        onIsAtEndChange,
        onListMetricsChange,
        onTimelineDataChange,
        listRef,
        motionRef,
        hub,
        rowContext,
        nativeContext,
    });

    const onDrawn = useTranscriptTail({ enabled: catchesUpOnPress, sessionId: sessionKey, directory, messages, entry: trailingStreamingEntry, showTurnChangedFiles, liveTail, hub });
    useHiddenRows({ onHiddenRows, takeHiddenRows: transcript.takeHiddenRows, listRef, handle, liveTail, hub, onDrawn });
    useScrollHoverPause(transcript.scroller);
    useUnattendedTitles(transcript.scroller);
    const tooltipRoot = React.useMemo(() => ({ current: transcript.scroller }), [transcript.scroller]);
    const onIslandsCommit = useStableEvent(() => {
        if (transcript.scroller) onTimelineDataChange?.();
    });

    return (
        <FadeInDisabledProvider disabled>
            <RowsSnapshot rows={rows} onBeforeChange={captureSelfClosing} />
            <LiveTailSource entry={trailingStreamingEntry} directory={directory}
                showTurnChangedFiles={showTurnChangedFiles} store={liveTail} />
            <div ref={transcript.setScroller} {...scrollContainerProps} data-transcript="">
                <div className="oc-transcript-content">
                    <div ref={transcript.setHeader}>{listHeader}</div>
                    <div ref={transcript.setList} />
                    <div ref={transcript.setFooter} data-list-row="footer">{footerWithApprovals}</div>
                </div>
                <SubagentHistoryContext.Provider value={reports}>
                    <IslandHost hub={hub} onCommit={onIslandsCommit} />
                </SubagentHistoryContext.Provider>
                <DelegatedTooltip containerRef={tooltipRoot} />
                <TranscriptSelectionMenu scroller={transcript.scroller} sessionKey={sessionKey} />
            </div>
        </FadeInDisabledProvider>
    );
});

MessageList.displayName = 'MessageList';

export default React.memo(MessageList);
