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
import type { useComposerMobileShell } from './useComposerMobileShell';
import type { useComposerInlineContext } from './useComposerInlineContext';
import type { useComposerEditorState } from './useComposerEditorState';
import type { useComposerEditorActions } from './useComposerEditorActions';
import type { useComposerDraftText } from './useComposerDraftText';
import type { useComposerDraftTarget } from './useComposerDraftTarget';
import type { ChatInputProps } from './chatInputProps';
import React from 'react';
import { getChatDraftIdentityKey } from '@/lib/chatDraftPersistence';
import { AttachmentUploadStrip } from './AttachmentUploadStrip';
import { AttachmentDownscaleRow } from './AttachmentDownscaleRow';
import { useComposerVideoOffer, videoDraftKey } from './useComposerFileIntake';
import { QueuedMessagesStrip } from '../../QueuedMessagesStrip';
import { AutoReviewStrip } from '../../AutoReviewStrip';
import { PullRequestWatchStrip } from '../../PullRequestWatchStrip';
import { ExtensionWaitStrip } from '../../ExtensionWaitStrip';
import { ModelControls } from '../../ModelControls';
import { ComposerContextRows } from '../../composer/ui/ComposerContextRows';
import { DraftAttachmentNotes } from '../../composer/ui/DraftAttachmentNotes';
import { RevertedMessagesStrip } from '../../RevertedMessagesStrip';
import { SessionFolderMissingRow } from '../../SessionFolderMissingRow';
import { SessionTrustPausedRow } from '../../SessionTrustPausedRow';
import { SessionSuggestionChip } from '@/components/chat/SessionSuggestionChip';
import { SessionDoneHintRow } from '@/components/chat/SessionDoneHintRow';
import { SessionReviewHintRow } from '@/components/chat/SessionReviewHintRow';
import { BackgroundShellsStrip } from '@/components/chat/BackgroundShellsStrip';
import { ComposerStatusStrip } from '@/components/chat/ComposerStatusStrip';
import { agentLabel } from '@/lib/agentLabel';
import { useWorktreeBootstrapPending } from '@/hooks/useWorktreeBootstrapPending';
import { useShownAfter } from '@/hooks/useShownAfter';
import { SessionGoalRow } from '@/components/chat/SessionGoalRow';
import { MemoMobileModelButton, MemoMobileEffortButton, MemoMobileAgentButton } from './memoComposerControls';

const CREATING_SESSION_LINE_DELAY_MS = 300;

type Dependencies = {
    props: Pick<ChatInputProps, 'active'>;
    showAgentStatus: boolean;
    isLocalPrompt: boolean;
    draftText: Pick<ReturnType<typeof useComposerDraftText>, 'setMessage'>;
    editorState: Pick<ReturnType<typeof useComposerEditorState>, 'composerRef'>;
    i18n: Pick<ReturnType<typeof useI18n>, 't'>;
    preferences: Pick<ReturnType<typeof useComposerPreferences>, 'isMobile' | 'chatInputRadius'>;
    mobileShell: Pick<ReturnType<typeof useComposerMobileShell>, 'mobileComposerExpanded' | 'mobileShell'>;
    inlineContext: Pick<ReturnType<typeof useComposerInlineContext>, 'hasDrafts' | 'inlineDraftTarget'>;
    referenceActions: Pick<ReturnType<typeof useComposerReferenceActions>, 'openAttachmentByName'>;
    sendAvailability: Pick<ReturnType<typeof useComposerSendAvailability>, 'hasContent' | 'pendingFirstSend' | 'isPageWaiting'>;
    sessionScope: Pick<ReturnType<typeof useComposerSessionScope>, 'chatDraftIdentity' | 'newSessionDraftOpen' | 'newSessionDraft' | 'isBtwActive' | 'isBtwPanelVisible' | 'hasPendingForm' | 'currentSessionId' | 'currentSessionDirectoryForSync' | 'currentDirectory' | 'setReviewDialogOpen' | 'sessionFolder' | 'trustPausedDirectory' | 'btwComposerSessionId' | 'inputMode'>;
    queueState: Pick<ReturnType<typeof useComposerQueueState>, 'queuedMessages' | 'parentMessageQueueTarget' | 'followUpBehavior'>;
    draftTarget: Pick<ReturnType<typeof useComposerDraftTarget>, 'showDraftTargetSelectors' | 'messageWaitsForSpace' | 'unavailableDraftMachine'>;
    selection: Pick<ReturnType<typeof useComposerSelection>, 'currentAgentName' | 'effectiveBtwSelection' | 'agentStatus' | 'currentProviderId' | 'currentModelId'>;
    queueActions: Pick<ReturnType<typeof useComposerQueueActions>, 'handleQueuedMessageEdit' | 'handleQueuedMessageSend'>;
    sessionLifecycle: Pick<ReturnType<typeof useComposerSessionLifecycle>, 'sessionPhase' | 'currentSessionPhase' | 'autoReviewRunning' | 'handleOpenMobilePanel'>;
    editorActions: Pick<ReturnType<typeof useComposerEditorActions>, 'handleCycleThinking' | 'handleOpenThinkingPanel' | 'handleCycleAgent'>;
    referencePicker: Pick<ReturnType<typeof useComposerReferencePicker>, 'handleOpenAgentPanel'>;
};

export function useComposerRows({
    props, showAgentStatus, isLocalPrompt, draftText, editorState, i18n, preferences, mobileShell: mobile, inlineContext, referenceActions,
    sendAvailability, sessionScope, queueState, draftTarget, selection, queueActions, sessionLifecycle,
    editorActions, referencePicker,
}: Dependencies) {
    const { setMessage } = draftText;
    const { composerRef } = editorState;
    const { t } = i18n;
    const { isMobile } = preferences;
    const { mobileComposerExpanded, mobileShell } = mobile;
    const { hasDrafts, inlineDraftTarget } = inlineContext;
    const { openAttachmentByName } = referenceActions;
    const { hasContent, pendingFirstSend, isPageWaiting } = sendAvailability;
    const {
        newSessionDraftOpen, isBtwActive, isBtwPanelVisible, hasPendingForm, currentSessionId,
        currentSessionDirectoryForSync, currentDirectory, setReviewDialogOpen, sessionFolder,
        trustPausedDirectory, btwComposerSessionId, inputMode,
    } = sessionScope;
    const { queuedMessages, parentMessageQueueTarget, followUpBehavior } = queueState;
    const { showDraftTargetSelectors, messageWaitsForSpace, unavailableDraftMachine } = draftTarget;
    const { currentAgentName, effectiveBtwSelection, agentStatus, currentProviderId, currentModelId } = selection;
    const { handleQueuedMessageEdit, handleQueuedMessageSend } = queueActions;
    const { sessionPhase, currentSessionPhase, autoReviewRunning, handleOpenMobilePanel } = sessionLifecycle;
    const { handleCycleThinking, handleOpenThinkingPanel, handleCycleAgent } = editorActions;
    const { handleOpenAgentPanel } = referencePicker;

    const applyAssistSuggestion = React.useCallback((text: string) => {
        setMessage(text);
        if (isMobile && !mobileComposerExpanded) {
            mobileShell.expand();
        } else {
            requestAnimationFrame(() => composerRef.current?.focus());
        }
    }, [isMobile, mobileComposerExpanded, mobileShell, setMessage, composerRef]);

    const contextRows = hasDrafts ? (
        <ComposerContextRows draftTarget={inlineDraftTarget} isMobile={isMobile} onOpenAttachment={openAttachmentByName} surfaceActive={props.active ?? true} />
    ) : null;

    const suggestionHidden = hasContent || newSessionDraftOpen || isBtwActive || isBtwPanelVisible || queuedMessages.length > 0 || hasPendingForm;

    const suggestionRow = !isBtwActive ? (
        <SessionSuggestionChip
            sessionId={currentSessionId}
            directory={currentSessionDirectoryForSync ?? currentDirectory}
            hidden={suggestionHidden}
            onApply={applyAssistSuggestion}
        />
    ) : null;

    const doneHintRow = !isBtwActive && !newSessionDraftOpen ? (
        <SessionDoneHintRow
            sessionId={currentSessionId}
            directory={currentSessionDirectoryForSync ?? currentDirectory}
        />
    ) : null;

    const openReviewDialog = React.useCallback(() => setReviewDialogOpen(true), [setReviewDialogOpen]);

    const reviewHintRow = !isBtwActive && !newSessionDraftOpen && !isMobile ? (
        <SessionReviewHintRow
            sessionId={currentSessionId}
            directory={currentSessionDirectoryForSync ?? currentDirectory}
            onAIReview={openReviewDialog}
        />
    ) : null;

    const backgroundShellsRow = !isBtwActive && !newSessionDraftOpen ? (
        <BackgroundShellsStrip
            key={currentSessionId ?? ''}
            sessionId={currentSessionId}
            directory={currentSessionDirectoryForSync ?? currentDirectory}
        />
    ) : null;

    const worktreeSetupDirectory = currentSessionDirectoryForSync ?? currentDirectory ?? null;

    const worktreeSetupPending = useWorktreeBootstrapPending(isBtwActive ? null : worktreeSetupDirectory);

    const worktreeSetupRow = worktreeSetupPending
        ? <ComposerStatusStrip icon="loader-4" spin text={t('chat.worktreeSetup.running')} />
        : null;

    const creatingSession = Boolean(pendingFirstSend && !pendingFirstSend.sessionCreated && !worktreeSetupPending);

    const creatingSessionRow = useShownAfter(creatingSession, CREATING_SESSION_LINE_DELAY_MS)
        ? <ComposerStatusStrip icon="loader-4" spin text={t('chat.draft.creatingSession')} />
        : null;

    const spaceWaitRow = showDraftTargetSelectors && messageWaitsForSpace
        ? <ComposerStatusStrip icon="time" text={t('spaces.draft.queued')} />
        : null;

    const draftAttachmentNotesRow = newSessionDraftOpen && !currentSessionId && !isBtwActive ? <DraftAttachmentNotes /> : null;

    const machineUnavailableRow = showDraftTargetSelectors && unavailableDraftMachine !== null
        ? <ComposerStatusStrip icon="alert" text={t('chat.chatInput.machines.unavailable', { machine: unavailableDraftMachine })} />
        : null;

    const autoReviewRow = !isBtwActive && !newSessionDraftOpen ? <AutoReviewStrip /> : null;

    const prWatchRow = !isBtwActive && !newSessionDraftOpen ? <PullRequestWatchStrip key={`pr-watch:${currentSessionId ?? ''}`} sessionId={currentSessionId} /> : null;

    const extensionWaitRow = !isBtwActive && !newSessionDraftOpen ? <ExtensionWaitStrip sessionId={currentSessionId} /> : null;

    const goalRow = !isBtwActive ? (
        <SessionGoalRow
            sessionId={currentSessionId}
            directory={currentSessionDirectoryForSync ?? currentDirectory}
        />
    ) : null;

    const revertRow = !isBtwActive && !newSessionDraftOpen ? (
        <RevertedMessagesStrip
            sessionId={currentSessionId}
            directory={currentSessionDirectoryForSync ?? currentDirectory}
        />
    ) : null;

    const queueRow = !isBtwActive && !newSessionDraftOpen ? (
        <QueuedMessagesStrip
            target={parentMessageQueueTarget}
            composerAgentName={currentAgentName}
            onEditMessage={handleQueuedMessageEdit}
            onSendMessage={handleQueuedMessageSend}
        />
    ) : null;

    const folderMissingRow = sessionFolder.missing && currentSessionId && currentSessionDirectoryForSync && !isBtwActive && !newSessionDraftOpen
        ? <SessionFolderMissingRow sessionId={currentSessionId} directory={currentSessionDirectoryForSync} busy={sessionPhase !== 'idle'} />
        : null;

    const trustPausedRow = trustPausedDirectory && !folderMissingRow && !isBtwActive
        ? <SessionTrustPausedRow directory={trustPausedDirectory} />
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
    const agentStatusRow = agentStatusText ? <ComposerStatusStrip text={agentStatusText} /> : null;

    const persistentTopRows = folderMissingRow || trustPausedRow || worktreeSetupRow || creatingSessionRow || spaceWaitRow || machineUnavailableRow || goalRow || autoReviewRow || prWatchRow || extensionWaitRow || backgroundShellsRow || revertRow || queueRow || agentStatusRow ? (
        <div data-composer-persistent-rows="">
            {folderMissingRow}
            {trustPausedRow}
            {worktreeSetupRow}
            {creatingSessionRow}
            {spaceWaitRow}
            {machineUnavailableRow}
            {goalRow}
            {autoReviewRow}
            {prWatchRow}
            {extensionWaitRow}
            {backgroundShellsRow}
            {revertRow}
            {queueRow}
            {agentStatusRow}
        </div>
    ) : null;

    const draftKey = sessionScope.chatDraftIdentity ? getChatDraftIdentityKey(sessionScope.chatDraftIdentity) : null;
    const videoOffer = useComposerVideoOffer(composerRef, videoDraftKey(sessionScope.chatDraftIdentity, newSessionDraftOpen ? sessionScope.newSessionDraft.draftId : null));
    const composerTopRows = (
        <>
            {persistentTopRows}
            {draftAttachmentNotesRow}
            {doneHintRow}
            {reviewHintRow}
            {suggestionRow}
            {videoOffer && <AttachmentDownscaleRow offer={videoOffer} isMobile={isMobile} radius={preferences.chatInputRadius} />}
            <AttachmentUploadStrip draftKey={draftKey} isMobile={isMobile} />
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
        composerTopRows, contextRows, mobileModelAgentRow, videoPending: videoOffer !== undefined,
    };
}
