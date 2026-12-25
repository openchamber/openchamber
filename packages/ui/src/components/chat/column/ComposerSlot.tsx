import React from 'react';
import { ConnectionNoticeHost } from '@/components/connection/ConnectionNoticeHost';
import { useChatActionUnavailable } from '@/components/connection/connectionRecovery';
import { cn, formatDirectoryName } from '@/lib/utils';
import { useI18n } from '@/lib/i18n';
import { isOperatorChildSession } from '@/lib/sessionOperatorChild';
import { isNativeSubagentSession } from '@/lib/sessionWorkLineage';
import { isWorkflowAgentSession } from '@/lib/sessionWorkflowMetadata';
import { useGlobalSessionsStore } from '@/stores/useGlobalSessionsStore';
import { useProjectsStore } from '@/stores/useProjectsStore';
import { useSessionDisplayStore } from '@/stores/useSessionDisplayStore';
import { useProjectFolderMissing } from '@/components/session/sidebar/projects/useProjectFolderMissing';
import { isSessionDirectoryAdmitted } from '@/sync/session-admission-rule';
import { useSelectedNestedSessionFolder } from '@/sync/session-admission';
import { abortCurrentOperation } from '@/sync/session-actions';
import { collectSessionAndAncestorIds } from '@/sync/global-session-status';
import { useSessionUIStore } from '@/sync/session-ui-store';
import { registerFloatingPanelClearanceReader } from '@/components/chat/composer/state/composerInsetReaders';
import ScrollToBottomButton from '../components/ScrollToBottomButton';
import { StatusRowContainer } from '../StatusRowContainer';
import { ChatInput } from '../ChatInput';
import { ConversationContext } from '@/components/dictation/ConversationContext';
import { BackgroundConversation, VoiceDestination } from './BackgroundConversation';
import { PermissionDock } from '../PermissionDock';
import { FormDock } from '../FormDock';
import { composerRadius } from '../composer/input/useComposerPreferences';
import { MessageSelectionBar } from '../messageSelection/MessageSelectionBar';
import { useChatColumnActions } from '../chatColumnSession';
import { ReadOnlyPromptBanner } from './ReadOnlyPromptBanner';
import { ReadOnlySessionRows } from './ReadOnlySessionRows';
import { FolderGoneMoveButton } from '../SessionFolderMissingRow';
import { useFolderGone } from '@/lib/locations/folderPresence';
import { nodeIdOfLocation } from '@/lib/locations/location';
import { useNodeMark } from '@/lib/locations/nodes-store';
import { usePromptSession, useSessionAwaitsDelete } from './useColumnPromptReadOnly';
import { DictationStatusControls } from '@/components/dictation/DictationStatusControls';
import { buttonVariants } from '@/components/ui/button-variants';
import { PauseClock } from '@/components/ui/pause-clock';
import { ComposerPromptReadOnlyContext, ComposerRecordingSlotContext, useSlotComposerRecording, useSlotHasComposerRecording } from '@/lib/dictation/composerRecording';

const ComposerRiders: React.FC<{
    showScrollToBottom: boolean;
    sessionIsWorking: boolean;
    onResumeToLatest: () => void;
    userOwnsScroll: boolean;
    onStatusOverlayNode: (node: HTMLDivElement | null) => void;
}> = ({ showScrollToBottom, sessionIsWorking, onResumeToLatest, userOwnsScroll, onStatusOverlayNode }) => (
    <div className="oc-composer-riders absolute bottom-full inset-x-0" data-composer-riders="true">
        <ScrollToBottomButton
            visible={showScrollToBottom}
            working={sessionIsWorking}
            onClick={onResumeToLatest}
        />
        <div
            ref={registerFloatingPanelClearanceReader}
            className={cn(
                'pointer-events-none absolute bottom-full inset-x-0 mb-2 transition-opacity duration-100',
                userOwnsScroll && 'opacity-0',
            )}
            style={{ transform: 'translateY(calc(-1 * var(--chat-floating-panel-clearance, 0px)))' }}
        >
            <div className="chat-input-column">
                <div
                    ref={onStatusOverlayNode}
                    className={cn(
                        '[&:not(:has(*))]:hidden',
                        userOwnsScroll ? 'pointer-events-none' : 'pointer-events-auto',
                    )}
                >
                    <PauseClock paused={userOwnsScroll}>
                        <StatusRowContainer />
                    </PauseClock>
                </div>
            </div>
        </div>
    </div>
);

const ReadOnlyComposer: React.FC<{
    sessionId: string | null;
    directory: string | undefined;
    permissionCount: number;
    spaceArchiveName: string | null;
    hideReturnToParent: boolean;
    sessionStatusType: string;
    recordingSlot: string;
}> = ({ sessionId, directory, permissionCount, spaceArchiveName, hideReturnToParent, sessionStatusType, recordingSlot }) => {
    const { t } = useI18n();
    const recording = useSlotComposerRecording(recordingSlot);
    const session = usePromptSession(sessionId, directory);
    const projects = useProjectsStore((state) => state.projects);
    const worktrees = useSessionUIStore((state) => state.availableWorktreesByProject);
    const ownDirectory = session?.directory ?? null;
    const selectedNestedFolder = useSelectedNestedSessionFolder(sessionId, ownDirectory);
    const folderGone = useFolderGone(ownDirectory);
    const outsideFolder = ownDirectory && !selectedNestedFolder && (folderGone || !isSessionDirectoryAdmitted(ownDirectory, projects, worktrees)) ? ownDirectory : null;
    const folderMissing = useProjectFolderMissing(outsideFolder && !folderGone && !nodeIdOfLocation(outsideFolder) ? outsideFolder : undefined) || folderGone;
    const goneMachine = useNodeMark(nodeIdOfLocation(outsideFolder))?.name || t('sessions.sidebar.group.machine');
    const awaitsDelete = useSessionAwaitsDelete(sessionId);
    const showSubagentSessions = useSessionDisplayStore((state) => state.showSubagentSessions);
    const subagentHasRow = useGlobalSessionsStore((state) => {
        const lineage = collectSessionAndAncestorIds(sessionId ?? '').map((id) => state.entityById.get(id));
        return showSubagentSessions && isNativeSubagentSession(lineage[0]) && !lineage.some((entry) => entry?.time.archived || isWorkflowAgentSession(entry));
    });
    const sessionText = awaitsDelete ? t('sessions.sidebar.session.delete.success') : outsideFolder
        ? (folderMissing && nodeIdOfLocation(outsideFolder)
            ? t('chat.container.readOnlyFolderMissingBannerOnMachine', { name: formatDirectoryName(outsideFolder), machine: goneMachine })
            : t(folderMissing ? 'chat.container.readOnlyFolderMissingBanner' : 'chat.container.readOnlyFolderOutsideBanner', { name: formatDirectoryName(outsideFolder) }))
        : isOperatorChildSession(session)
            ? t('chat.container.readOnlyOperatorChildPromptBanner')
            : subagentHasRow
                ? t('chat.container.readOnlySubagentContinueBanner', { action: t('sessions.sidebar.session.menu.continueAsOwnSession') })
                : t('chat.container.readOnlySubagentPromptBanner');
    return (
        <>
            <PermissionDock
                sessionId={sessionId}
                directory={directory}
                hidden={false}
            />
            <FormDock
                sessionId={sessionId}
                directory={directory}
                hidden={permissionCount > 0}
            />
            <ReadOnlyPromptBanner
                text={spaceArchiveName !== null
                    ? t('spaces.archive.readOnlyBanner', { name: spaceArchiveName })
                    : sessionText}
                onStop={spaceArchiveName === null && sessionId && sessionStatusType !== 'idle'
                    ? () => void abortCurrentOperation(sessionId)
                    : undefined}
                stopLabel={t('chat.chatInput.actions.stopGeneratingAria')}
                action={spaceArchiveName === null && outsideFolder && folderMissing
                    ? <FolderGoneMoveButton sessionId={sessionId} directory={outsideFolder} busy={sessionStatusType !== 'idle'} />
                    : null}
                topRows={<ReadOnlySessionRows sessionId={sessionId} directory={directory} folderInBanner={outsideFolder !== null} archivedSpace={spaceArchiveName !== null} hideReturnToParent={hideReturnToParent} />}
                leading={recording ? (
                    <DictationStatusControls
                        view={recording.view}
                        actions={recording.actions}
                        buttonClassName={buttonVariants({ variant: 'ghost', size: 'icon', className: '-my-1.5 text-muted-foreground hover:text-foreground' })}
                    />
                ) : null}
            />
        </>
    );
};

export const ComposerSlot: React.FC<{
    attachComposerSlot: (node: HTMLDivElement | null) => void;
    floatingComposer: boolean;
    isDesktopExpandedInput: boolean;
    draftLayoutVisible: boolean;
    useCompactDraftLayout: boolean;
    draftPresentationExiting: boolean;
    showRiders: boolean;
    showScrollToBottom: boolean;
    sessionIsWorking: boolean;
    onResumeToLatest: () => void;
    userOwnsScroll: boolean;
    onStatusOverlayNode: (node: HTMLDivElement | null) => void;
    promptReadOnly: boolean;
    messageSelectionActive: boolean;
    currentSessionId: string | null;
    directory: string | undefined;
    isMobile: boolean;
    permissionCount: number;
    spaceArchiveName: string | null;
    hideReturnToParent: boolean;
    sessionStatusType: string;
    active: boolean;
    onScreen: boolean;
    scrollToBottomOnSend: () => void;
}> = ({
    attachComposerSlot,
    floatingComposer,
    isDesktopExpandedInput,
    draftLayoutVisible,
    useCompactDraftLayout,
    draftPresentationExiting,
    showRiders,
    showScrollToBottom,
    sessionIsWorking,
    onResumeToLatest,
    userOwnsScroll,
    onStatusOverlayNode,
    promptReadOnly,
    messageSelectionActive,
    currentSessionId,
    directory,
    isMobile,
    permissionCount,
    spaceArchiveName,
    hideReturnToParent,
    sessionStatusType,
    active,
    onScreen,
    scrollToBottomOnSend,
}) => {
    const recordingSlot = React.useId();
    const { pinned } = useChatColumnActions();
    const showConnectionNotice = useChatActionUnavailable() && active && !pinned;
    const keepComposerMounted = useSlotHasComposerRecording(recordingSlot);
    const voice = React.useContext(ConversationContext);
    const background = voice.detached ? voice.instance : null;
    const fallback = promptReadOnly || messageSelectionActive;
    const showDestination = background && fallback;
    return (
        <div
            ref={attachComposerSlot}
            data-composer-slot={floatingComposer ? 'floating' : 'flow'}
            className={cn(
                'z-10 flex min-h-0',
                (showConnectionNotice || showDestination) && 'flex-col',
                floatingComposer
                    ? 'absolute inset-x-0 bottom-0'
                    : 'relative',
                isDesktopExpandedInput
                    ? 'flex-1 min-h-0'
                    : draftLayoutVisible && !useCompactDraftLayout && 'flex-1 flex-col overflow-y-auto'
            )}
        >
            {showRiders && (
                <PauseClock paused={!onScreen}>
                    <ComposerRiders
                        showScrollToBottom={showScrollToBottom}
                        sessionIsWorking={sessionIsWorking}
                        onResumeToLatest={onResumeToLatest}
                        userOwnsScroll={userOwnsScroll}
                        onStatusOverlayNode={onStatusOverlayNode}
                    />
                </PauseClock>
            )}
            {active && !pinned ? <ConnectionNoticeHost /> : null}
            {background?.target.sessionId && (
                <BackgroundConversation conversation={background} sessionId={background.target.sessionId} />
            )}
            {showDestination && background.target.sessionId && (
                <VoiceDestination conversation={background} sessionId={background.target.sessionId} fallback={fallback} />
            )}
            {promptReadOnly && messageSelectionActive && currentSessionId ? (
                <div className="chat-input-column w-full pb-4">
                    <ComposerRecordingSlotContext.Provider value={recordingSlot}>
                        <MessageSelectionBar
                            sessionId={currentSessionId}
                            directory={directory ?? null}
                            isMobile={isMobile}
                            radius={composerRadius(isMobile)}
                        />
                    </ComposerRecordingSlotContext.Provider>
                </div>
            ) : promptReadOnly ? (
                <ReadOnlyComposer
                    sessionId={currentSessionId}
                    directory={directory}
                    permissionCount={permissionCount}
                    spaceArchiveName={spaceArchiveName}
                    hideReturnToParent={hideReturnToParent}
                    sessionStatusType={sessionStatusType}
                    recordingSlot={recordingSlot}
                />
            ) : null}
            {!promptReadOnly || keepComposerMounted ? (
                <ComposerRecordingSlotContext.Provider value={recordingSlot}>
                    <ComposerPromptReadOnlyContext.Provider value={promptReadOnly}>
                        <div className={promptReadOnly ? 'hidden' : 'contents'}>
                            <ChatInput
                                active={active}
                                scrollToBottom={scrollToBottomOnSend}
                                draftPresentationExiting={draftPresentationExiting}
                            />
                        </div>
                    </ComposerPromptReadOnlyContext.Provider>
                </ComposerRecordingSlotContext.Provider>
            ) : null}
        </div>
    );
};
