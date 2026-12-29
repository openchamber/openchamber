import type { useI18n } from '@/lib/i18n';
import type { useComposerSessionScope } from './useComposerSessionScope';
import type { useComposerSessionLifecycle } from './useComposerSessionLifecycle';
import type { useComposerSendAvailability } from './useComposerSendAvailability';
import type { useComposerSelection } from './useComposerSelection';
import type { useComposerReferencePicker } from './useComposerReferencePicker';
import type { useComposerReferenceActions } from './useComposerReferenceActions';
import type { useComposerQueueState } from './useComposerQueueState';
import type { useComposerQueueActions } from './useComposerQueueActions';
import type { useComposerPreferences } from './useComposerPreferences';
import type { useComposerInlineContext } from './useComposerInlineContext';
import type { useComposerEditorState } from './useComposerEditorState';
import type { useComposerEditorActions } from './useComposerEditorActions';
import type { useComposerDraftTarget } from './useComposerDraftTarget';
import type { ComposerSendHandlers } from './composerSendHandlers';
import type { ChatInputProps } from './chatInputProps';
import React from 'react';
import { getChatDraftIdentityKey } from '@/lib/chatDraftPersistence';
import { AttachmentDownscaleRow } from './AttachmentDownscaleRow';
import { useComposerVideoOffer, videoDraftKey } from './useComposerFileIntake';
import { ModelControls } from '../../ModelControls';
import { ComposerContextRows } from '../../composer/ui/ComposerContextRows';
import { DraftAttachmentNotes } from '../../composer/ui/DraftAttachmentNotes';
import { ComposerBackgroundWork, ComposerBackgroundWorkSheet, ComposerSessionContext, ComposerSessionHints, ComposerSessionRows } from './ComposerSessionRows';
import { ComposerStatusStrip } from '@/components/chat/ComposerStatusStrip';
import { agentLabel } from '@/lib/agentLabel';
import { useWorktreeBootstrapPending } from '@/hooks/useWorktreeBootstrapPending';
import { useShownAfter } from '@/hooks/useShownAfter';
import { MemoMobileModelButton, MemoMobileEffortButton, MemoMobileAgentButton } from './memoComposerControls';

const CREATING_SESSION_LINE_DELAY_MS = 300;

type Dependencies = {
    props: Pick<ChatInputProps, 'active'>;
    showAgentStatus: boolean;
    isLocalPrompt: boolean;
    editorState: Pick<ReturnType<typeof useComposerEditorState>, 'composerRef'>;
    i18n: Pick<ReturnType<typeof useI18n>, 't'>;
    preferences: Pick<ReturnType<typeof useComposerPreferences>, 'isMobile' | 'isTabletLayout' | 'hasHardwareKeyboard' | 'chatInputRadius'>;
    inlineContext: Pick<ReturnType<typeof useComposerInlineContext>, 'hasDrafts' | 'inlineDraftTarget'>;
    referenceActions: Pick<ReturnType<typeof useComposerReferenceActions>, 'openAttachmentByName'>;
    sendAvailability: Pick<ReturnType<typeof useComposerSendAvailability>, 'hasContent' | 'pendingFirstSend' | 'isPageWaiting'>;
    sessionScope: Pick<ReturnType<typeof useComposerSessionScope>, 'chatDraftIdentity' | 'newSessionDraftOpen' | 'newSessionDraft' | 'isBtwActive' | 'isBtwPanelVisible' | 'hasPendingForm' | 'currentSessionId' | 'currentSessionDirectoryForSync' | 'currentDirectory' | 'setReviewDialogOpen' | 'sessionFolder' | 'btwComposerSessionId' | 'inputMode' | 'attachedFiles'>;
    queueState: Pick<ReturnType<typeof useComposerQueueState>, 'queuedMessages' | 'followUpBehavior'>;
    draftTarget: Pick<ReturnType<typeof useComposerDraftTarget>, 'showDraftTargetSelectors' | 'messageWaitsForSpace' | 'unavailableDraftMachine'>;
    selection: Pick<ReturnType<typeof useComposerSelection>, 'currentAgentName' | 'effectiveBtwSelection' | 'agentStatus' | 'currentProviderId' | 'currentModelId'>;
    queueActions: Pick<ReturnType<typeof useComposerQueueActions>, 'handleQueuedMessageEdit' | 'handleQueuedMessageSend'> & Pick<ComposerSendHandlers, 'handleSubmitRef'>;
    sessionLifecycle: Pick<ReturnType<typeof useComposerSessionLifecycle>, 'sessionPhase' | 'currentSessionPhase' | 'autoReviewRunning' | 'handleOpenMobilePanel'>;
    editorActions: Pick<ReturnType<typeof useComposerEditorActions>, 'handleCycleThinking' | 'handleOpenThinkingPanel' | 'handleCycleAgent'>;
    referencePicker: Pick<ReturnType<typeof useComposerReferencePicker>, 'handleOpenAgentPanel'>;
};

export function useComposerRows({
    props, showAgentStatus, isLocalPrompt, editorState, i18n, preferences, inlineContext, referenceActions,
    sendAvailability, sessionScope, queueState, draftTarget, selection, queueActions, sessionLifecycle,
    editorActions, referencePicker,
}: Dependencies) {
    const { composerRef } = editorState;
    const { t } = i18n;
    const { isMobile, isTabletLayout, hasHardwareKeyboard } = preferences;
    const { hasDrafts, inlineDraftTarget } = inlineContext;
    const { openAttachmentByName } = referenceActions;
    const { hasContent, pendingFirstSend, isPageWaiting } = sendAvailability;
    const {
        newSessionDraftOpen, isBtwActive, isBtwPanelVisible, hasPendingForm, currentSessionId,
        currentSessionDirectoryForSync, currentDirectory, setReviewDialogOpen, sessionFolder,
        btwComposerSessionId, inputMode, attachedFiles,
    } = sessionScope;
    const { queuedMessages, followUpBehavior } = queueState;
    const { showDraftTargetSelectors, messageWaitsForSpace, unavailableDraftMachine } = draftTarget;
    const { currentAgentName, effectiveBtwSelection, agentStatus, currentProviderId, currentModelId } = selection;
    const { handleQueuedMessageEdit, handleQueuedMessageSend, handleSubmitRef } = queueActions;
    const { sessionPhase, currentSessionPhase, autoReviewRunning, handleOpenMobilePanel } = sessionLifecycle;
    const { handleCycleThinking, handleOpenThinkingPanel, handleCycleAgent } = editorActions;
    const { handleOpenAgentPanel } = referencePicker;

    const draftKey = sessionScope.chatDraftIdentity ? getChatDraftIdentityKey(sessionScope.chatDraftIdentity) : null;
    const sendReply = React.useCallback(async (text: string) => {
        const dispatched: Promise<void>[] = [];
        await handleSubmitRef.current({ presetText: text, startedInDraft: draftKey, onDispatched: (settled) => dispatched.push(settled) });
        await Promise.all(dispatched);
    }, [draftKey, handleSubmitRef]);

    const context = { isMobile, onOpenAttachment: openAttachmentByName, surfaceActive: props.active ?? true };
    const contextRows = hasDrafts ? <ComposerContextRows {...context} draftTarget={inlineDraftTarget} /> : null;
    const sessionContextRows = <ComposerSessionContext {...context} target={inlineDraftTarget} className="relative z-10 px-1.5" />;

    const repliesHidden = hasContent || newSessionDraftOpen || isBtwActive || isBtwPanelVisible || queuedMessages.length > 0 || hasPendingForm
        || inputMode !== 'normal' || attachedFiles.length > 0;

    const openReviewDialog = React.useCallback(() => setReviewDialogOpen(true), [setReviewDialogOpen]);

    const worktreeSetupDirectory = currentSessionDirectoryForSync ?? currentDirectory ?? null;

    const worktreeSetupPending = useWorktreeBootstrapPending(isBtwActive ? null : worktreeSetupDirectory);

    const creatingSession = Boolean(pendingFirstSend && !pendingFirstSend.sessionCreated && !worktreeSetupPending);

    const creatingSessionRow = useShownAfter(creatingSession, CREATING_SESSION_LINE_DELAY_MS)
        ? <ComposerStatusStrip kind="create" icon="loader-4" spin text={t('chat.draft.creatingSession')} />
        : null;

    const spaceWaitRow = showDraftTargetSelectors && messageWaitsForSpace
        ? <ComposerStatusStrip kind="space" icon="time" text={t('spaces.draft.queued')} />
        : null;

    const draftAttachmentNotesRow = newSessionDraftOpen && !currentSessionId && !isBtwActive ? <DraftAttachmentNotes /> : null;

    const machineUnavailableRow = showDraftTargetSelectors && unavailableDraftMachine !== null
        ? <ComposerStatusStrip kind="machine" icon="alert" text={t('chat.chatInput.machines.unavailable', { machine: unavailableDraftMachine })} />
        : null;

    let agentStatusText: string | undefined;
    const { promptAgent, recordedAgent, pickedAgent, reconcilingAgent, routedByAuto, catalog } = agentStatus;
    if (showAgentStatus && inputMode === 'normal' && promptAgent && recordedAgent && promptAgent !== recordedAgent && !reconcilingAgent) {
        const queuesFollowUp = followUpBehavior === 'queue' && !isBtwActive && hasContent && !isPageWaiting
            && !isLocalPrompt && (currentSessionPhase !== 'idle' || autoReviewRunning);
        if (!queuesFollowUp || (pickedAgent === promptAgent && currentProviderId && currentModelId)) {
            const agent = agentLabel(catalog.find((entry) => entry.name === promptAgent) ?? { name: promptAgent, displayName: '' }, t);
            agentStatusText = routedByAuto
                ? t('chat.chatInput.agentStatus.selected', { agent })
                : t('chat.chatInput.agentStatus.nextMessage', { agent });
        }
    }
    const composerSession = { sessionId: currentSessionId, directory: currentSessionDirectoryForSync ?? currentDirectory, draftOpen: newSessionDraftOpen };

    const { directory: rowsDirectory } = composerSession;
    const foldBackgroundWork = isMobile && !isTabletLayout && !hasHardwareKeyboard;
    const draftWaits = hasContent || attachedFiles.length > 0;
    const [backgroundWorkOpenings, setBackgroundWorkOpenings] = React.useState(0);
    const openBackgroundWork = React.useCallback(() => {
        setBackgroundWorkOpenings((openings) => openings + 1);
        composerRef.current?.blur();
    }, [composerRef]);
    const backgroundWork = React.useMemo(() => (foldBackgroundWork && !isBtwActive
        ? <ComposerBackgroundWork sessionId={currentSessionId} directory={rowsDirectory} draftOpen={newSessionDraftOpen} onOpen={openBackgroundWork} besideDraft={draftWaits} />
        : null), [currentSessionId, draftWaits, foldBackgroundWork, isBtwActive, newSessionDraftOpen, openBackgroundWork, rowsDirectory]);
    const backgroundWorkSheet = foldBackgroundWork ? <ComposerBackgroundWorkSheet {...composerSession} openings={backgroundWorkOpenings} /> : null;

    const videoOffer = useComposerVideoOffer(composerRef, videoDraftKey(sessionScope.chatDraftIdentity, newSessionDraftOpen ? sessionScope.newSessionDraft.draftId : null));
    const composerTopRows = (
        <>
            <ComposerSessionRows
                {...composerSession}
                foldBackgroundWork={foldBackgroundWork}
                folderMissing={sessionFolder.missing && Boolean(currentSessionDirectoryForSync)}
                busy={sessionPhase !== 'idle'}
                agentStatus={agentStatusText}
                agentSettled={!reconcilingAgent}
                composerRows={<>{creatingSessionRow}{spaceWaitRow}{machineUnavailableRow}</>}
                composerAgentName={currentAgentName}
                onEditQueued={handleQueuedMessageEdit}
                onSendQueued={handleQueuedMessageSend}
            />
            {draftAttachmentNotesRow}
            <ComposerSessionHints
                {...composerSession}
                isMobile={isMobile}
                repliesHidden={repliesHidden}
                onSendReply={sendReply}
                onAIReview={openReviewDialog}
                draftKey={draftKey}
                videoRow={videoOffer && <AttachmentDownscaleRow offer={videoOffer} isMobile={isMobile} radius={preferences.chatInputRadius} />}
            />
        </>
    );

    const mobileModelAgentRow = isMobile ? (
        <div className="flex items-center justify-between gap-x-2 px-3.5 pb-2 pt-0.5">
            {isBtwActive ? (
                <ModelControls
                    sessionId={btwComposerSessionId}
                    selection={effectiveBtwSelection}
                    rememberVariantPicks={false}
                />
            ) : (
                <>
                    <div className="flex min-w-0 items-center gap-0.5">
                        <MemoMobileModelButton onOpenModel={() => handleOpenMobilePanel('model')} className="min-w-0 px-0" />
                        <MemoMobileEffortButton onCycleThinking={handleCycleThinking} onOpenThinking={handleOpenThinkingPanel} />
                    </div>
                    <MemoMobileAgentButton
                        onOpenAgentPanel={handleOpenAgentPanel}
                        onCycleAgent={handleCycleAgent}
                        className="flex-shrink-0 px-0"
                    />
                </>
            )}
        </div>
    ) : null;

    return {
        composerTopRows, contextRows, sessionContextRows, mobileModelAgentRow, videoPending: videoOffer !== undefined,
        modelLineMayRest: foldBackgroundWork && !newSessionDraftOpen && !draftWaits,
        backgroundWork, backgroundWorkSheet,
    };
}
