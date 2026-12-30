import React from 'react';
import { createPortal } from 'react-dom';
import type { Session } from '@/lib/opencode/model';
import { useUIStore } from '@/stores/useUIStore';
import { useSessionUIStore } from '@/sync/session-ui-store';
import { useGlobalSyncStore } from '@/sync/global-sync-store';
import { useSessionSelector } from '@/sync/sync-context';
import { useSessionRecordRefresh } from '@/sync/use-sync';
import { isCachedTranscriptRecord } from '@/sync/transcript-cache';
import ChatEmptyState from './ChatEmptyState';
import { type MessageListHandle } from './MessageList';
import { PauseClock } from '@/components/ui/pause-clock';
import { useScrollShadow } from '@/components/ui/useScrollShadow';
import { useMobileCommentComposerOwner } from './composer/comment/MobileCommentComposerContext';
import { ChatQuoteHighlightLayer } from './message/ChatQuoteHighlightLayer';
import { useChatSurfaceMode } from './useChatSurfaceMode';
import { useDeviceInfo } from '@/lib/device';
import { useI18n } from '@/lib/i18n';
import { isVSCodeRuntime } from '@/lib/desktop';
import { SEMANTIC_TYPOGRAPHY, VSCODE_TYPOGRAPHY, getChatLineHeightStyle, getScaledTypographyStyle } from '@/lib/typography';
import { ChatSearchBar } from './search/ChatSearchBar';
import { WorkStatusPanel } from './work-status/WorkStatusPanel';
import { TimelineDialog } from './TimelineDialog';
import { FormDockModeContext, resolveFormDockMode, resolveFormsInChat } from './formsInChat';
import { ChatColumnProviders } from './column/ChatColumnProviders';
import { ChatViewport } from './column/ChatViewport';
import { ComposerSlot } from './column/ComposerSlot';
import { ReturnToParentButton } from './column/ReturnToParentButton';
import { ColumnStrips } from './column/ColumnStrips';
import { resolveSessionPlaceholder } from './column/sessionPlaceholder';
import { useAutoOpenDraft, useChatColumnSelection } from './column/useChatColumnSelection';
import { useChatColumnScope } from './column/useChatColumnScope';
import { useChatColumnControls } from './column/useChatColumnControls';
import { useChatSearch } from './column/useChatSearch';
import { useColumnAutoReadAloud } from './column/useColumnAutoReadAloud';
import { useConversationOwner } from '@/lib/voice/conversation';
import { useConversationSpeech, useConversationSession } from '@/hooks/useConversation';
import { ConversationProvider } from '@/components/dictation/ConversationProvider';
import { useColumnHistory } from './column/useColumnHistory';
import { useLeadView, useSeekLeadConversation } from '@/hooks/useLeadView';
import { requestMessageFocus } from '@/lib/router/messageFocus';
import { LivePartsVisible } from '@/sync/session-message-hooks';
import { MobileWorkspaceContext } from '@/lib/mobileWorkspaceTabs';
import { useColumnMessages } from './column/useColumnMessages';
import { useColumnPromptReadOnly } from './column/useColumnPromptReadOnly';
import { useColumnQuoteNavigation } from './column/useColumnQuoteNavigation';
import { useColumnSessionActivity, useRetryOverlay } from './column/useColumnSessionActivity';
import { useColumnSessionLoad } from './column/useColumnSessionLoad';
import { useColumnTimelineScroll } from './column/useColumnTimelineScroll';
import { useColumnTurnNavigation } from './column/useColumnTurnNavigation';
import { useComposerPresentation } from './column/useComposerPresentation';
import { useStatusOverlayHeight } from './column/useStatusOverlayHeight';
import { useWorkStatusPlacement } from './column/useWorkStatusPlacement';

type ChatContainerProps = {
    active?: boolean;
    autoOpenDraft?: boolean;
    readOnly?: boolean;
    pinnedSession?: { sessionId: string; directory: string | null };
    registerParentSessionBack?: (handler: (() => void) | null) => void;
    savePlaceRef?: React.Ref<() => void>;
};

const selectSessionLastIdleAt = (session: Session | undefined): number | null => session?.time.idle ?? null;

const documentVisible = () => !document.hidden;
const subscribeVisibility = (notify: () => void) => {
    document.addEventListener('visibilitychange', notify);
    return () => document.removeEventListener('visibilitychange', notify);
};

export const ChatContainer: React.FC<ChatContainerProps> = ({
    active = true,
    autoOpenDraft: autoOpenDraftProp = true,
    readOnly = false,
    pinnedSession,
    registerParentSessionBack,
    savePlaceRef,
}) => {
    const { t } = useI18n();
    const {
        pinned,
        autoOpenDraft,
        pinnedOrigin,
        setPinnedSelection,
        liveSessionId,
        materializedDraftSessionId,
        currentSessionId,
        currentSessionDirectory,
    } = useChatColumnSelection({ pinnedSession, autoOpenDraft: autoOpenDraftProp });

    const clearMaterializedDraftSession = useSessionUIStore((s) => s.clearMaterializedDraftSession);
    const newSessionDraft = useSessionUIStore((s) => s.newSessionDraft);

    const {
        sync,
        effectiveSessionDirectory,
        messageLoader,
        currentSessionKey,
        revealGate,
        chatColumnSession,
        ensureSessionRenderable,
        loadMoreMessages,
    } = useChatColumnScope({ pinned, currentSessionId, currentSessionDirectory });
    const mobileCommentComposer = useMobileCommentComposerOwner();

    const isExpandedInput = useUIStore((state) => (pinned ? false : state.isExpandedInput));
    const stickyUserHeader = useUIStore((state) => state.stickyUserHeader);
    const questionsInChat = useUIStore((state) => state.questionsInChat);
    const chatFontSize = useUIStore((state) => state.chatFontSize);
    const chatLineHeight = useUIStore((state) => state.chatLineHeight);
    const chatTypographyStyle = React.useMemo(() => {
        const scaled = getScaledTypographyStyle(
            chatFontSize,
            isVSCodeRuntime() ? VSCODE_TYPOGRAPHY : SEMANTIC_TYPOGRAPHY,
        );
        const lineHeight = getChatLineHeightStyle(chatLineHeight);
        if (!scaled && !lineHeight) return undefined;
        // SAFETY: CSS custom properties are valid inline styles; React's type lists only standard ones.
        return { ...scaled, ...lineHeight } as React.CSSProperties;
    }, [chatFontSize, chatLineHeight]);
    const { columnRootRef, columnActions, isTimelineDialogOpen, setTimelineDialogOpen } = useChatColumnControls({
        pinned,
        setPinnedSelection,
    });

    const workspace = React.useContext(MobileWorkspaceContext);
    const owner = useConversationOwner(s => pinned ? null : s.owner);
    const conversation = owner?.target.sessionId === currentSessionId ? owner : null;
    const onScreen = React.useSyncExternalStore(subscribeVisibility, documentVisible) && active && !workspace;
    const visible = onScreen || Boolean(conversation);
    const {
        streamingMessageId,
        activeStreamingPhase,
        hasRenderableSessionSnapshot,
        projection,
        published,
        allMessages,
        sessionMessages,
        sessionMessageLoadState,
        historyMeta,
    } = useColumnMessages({ active: visible, pinned, currentSessionId, currentSessionKey, effectiveSessionDirectory });
    useSeekLeadConversation(visible && projection?.hasHuman === false ? currentSessionId : null, effectiveSessionDirectory,
        sessionMessageLoadState.status === 'ready' && !sessionMessageLoadState.error && !sessionMessageLoadState.complete
            ? sessionMessageLoadState.cursor : undefined, messageLoader);
    const { sessionStatusForCurrent, sessionPermissions, sessionIsWorking, sessionForms } = useColumnSessionActivity({
        active,
        currentSessionId,
        effectiveSessionDirectory,
        sessionMessages: allMessages,
        sync,
    });
    const lastIdleAt = useSessionSelector(currentSessionId, effectiveSessionDirectory, selectSessionLastIdleAt);
    const { spaceArchive, promptReadOnly, messageSelectionActive } = useColumnPromptReadOnly({
        currentSessionId,
        effectiveSessionDirectory,
        readOnly,
    });
    const blocked = sessionPermissions.length > 0 || sessionForms.length > 0 || promptReadOnly;
    useConversationSession(conversation, currentSessionId, sessionIsWorking, promptReadOnly);
    useConversationSpeech(conversation, sessionMessages, hasRenderableSessionSnapshot && sessionMessageLoadState.status === 'ready',
        projection !== null, streamingMessageId, effectiveSessionDirectory, published);
    useColumnAutoReadAloud({
        conversation,
        pinned: pinned || Boolean(owner && !conversation),
        currentSessionKey,
        ready: hasRenderableSessionSnapshot && sessionMessageLoadState.status === 'ready',
        sessionIsWorking,
        sessionStatusType: sessionStatusForCurrent.type,
        sessionMessages,
        olderCompletedReplyIds: sessionMessageLoadState.olderCompletedReplyIds,
    });
    const retryOverlay = useRetryOverlay(currentSessionId, sessionStatusForCurrent, lastIdleAt);

    const { isMobile } = useDeviceInfo();
    const isVSCode = isVSCodeRuntime();
    const chatSurfaceMode = useChatSurfaceMode();
    const draftOpen = !pinned && Boolean(newSessionDraft?.open);
    const initError = useGlobalSyncStore((s) => s.error);
    const isDesktopExpandedInput = isExpandedInput;
    const useCompactDraftLayout = isMobile || isVSCode || chatSurfaceMode === 'mini-chat';
    const {
        attachColumnRoot,
        isManagedChatContext,
        workStatusDirectory,
        workStatusPanelMountable,
        showWorkStatusPanel,
        workStatusHost,
        workStatusOverlayMountable,
        showWorkStatusOverlay,
        workStatusReserved,
        workStatusRoomyBesidePanel,
    } = useWorkStatusPlacement({
        pinned,
        isMobile,
        isVSCode,
        chatSurfaceMode,
        draftOpen,
        newSessionDraft,
        effectiveSessionDirectory,
        columnRootRef,
    });
    const sessionBeingCreated = useSessionUIStore((s) => (currentSessionId ? s.pendingDraftSends.has(currentSessionId) : false));
    useSessionRecordRefresh({
        sessionID: currentSessionId ?? null,
        directory: effectiveSessionDirectory ?? null,
        ownsRecordRefresh: active && !pinned,
        hasRenderableSnapshot: hasRenderableSessionSnapshot && !sessionBeingCreated,
    }, sync.refreshSessionRecord);
    const messageListRef = React.useRef<MessageListHandle | null>(null);

    const hideReturnToParent = pinned && currentSessionId === pinnedOrigin?.sessionId;
    useAutoOpenDraft({ autoOpenDraft, liveSessionId, draftOpen });

    const { composerOverlayHeight, onStatusOverlayNode } = useStatusOverlayHeight();
    const {
        scrollRef,
        scrollNode,
        registerList,
        captureOutgoingPosition,
        onIsAtEndChange,
        onListMetricsChange,
        onManualNavigation,
        takeViewport,
        restoreSnapshot,
        onTimelineDataChange,
        goToBottom,
        scrollToBottomOnSend,
        isPinned,
        isFollowingProgrammatically,
        showScrollButton,
        userOwnsScroll,
        nearContentStart,
        activeTurnChangeRef,
        loadHistoryUntilMessageRef,
        currentSessionKeyRef,
        checkLinkedMessage,
        handleLinkedMessageMissing,
        showUndrawnMessageRef,
    } = useColumnTimelineScroll({
        pinned,
        currentSessionId,
        currentSessionKey,
        effectiveSessionDirectory,
        composerOverlayHeight,
        messageListRef,
        sessionIsWorking,
        revealGate,
    });
    React.useImperativeHandle(savePlaceRef, () => captureOutgoingPosition, [captureOutgoingPosition]);
    const { chatRootRef, chatSearch, messageSearchEnabled, closeChatSearch } = useChatSearch({ active, currentSessionId });
    const leadView = useLeadView(currentSessionId, effectiveSessionDirectory);
    const revealPinnedRef = React.useRef<(messageId: string) => void>(() => {});
    revealPinnedRef.current = (messageId) => {
        if (!currentSessionId) return;
        const hiddenByChatView = Boolean(projection)
            && allMessages.some((record) => record.info.id === messageId)
            && !projection?.messages.some((record) => record.info.id === messageId);
        if (hiddenByChatView) leadView.toggle();
        requestMessageFocus(currentSessionId, messageId, true);
    };
    const revealPinnedMessage = React.useCallback((messageId: string) => revealPinnedRef.current(messageId), []);
    showUndrawnMessageRef.current = (messageId) => {
        if (!currentSessionId || !leadView.conversation) return false;
        leadView.toggle();
        requestMessageFocus(currentSessionId, messageId);
        return true;
    };
    const {
        subagentHistory,
        timelineController,
        controllerLoadHistoryUntilMessage,
        resumeToLatestInstant,
        showLoadOlderButton,
        handleLoadOlderClick,
    } = useColumnHistory({
        active,
        currentSessionId,
        currentSessionKey,
        effectiveSessionDirectory,
        messageLoader,
        allMessages,
        leadMessages: projection?.messages,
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
    });
    const {
        chatQuoteHighlights,
        loadQuoteSource,
        scrollToQuoteSource,
    } = useColumnQuoteNavigation({
        currentSessionKey,
        currentSessionKeyRef,
        messageListRef,
        onManualNavigation,
        controllerLoadHistoryUntilMessage,
        scrollToTimelineMessage: timelineController.scrollToMessage,
        checkLinkedMessage,
        handleLinkedMessageMissing,
    });
    const {
        navigation,
        handlePromptNavigatorSelect,
        canLoadEarlierPrompts,
        showPromptNavigator,
        promptTurnIds,
        promptPreviewsByTurnId,
        railActiveTurnId,
    } = useColumnTurnNavigation({
        pinned,
        isMobile,
        chatSurfaceMode,
        isDesktopExpandedInput,
        currentSessionId,
        timelineController,
        scrollRef,
    });
    const { authSessionExpired, spaceStopped, isSessionHydrating, retrySessionLoad } = useColumnSessionLoad({
        active,
        currentSessionId,
        effectiveSessionDirectory,
        sync,
        ensureSessionRenderable,
        currentSessionKey,
        onManualNavigation,
        restoreSnapshot,
        hasRenderableSessionSnapshot,
        loadStatus: sessionMessageLoadState.status,
    });

    const { attachComposerSlot, draftPresentationExiting, draftLayoutVisible, floatingComposer } = useComposerPresentation({
        currentSessionId,
        materializedDraftSessionId,
        draftOpen,
        isDesktopExpandedInput,
        useCompactDraftLayout,
        clearMaterializedDraftSession,
        working: sessionIsWorking && !projection?.background,
    });
    const scrollNodeRef = React.useMemo(() => ({ current: scrollNode }), [scrollNode]);
    useScrollShadow(scrollNodeRef, {
        observeMutations: false,
        hideTopShadow: isMobile && stickyUserHeader,
        hideBottomShadow: floatingComposer,
    });

    if (!currentSessionId && !draftOpen) {
        if (autoOpenDraft && !initError) {
            return <div className="flex h-full flex-col" />;
        }
        return (
            <div className="flex flex-col h-full">
                <ChatEmptyState />
            </div>
        );
    }

    const sessionPlaceholder = resolveSessionPlaceholder({
        t,
        draftOpen,
        draftPresentationExiting,
        useCompactDraftLayout,
        isDesktopExpandedInput,
        isSessionHydrating,
        messageCount: allMessages.length,
        showsCachedRows: sessionMessages.some((message) => isCachedTranscriptRecord(message.info)),
        sessionIsWorking,
        spaceStopped,
        effectiveSessionDirectory,
        loadStatus: sessionMessageLoadState.status,
        authSessionExpired,
        retrySessionLoad,
    });

    const formsInChat = resolveFormsInChat({
        questionsInChat,
        pinned,
        transcriptShown: sessionPlaceholder === undefined && !isDesktopExpandedInput,
    });

    const sessionSurface = (
        <ChatViewport
            placeholder={sessionPlaceholder}
            currentSessionId={currentSessionId ?? ''}
            currentSessionKey={currentSessionKey ?? currentSessionId ?? ''}
            isDesktopExpandedInput={isDesktopExpandedInput}
            isMobile={isMobile}
            formsInChat={formsInChat}
            tableExpansion={!pinned}
            floatingComposer={floatingComposer}
            statusRowClearance={sessionIsWorking ? composerOverlayHeight : 0}
            directory={effectiveSessionDirectory}
            scrollRef={scrollRef}
            registerList={registerList}
            captureOutgoingPosition={captureOutgoingPosition}
            onIsAtEndChange={onIsAtEndChange}
            onListMetricsChange={onListMetricsChange}
            onTimelineDataChange={onTimelineDataChange}
            messageListRef={messageListRef}
            renderedMessages={timelineController.renderedMessages}
            subagentHistory={subagentHistory}
            isLoadingOlder={timelineController.isLoadingOlder}
            sessionIsWorking={sessionIsWorking && !projection?.background}
            streamingMessageId={streamingMessageId}
            activeStreamingPhase={activeStreamingPhase}
            retryOverlay={projection?.background ? null : retryOverlay}
            scrollToBottom={resumeToLatestInstant}
            onScrollbarDrag={onManualNavigation}
            endPinningReleased={userOwnsScroll}
            revealGate={revealGate}
            isProgrammaticFollowActive={isFollowingProgrammatically}
            showLoadOlderButton={showLoadOlderButton}
            onLoadOlder={handleLoadOlderClick}
            promptTurnIds={promptTurnIds}
            promptPreviewsByTurnId={promptPreviewsByTurnId}
            railActiveTurnId={railActiveTurnId}
            onSelectTurn={handlePromptNavigatorSelect}
            showPromptNavigator={showPromptNavigator}
            canLoadEarlierPrompts={canLoadEarlierPrompts}
            isLoadingOlderPrompts={timelineController.isLoadingOlder}
            onLoadEarlierPrompts={handleLoadOlderClick}
        />
    );

    return (
        <div
            ref={attachColumnRoot}
            data-chat-column={pinned ? 'pinned' : 'main'}
            data-chat-session-id={pinned ? currentSessionId ?? undefined : undefined}
            data-chat-working={pinned && sessionIsWorking ? 'true' : undefined}
            className="flex h-full min-h-0"
            data-chat-line-height={getChatLineHeightStyle(chatLineHeight) ? chatLineHeight : undefined}
            style={chatTypographyStyle}
        >
            <ChatColumnProviders
                session={chatColumnSession}
                actions={columnActions}
                mobileCommentComposer={mobileCommentComposer}
                quoteHighlights={chatQuoteHighlights}
            >
                <ChatQuoteHighlightLayer
                    store={chatQuoteHighlights}
                    scrollNode={scrollNode}
                    loadHistoryUntilMessage={loadQuoteSource}
                    scrollToMessage={scrollToQuoteSource}
                />
                <div
                    ref={chatRootRef}
                    data-composer-bound
                    data-theme-part="chat"
                    data-live-tail={(sessionStatusForCurrent.type === 'busy' || sessionStatusForCurrent.type === 'retry') && isFollowingProgrammatically ? 'true' : undefined}
                    className="relative flex min-w-0 flex-1 flex-col h-full"
                >
                    <ReturnToParentButton
                        sessionId={currentSessionId}
                        directory={effectiveSessionDirectory}
                        hidden={hideReturnToParent}
                        openSession={columnActions.openSession}
                        registerParentSessionBack={registerParentSessionBack}
                    />
                    {!pinned ? (
                        <ColumnStrips
                            visible={visible}
                            compact={useCompactDraftLayout}
                            showPins={workspace !== undefined}
                            readOnly={promptReadOnly}
                            draftOpen={draftOpen}
                            sessionId={draftOpen ? null : currentSessionId}
                            directory={effectiveSessionDirectory}
                            carriesDraft={!draftOpen && currentSessionId !== null && currentSessionId === materializedDraftSessionId}
                            canUnpin={!spaceArchive}
                            onReveal={revealPinnedMessage}
                        />
                    ) : null}
                    <LivePartsVisible.Provider value={visible}>
                        <PauseClock paused={!onScreen}>{sessionSurface}</PauseClock>
                    </LivePartsVisible.Provider>
                    {chatSearch.open && currentSessionId && messageSearchEnabled ? (
                        <div className="pointer-events-none absolute inset-e-3 top-2 z-20">
                            <ChatSearchBar
                                key={currentSessionId}
                                sessionId={currentSessionId}
                                scrollNode={scrollNode}
                                focusRequest={chatSearch.focusRequest}
                                onTakeViewport={takeViewport}
                                onClose={closeChatSearch}
                            />
                        </div>
                    ) : null}

                    <FormDockModeContext.Provider value={resolveFormDockMode(formsInChat, showScrollButton)}>
                    <ConversationProvider allowed={!pinned && !messageSelectionActive && !blocked}>
                    <ComposerSlot
                        attachComposerSlot={attachComposerSlot}
                        floatingComposer={floatingComposer}
                        isDesktopExpandedInput={isDesktopExpandedInput}
                        draftLayoutVisible={draftLayoutVisible}
                        useCompactDraftLayout={useCompactDraftLayout}
                        draftPresentationExiting={draftPresentationExiting}
                        showRiders={!draftLayoutVisible && !isDesktopExpandedInput && sessionMessages.length > 0}
                        showScrollToBottom={timelineController.showScrollToBottom}
                        sessionIsWorking={sessionIsWorking}
                        onResumeToLatest={navigation.resumeToLatest}
                        userOwnsScroll={userOwnsScroll}
                        onStatusOverlayNode={onStatusOverlayNode}
                        promptReadOnly={promptReadOnly}
                        messageSelectionActive={messageSelectionActive}
                        currentSessionId={currentSessionId}
                        directory={effectiveSessionDirectory}
                        isMobile={isMobile}
                        spaceArchiveName={spaceArchive?.name ?? null}
                        hideReturnToParent={hideReturnToParent}
                        sessionStatusType={sessionStatusForCurrent.type}
                        active={active}
                        onScreen={onScreen}
                        scrollToBottomOnSend={scrollToBottomOnSend}
                    />
                    </ConversationProvider>
                    </FormDockModeContext.Provider>

                    {workStatusOverlayMountable ? (
                        <PauseClock paused={!onScreen}>
                            <WorkStatusPanel
                                overlay
                                visible={showWorkStatusOverlay}
                                sessionId={currentSessionId ?? null}
                                directory={workStatusDirectory ?? null}
                                repositoryEnabled={!isManagedChatContext}
                            />
                        </PauseClock>
                    ) : null}

                    <TimelineDialog
                        open={isTimelineDialogOpen}
                        onOpenChange={setTimelineDialogOpen}
                        onScrollToMessage={timelineController.scrollToMessage}
                        onScrollByTurnOffset={navigation.scrollByTurnOffset}
                        onResumeToLatest={resumeToLatestInstant}
                        canLoadEarlier={timelineController.historySignals.canLoadEarlier}
                        isLoadingEarlier={timelineController.isLoadingOlder}
                        onLoadEarlier={handleLoadOlderClick}
                    />
                </div>
            </ChatColumnProviders>
            {workStatusPanelMountable && workStatusHost ? createPortal(
                <PauseClock paused={!onScreen}>
                    <WorkStatusPanel
                        visible={showWorkStatusPanel}
                        reserved={workStatusReserved}
                        besidePanel={workStatusRoomyBesidePanel}
                        sessionId={currentSessionId ?? null}
                        directory={workStatusDirectory ?? null}
                        repositoryEnabled={!isManagedChatContext}
                    />
                </PauseClock>,
                workStatusHost,
            ) : null}
        </div>
    );
};
