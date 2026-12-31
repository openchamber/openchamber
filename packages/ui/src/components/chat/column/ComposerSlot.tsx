import React from 'react';
import { ZoneClosingContext } from '@/components/layout/zoneInteractiveContext';
import { ConnectionNoticeHost } from '@/components/connection/ConnectionNoticeHost';
import { useChatActionUnavailable } from '@/components/connection/connectionRecovery';
import { cn, formatDirectoryName } from '@/lib/utils';
import { useI18n } from '@/lib/i18n';
import { isOperatorChildSession } from '@/lib/sessionOperatorChild';
import { useProjectsStore } from '@/stores/useProjectsStore';
import { useProjectFolderMissing } from '@/components/session/sidebar/projects/useProjectFolderMissing';
import { isSessionDirectoryAdmitted } from '@/sync/session-admission-rule';
import { useSelectedNestedSessionFolder } from '@/sync/session-admission';
import { abortCurrentOperation } from '@/sync/session-actions';
import { readShownSessionId } from '@/sync/session-select';
import { useSessionUIStore } from '@/sync/session-ui-store';
import { registerFloatingPanelClearanceReader } from '@/components/chat/composer/state/composerInsetReaders';
import ScrollToBottomButton from '../components/ScrollToBottomButton';
import { StatusRowContainer } from '../StatusRowContainer';
import { ChatInput } from '../ChatInput';
import { ConversationContext } from '@/components/dictation/ConversationContext';
import { BackgroundConversation, VoiceDestination } from './BackgroundConversation';
import { SessionDocks } from './SessionDocks';
import { SessionActivity } from '../composer/ui/SessionActivity';
import { createActivityRow } from '../composer/state/activityRow';
import { ActivityRowContext, useActivityRow, useActivityRowView, useFitActivityRowTo, useKeepFocusOfHiddenStatus } from '@/hooks/useActivityRow';
import { ShownSessionProvider } from './ShownSessionProvider';
import { composerRadius } from '../composer/input/useComposerPreferences';
import { MessageSelectionBar } from '../messageSelection/MessageSelectionBar';
import { useChatColumnActions } from '../chatColumnSession';
import { usePhoneLayout } from '@/hooks/usePhoneLayout';
import { useUIStore } from '@/stores/useUIStore';
import { ReadOnlyPhoneNotice } from './ReadOnlyPhoneNotice';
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

const StatusRuler: React.FC<{ statusHidden: boolean }> = ({ statusHidden }) => {
    const { t } = useI18n();
    const row = useActivityRow();
    const model = useActivityRowView((view) => view.status?.model);
    const prefix = model ? `${t('chat.statusRow.modelStatus', { model, status: '' }).trim()} ` : '';
    useFitActivityRowTo(prefix);
    useKeepFocusOfHiddenStatus(statusHidden);
    return <span ref={row.attachRuler} className="oc-status-ruler" aria-hidden="true"><span /><span data-prefix={prefix} /></span>;
};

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
                <StatusRuler statusHidden={userOwnsScroll} />
                <div
                    ref={onStatusOverlayNode}
                    className={cn(
                        '[&:not(:has(*))]:hidden',
                        userOwnsScroll ? 'pointer-events-none [&_button]:invisible' : 'pointer-events-auto',
                    )}
                >
                    <PauseClock paused={userOwnsScroll}>
                        <ShownSessionProvider><StatusRowContainer /></ShownSessionProvider>
                    </PauseClock>
                </div>
            </div>
        </div>
    </div>
);

const ReadOnlyComposer: React.FC<{
    sessionId: string | null;
    directory: string | undefined;
    spaceArchiveName: string | null;
    hideReturnToParent: boolean;
    sessionStatusType: string;
    recordingSlot: string;
    phone: boolean;
}> = ({ sessionId, directory, spaceArchiveName, hideReturnToParent, sessionStatusType, recordingSlot, phone }) => {
    const { t } = useI18n();
    const recording = useSlotComposerRecording(recordingSlot);
    const { pinned } = useChatColumnActions();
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
    const sessionText = awaitsDelete ? t('sessions.sidebar.session.delete.success') : outsideFolder
        ? (folderMissing && nodeIdOfLocation(outsideFolder)
            ? t('chat.container.readOnlyFolderMissingBannerOnMachine', { name: formatDirectoryName(outsideFolder), machine: goneMachine })
            : t(folderMissing ? 'chat.container.readOnlyFolderMissingBanner' : 'chat.container.readOnlyFolderOutsideBanner', { name: formatDirectoryName(outsideFolder) }))
        : isOperatorChildSession(session)
            ? t('chat.container.readOnlyOperatorChildPromptBanner')
            : t('chat.container.readOnlySubagentPromptBanner');
    const text = spaceArchiveName !== null ? t('spaces.archive.readOnlyBanner', { name: spaceArchiveName }) : sessionText;
    const onStop = spaceArchiveName === null && sessionId && sessionStatusType !== 'idle'
        ? () => void abortCurrentOperation(phone ? sessionId : readShownSessionId(sessionId, pinned) ?? sessionId)
        : undefined;
    const goneFolder = spaceArchiveName === null && outsideFolder && folderMissing ? outsideFolder : null;
    const scope = { sessionId, directory, folderInBanner: outsideFolder !== null, archivedSpace: spaceArchiveName !== null };
    const recordingControls = recording ? (
        <DictationStatusControls
            view={recording.view}
            actions={recording.actions}
            buttonClassName={buttonVariants({ variant: 'ghost', size: 'icon', className: cn('text-muted-foreground hover:text-foreground', !phone && '-my-1.5') })}
        />
    ) : null;
    return (
        <>
            <SessionDocks directory={directory} hidden={false} />
            {phone ? (
                <>
                    <ReadOnlySessionRows {...scope} showMeta={false} />
                    <ReadOnlyPhoneNotice
                        {...scope}
                        text={text}
                        onStop={onStop}
                        action={goneFolder
                            ? <FolderGoneMoveButton sessionId={sessionId} directory={goneFolder} busy={sessionStatusType !== 'idle'} className="my-0 h-auto min-h-9 max-w-full shrink py-1 text-end text-[length:var(--text-ui-label)]! whitespace-normal" />
                            : null}
                        recording={recordingControls}
                    />
                </>
            ) : (
                <ReadOnlyPromptBanner
                    text={text}
                    onStop={onStop}
                    stopLabel={t('chat.chatInput.actions.stopGeneratingAria')}
                    action={goneFolder ? <FolderGoneMoveButton sessionId={sessionId} directory={goneFolder} busy={sessionStatusType !== 'idle'} /> : null}
                    topRows={<ReadOnlySessionRows {...scope} hideReturnToParent={hideReturnToParent} />}
                    leading={recordingControls}
                />
            )}
        </>
    );
};

const ReadOnlySlot: React.FC<Omit<React.ComponentProps<typeof ReadOnlyComposer>, 'phone'>> = (props) => {
    const { pinned } = useChatColumnActions();
    const phone = usePhoneLayout() && !pinned;
    const inputBarOffset = useUIStore((state) => (phone ? state.inputBarOffset : 0));
    return (
        <div className={phone ? 'w-full border-t border-edge bg-background pb-4 bottom-safe-area oc-mobile-composer' : 'contents'}>
            <SessionActivity enabled>
                <ReadOnlyComposer {...props} phone={phone} />
            </SessionActivity>
            {inputBarOffset > 0 ? <div style={{ height: inputBarOffset }} /> : null}
        </div>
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
    spaceArchiveName,
    hideReturnToParent,
    sessionStatusType,
    active,
    onScreen,
    scrollToBottomOnSend,
}) => {
    const recordingSlot = React.useId();
    const [activityRow] = React.useState(createActivityRow);
    const { pinned } = useChatColumnActions();
    const paneClosing = React.useContext(ZoneClosingContext);
    const present = !pinned || active || paneClosing;
    const showConnectionNotice = useChatActionUnavailable() && active && !pinned;
    const keepComposerMounted = useSlotHasComposerRecording(recordingSlot);
    const voice = React.useContext(ConversationContext);
    const background = voice.detached ? voice.instance : null;
    const fallback = promptReadOnly || messageSelectionActive;
    const showDestination = background && fallback;
    return (
        <ActivityRowContext.Provider value={activityRow}>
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
            {!present ? null : promptReadOnly && messageSelectionActive && currentSessionId ? (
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
                <ReadOnlySlot
                    sessionId={currentSessionId}
                    directory={directory}
                    spaceArchiveName={spaceArchiveName}
                    hideReturnToParent={hideReturnToParent}
                    sessionStatusType={sessionStatusType}
                    recordingSlot={recordingSlot}
                />
            ) : null}
            {present && (!promptReadOnly || keepComposerMounted) ? (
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
        </ActivityRowContext.Provider>
    );
};
