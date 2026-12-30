import React from 'react';
import { isChatActionUnavailable } from '@/components/connection/connectionRecovery';
import type { useI18n } from '@/lib/i18n';
import type { useComposerSessionScope } from './useComposerSessionScope';
import type { useComposerSessionLifecycle } from './useComposerSessionLifecycle';
import type { useComposerSendAvailability } from './useComposerSendAvailability';
import type { useComposerSelection } from './useComposerSelection';
import type { useComposerRuntime } from './useComposerRuntime';
import type { useComposerReferenceDrafts } from './useComposerReferenceDrafts';
import type { useComposerQueueState } from './useComposerQueueState';
import type { useComposerPreferences } from './useComposerPreferences';
import type { useComposerPermissionSettings } from './useComposerPermissionSettings';
import type { useComposerParallelRun } from './useComposerParallelRun';
import type { useComposerMentionAttachments } from './useComposerMentionAttachments';
import type { useComposerLanguage } from './useComposerLanguage';
import type { useComposerInlineContext } from './useComposerInlineContext';
import type { useComposerHistorySearchState } from './useComposerHistorySearchState';
import type { useComposerExpansion } from './useComposerExpansion';
import type { useComposerEditorState } from './useComposerEditorState';
import type { useComposerDraftText } from './useComposerDraftText';
import type { useComposerDraftHistory } from './useComposerDraftHistory';
import type { MobileComposerShell } from '../state/useMobileComposerShell';
import type { useComposerColumn } from './useComposerColumn';
import type { useComposerAttachmentWork } from './useComposerAttachmentWork';
import type { useComposerLargePasteState } from './useComposerLargePasteState';
import type { useComposerQueueActions } from './useComposerQueueActions';
import { beginPreparation, type ComposerSendHandlers } from './composerSendHandlers';
import { nextPaint } from '@/lib/timing/nextPaint';
import { isServerOwnedMessageQueue, type QueuedMessage } from '@/stores/messageQueueStore';
import { markQueuedSentByHand } from '@/stores/messageQueuePanels';
import { firstSendFiles, pendingForSubmission, submissionContext } from './submissionContext';
import { readEffortRevision } from '@/lib/modelEfforts';
import { DraftSendError, useSessionUIStore, type SendMessageOptions, type SentMessage } from '@/sync/session-ui-store';
import { captureChatDraftVisit } from '@/sync/draft-creation';
import { useSelectionStore } from '@/sync/selection-store';
import { isSessionModelChosen } from '@/sync/session-selection';
import { useInputStore } from '@/sync/input-store';
import { ascendingId } from '@/lib/opencode/ids';
import * as sessionActions from '@/sync/session-actions';
import { useInlineCommentDraftStore } from '@/stores/useInlineCommentDraftStore';
import { useSnippetsStore } from '@/stores/useSnippetsStore';
import { loadMagicPrompts } from '@/lib/magicPrompts';
import { captureRuntimeInstance, getRuntimeKey } from '@/lib/runtime-switch';
import { createChatDraftIdentity, getChatDraftIdentityKey, type ChatDraftIdentity } from '@/lib/chatDraftPersistence';
import { useBtwStore } from '@/stores/useBtwStore';
import { buildBtwSyntheticTexts, btwPendingComposerKey, preparePendingBtwSend, startBtwSession } from '@/lib/btw';
import { parseAgentMentions } from '@/lib/messages/agentMentions';
import { toast } from '@/components/ui';
import { isVSCodeRuntime } from '@/lib/desktop';
import { collectRunningActions, planRunningActionsNote } from '../../lib/runningActionsNote';
import { composerReferenceKey, guestComposerReference, toContextReference, withComposerReferences } from '../../composer/composerReferences';
import { connectedComposerReferences } from '../../composer/linkedReferenceDrafts';
import { markSharedPages, referencesLinkedIn, withSharedPageMarkers, withReferencesFromText } from '../../composer/referenceLinks';
import { type FormRequest } from '@/lib/opencode/model';
import { postTrackerSessionStarted } from '@/lib/trackers/sessionStatus';
import { trackerInstanceOfUrl } from '@/lib/trackers/matchTrackerUrl';
import { runGuestCommand } from '@/lib/guests/run-command';
import { useChatGuestScope } from '@/lib/guests/machine-scope-context';
import { routeGuestSlashCommand } from '../../composer/submit/guestCommands';
import { opencodeClient } from '@/lib/opencode/client';
import { buildSkillMentionInstruction } from '@/lib/skillMentionInstruction';
import { useAuthSessionStore } from '@/lib/runtime-auth-expiry';
import { trackUnconfirmedSend } from '@/lib/unconfirmedSends';
import { filterMissingInlineAttachments } from '../../composer/attachments/inlineMentionAttachments';
import { buildOutgoingMessage, buildShellCommand, expandCommentSnippets, expandOutgoingPartSnippets } from '../../composer/submit/buildOutgoingMessage';
import { buildCommandVariables, canRunCommand, findMagicPromptCommand, planLocalSlashCommand } from '../../composer/submit/slashCommands';
import { refuseSpaceModel, stoppedSpaceText } from './refuseSpaceModel';
import { stoppedSpaceOfTarget } from '@/lib/spaces/space-model-access';
import { useNodesStore } from '@/lib/locations/nodes-store';
import { unavailableMachineOf } from '../state/machineTargetOptions';
import { toSendModel } from '@/lib/spaces/space-send';
import { useSendWhenSpaceReady } from '@/hooks/useSendWhenSpaceReady';
import { useComposerSendScope, usePromptRecovery } from '@/hooks/useComposerSendScope';
import { useQueueActionScope } from '@/hooks/useQueueActionScope';
import { blockedSharedPage } from '../../sharePages/received/takeShareLink';
import { buildChatInputHistorySubmissions } from '../../inputHistory';
import type { ChatInputProps, SubmitOptions } from './chatInputProps';
import { runComposerActionCommand } from './runComposerActionCommand';
import { collectInlineSkillMentions } from './composerMentionTokens';
import { recordLinkedReferences } from './recordLinkedReferences';
import { handleComposerSendFailure } from './handleComposerSendFailure';
import { createComposerSubmitErrorMessage } from './createComposerSubmitErrorMessage';
import { saveComposerAttachments } from './saveAttachmentsHeldForSend';
import { worktreeVideoIntakeChanged } from './videoSubmission';
import { pendingVideoOffer, videoDraftKey } from './useComposerFileIntake';
import { directAttachmentInputs } from '@/sync/model-attachment-paths';
import { settleBeforeSend } from './settleBeforeSend';
import { isShownDraft, keepPresetText } from './keepPresetText';

type Submission = SubmitOptions & Pick<SendMessageOptions, 'isCurrentDraft'>;

type Dependencies = {
    i18n: Pick<ReturnType<typeof useI18n>, 't'>;
    attachmentWork: Pick<ReturnType<typeof useComposerAttachmentWork>, 'waitForPendingAttachments'>;
    largePasteState: Pick<ReturnType<typeof useComposerLargePasteState>, 'largeTextPasteOffer'>;
    draftText: Pick<ReturnType<typeof useComposerDraftText>, 'confirmedMentionsRef' | 'setMessage' | 'currentChatDraftIdentityRef' | 'composerText'>;
    historySearchState: Pick<ReturnType<typeof useComposerHistorySearchState>, 'setPromptHistorySearch'>;
    editorState: Pick<ReturnType<typeof useComposerEditorState>, 'composerRef'>;
    column: Pick<ReturnType<typeof useComposerColumn>, 'openTimelineDialog'>;
    sending: Pick<ReturnType<typeof useSessionUIStore.getState>, 'sendMessage'>;
    inlineContext: Pick<ReturnType<typeof useComposerInlineContext>, 'isMobileCommentOpen' | 'hasDrafts' | 'attachmentsToSend' | 'inlineDraftTarget' | 'consumeDrafts'>;
    sendHandlers: Pick<ComposerSendHandlers, 'handleSubmitRef' | 'handleQueueMessageRef' | 'preparationsRef'>;
    sendAvailability: Pick<ReturnType<typeof useComposerSendAvailability>, 'pendingFirstSend' | 'composerQueuedMessages' | 'getCurrentInputSnapshot' | 'hasQueuedMessages'>;
    sessionScope: Pick<ReturnType<typeof useComposerSessionScope>, 'isBtwActive' | 'currentSessionId' | 'btwPanel' | 'newSessionDraftOpen' | 'newSessionDraft' | 'btwDirectory' | 'currentSessionDirectoryForSync' | 'currentDirectory' | 'attachedFiles' | 'inputMode' | 'btwSessionId' | 'activeRuntimeKey' | 'chatDraftIdentity' | 'immediateBtwSubmitRef' | 'sendHeldByMissingFolder' | 'setReviewDialogOpen' | 'consumePendingSyntheticParts' | 'isPromotedBtwSession' | 'projectActionsRef' | 'clearAttachedFiles' | 'btwComposerSessionId' | 'sessionFolder' | 'spaceTarget' | 'snippetDirectory'>;
    parallelRun: Pick<ReturnType<typeof useComposerParallelRun>, 'parallel'>;
    sessionLifecycle: Pick<ReturnType<typeof useComposerSessionLifecycle>, 'sessionPhase' | 'autoReviewRunning'>;
    queueState: Pick<ReturnType<typeof useComposerQueueState>, 'messageQueueTarget' | 'takeForSend'>;
    selection: Pick<ReturnType<typeof useComposerSelection>, 'effectiveBtwSelection' | 'currentProviderId' | 'currentModelId' | 'currentAgentName' | 'currentVariant' | 'mailboxTarget' | 'currentModelMetadata' | 'btwModelMetadata'>;
    language: Pick<ReturnType<typeof useComposerLanguage>, 'readSessionMentionsBeforeSend' | 'guestCommands' | 'availableSkills' | 'linkedReferences' | 'referenceLinksIn' | 'sessionMentionsIn' | 'setOpenSharedPageKey'>;
    preferences: Pick<ReturnType<typeof useComposerPreferences>, 'isMobile'>;
    expansion: Pick<ReturnType<typeof useComposerExpansion>, 'setExpandedInput'>;
    permissionSettings: Pick<ReturnType<typeof useComposerPermissionSettings>, 'pendingBtwPermissionMode'>;
    runtime: Pick<ReturnType<typeof useComposerRuntime>, 'runtimeTrackers'>;
    draftHistory: Pick<ReturnType<typeof useComposerDraftHistory>, 'handoffDraft' | 'restoreDraft' | 'updateAwayDraft' | 'persistDraftImmediately' | 'clearDraft' | 'messageHistory' | 'migrateDraft'>;
    mobileShell: { mobileShell: Pick<MobileComposerShell, 'holdSend'> };
    props: Pick<ChatInputProps, 'scrollToBottom'>;
    mentionAttachments: Pick<ReturnType<typeof useComposerMentionAttachments>, 'prepareReadOnSendMentions' | 'mentionableAgents' | 'extractInlineFileMentions' | 'sanitizeAttachmentsForSend'>;
    referenceDrafts: Pick<ReturnType<typeof useComposerReferenceDrafts>, 'updateLinkedReferencesFor'>;
    queueActions: Pick<ReturnType<typeof useComposerQueueActions>, 'restoreQueuedToDraft'>;
};

export function useComposerSubmission({
    i18n, attachmentWork, largePasteState, draftText, historySearchState, editorState, column, sending, inlineContext,
    sendHandlers, sendAvailability, sessionScope, parallelRun, sessionLifecycle, queueState, selection,
    language, preferences, expansion, permissionSettings, runtime, draftHistory, mobileShell: mobile, props,
    mentionAttachments, referenceDrafts, queueActions,
}: Dependencies) {
    const { t } = i18n;
    const chatScope = useChatGuestScope();
    const { waitForPendingAttachments } = attachmentWork;
    const { largeTextPasteOffer } = largePasteState;
    const { confirmedMentionsRef, setMessage, currentChatDraftIdentityRef, composerText } = draftText;
    const { setPromptHistorySearch } = historySearchState;
    const { composerRef } = editorState;
    const { openTimelineDialog } = column;
    const { sendMessage } = sending;
    const { isMobileCommentOpen, hasDrafts, attachmentsToSend, inlineDraftTarget } = inlineContext;
    const { handleSubmitRef, handleQueueMessageRef, preparationsRef } = sendHandlers;
    const { pendingFirstSend, composerQueuedMessages, getCurrentInputSnapshot, hasQueuedMessages } = sendAvailability;
    const {
        isBtwActive, currentSessionId, btwPanel, newSessionDraftOpen, newSessionDraft, btwDirectory,
        currentSessionDirectoryForSync, currentDirectory, attachedFiles, inputMode: composerMode, btwSessionId,
        activeRuntimeKey, chatDraftIdentity, immediateBtwSubmitRef, sendHeldByMissingFolder,
        setReviewDialogOpen, isPromotedBtwSession, projectActionsRef,
        clearAttachedFiles, btwComposerSessionId, sessionFolder, spaceTarget, snippetDirectory,
    } = sessionScope;
    const { parallel } = parallelRun;
    const { sessionPhase, autoReviewRunning } = sessionLifecycle;
    const { messageQueueTarget, takeForSend } = queueState;
    const {
        effectiveBtwSelection, currentProviderId, currentModelId, currentAgentName, currentVariant,
        mailboxTarget,
    } = selection;
    const {
        readSessionMentionsBeforeSend, guestCommands, availableSkills, linkedReferences,
        referenceLinksIn, sessionMentionsIn,
    } = language;
    const { isMobile } = preferences;
    const { holdSend } = mobile.mobileShell;
    const { setExpandedInput } = expansion;
    const { pendingBtwPermissionMode } = permissionSettings;
    const { runtimeTrackers } = runtime;
    const { handoffDraft, restoreDraft, updateAwayDraft, persistDraftImmediately, clearDraft, messageHistory, migrateDraft } = draftHistory;
    const { scrollToBottom } = props;
    const { prepareReadOnSendMentions, mentionableAgents, extractInlineFileMentions, sanitizeAttachmentsForSend } = mentionAttachments;
    const { updateLinkedReferencesFor } = referenceDrafts;
    const { restoreQueuedToDraft } = queueActions;

    const submitComposerRef = React.useRef<(options: Submission | undefined, endPreparation: () => void) => Promise<void>>(async () => {});
    const draftKey = chatDraftIdentity ? getChatDraftIdentityKey(chatDraftIdentity) : null;
    const recoverPrompt = usePromptRecovery(composerMode === 'shell' ? draftKey : null);
    const captureMode = useComposerSendScope(composerMode, newSessionDraftOpen ? newSessionDraft.draftId : undefined);
    const draftScope = useQueueActionScope(draftKey);
    const startSpace = useSendWhenSpaceReady({
        draftKey, spaceTarget, isBtwActive, handleSubmitRef,
        shown: toSendModel(isBtwActive ? effectiveBtwSelection.model : { providerId: currentProviderId, modelId: currentModelId }),
    });

    const getSubmitErrorMessage = createComposerSubmitErrorMessage(t);
    const keepPreset = (options?: SubmitOptions) => keepPresetText(options, { own: chatDraftIdentity, shown: currentChatDraftIdentityRef.current, text: () => getCurrentInputSnapshot().message, setMessage, updateAwayDraft });
    const submitComposer = async (options: Submission | undefined, endPreparation: () => void) => {
        const isCurrentDraft = options?.isCurrentDraft;
        const staleDraft = () => isCurrentDraft?.() === false;
        const queuedOnly = options?.queuedOnly ?? false;
        const inputMode = queuedOnly ? 'normal' : composerMode;
        const modeSignal = captureMode();
        const draftSignal = draftScope.current;
        if (!modeSignal || modeSignal.aborted || staleDraft()) return;
        const submitRuntimeKey = getRuntimeKey();
        const isSubmitRuntime = captureRuntimeInstance();
        const canContinue = () => isSubmitRuntime() && !staleDraft() && (queuedOnly || !modeSignal.aborted);
        const intakeCurrent = () => !draftSignal?.aborted && canContinue()
            && (queuedOnly || inputMode === 'shell' || !newSessionDraftOpen || !worktreeVideoIntakeChanged(newSessionDraft, chatDraftIdentity));
        if (isChatActionUnavailable() || isMobileCommentOpen()) return;
        if (useAuthSessionStore.getState().state !== 'ok') {
            toast.error(t('sessionAuth.expired.sendBlocked'));
            return;
        }
        if (newSessionDraftOpen && newSessionDraft.target !== 'chat' && unavailableMachineOf(useNodesStore.getState().nodes, useNodesStore.getState().loaded, newSessionDraft.directoryOverride, '') !== null) return;
        if (options?.startedInDraft !== undefined && options.startedInDraft !== draftKey) return;
        if (options?.spaceSendModel && !queuedOnly && options.presetText === undefined && options.composerTextAtStart !== composerText.get()) return;
        if (!options?.queuedOnly && (largeTextPasteOffer || pendingVideoOffer(composerRef, videoDraftKey(chatDraftIdentity, newSessionDraftOpen ? newSessionDraft.draftId : null)))) {
            return keepPreset(options);
        }
        const pendingQueueItem = options?.pendingQueueItem;
        const pendingPartsAtStart = pendingForSubmission(mailboxTarget, !!isCurrentDraft && inputMode === 'normal');
        const composerTextAtStart = options?.composerTextAtStart ?? composerText.get();
        const resumed = { ...options, startedInDraft: draftKey, composerTextAtStart };
        const input = await settleBeforeSend({ comments: hasDrafts && !parallel.isActive && !queuedOnly && inputMode === 'normal' ? { target: inlineDraftTarget, attachments: chatDraftIdentity, t, panelAsked: options?.panelAsked } : null, composerRef, holdSend: isMobile ? holdSend : null });
        if (input === 'gone' || !isSubmitRuntime()) return;
        if (input === 'held' || (input === 'waited' && !isShownDraft(chatDraftIdentity, currentChatDraftIdentityRef.current))) return keepPreset(resumed);
        if (!intakeCurrent()) return;
        if (input === 'waited') return submitComposerRef.current({ ...resumed, panelAsked: true }, endPreparation);
        if (input === 'read') {
            return submitComposerRef.current({ ...options, startedInDraft: draftKey }, endPreparation);
        }
        const attachmentsWerePending = await waitForPendingAttachments();
        if (isChatActionUnavailable() || !intakeCurrent() || (pendingQueueItem && !pendingQueueItem.isCurrent())) return;
        if (attachmentsWerePending) {
            return submitComposerRef.current(resumed, endPreparation);
        }
        if (isBtwActive && currentSessionId && (btwPanel.creating || useBtwStore.getState().byParent[currentSessionId]?.pendingSend)) return;
        if (pendingFirstSend) return;
        if (!options?.queuedOnly) {
            const message = options?.presetText ?? getCurrentInputSnapshot().message;
            const blocked = blockedSharedPage(message, linkedReferences);
            if (blocked) {
                language.setOpenSharedPageKey(blocked);
                toast.error(t('chat.sharedPage.chip.blocked'));
                return;
            }
            if (parallel.isActive) {
                if (parallel.runCount >= 2) await parallel.launch(inputMode, modeSignal, newSessionDraft);
                return;
            }
        }
        const queuedMessageId = options?.queuedMessageId;
        const delivery = options?.delivery === 'steer' && sessionPhase !== 'idle' ? 'steer' : undefined;
        const capturedTarget = messageQueueTarget;
        const capturedDraftSnapshot = newSessionDraftOpen ? { ...newSessionDraft } : null;
        const takesQueue = hasQueuedMessages && (queuedOnly || (inputMode !== 'shell' && options?.delivery !== 'steer'));
        const queuedProjection = !takesQueue ? [] : queuedMessageId
            ? composerQueuedMessages.filter((message) => message.id === queuedMessageId)
            : composerQueuedMessages;
        const capturedSendConfig = queuedOnly ? pendingQueueItem?.sendConfig ?? queuedProjection[0]?.sendConfig : undefined;
        const providerIdToSend = capturedSendConfig?.providerID ?? (isBtwActive ? effectiveBtwSelection.model?.providerId : currentProviderId);
        const modelIdToSend = capturedSendConfig?.modelID ?? (isBtwActive ? effectiveBtwSelection.model?.modelId : currentModelId);
        const agentNameToSend = capturedSendConfig?.agent ?? (isBtwActive ? effectiveBtwSelection.agent : currentAgentName);
        const variantToSend = capturedSendConfig?.variant ?? (isBtwActive ? effectiveBtwSelection.variant : currentVariant);
        const sendSessionId = isBtwActive ? btwSessionId : currentSessionId;
        const agentPick = sendSessionId ? useSelectionStore.getState().getSessionAgentPick(sendSessionId) : null;
        const keepSessionModel = capturedSendConfig
            ? capturedSendConfig.keepSessionModel === true
            : Boolean(sendSessionId && providerIdToSend && modelIdToSend && !isSessionModelChosen(sendSessionId, providerIdToSend, modelIdToSend)
                && !(agentPick && agentPick === agentNameToSend));
        const effortRevision = providerIdToSend && modelIdToSend
            ? readEffortRevision(providerIdToSend, modelIdToSend)
            : undefined;
        const magicPromptDirectory = isBtwActive
            ? btwDirectory ?? currentSessionDirectoryForSync ?? currentDirectory
            : capturedTarget || !capturedDraftSnapshot
                ? capturedTarget?.directory ?? currentDirectory
                : capturedDraftSnapshot.target === 'chat'
                    ? null
                    : capturedDraftSnapshot.bootstrapPendingDirectory ?? capturedDraftSnapshot.directoryOverride ?? currentDirectory;
        const inputSnapshot = queuedOnly ? { message: '', hasContent: false } : options?.presetText != null
            ? {
                message: options.presetText,
                hasContent: options.presetText.trim().length > 0 || hasDrafts,
            }
            : getCurrentInputSnapshot();
        const takenComposerText = options?.presetText != null ? composerTextAtStart : inputSnapshot.message;
        if (queuedOnly && autoReviewRunning) return;
        if (queuedOnly) {
            if (!currentSessionId || (!pendingQueueItem && !composerQueuedMessages.some((message) => !queuedMessageId || message.id === queuedMessageId))) return;
        } else if ((!inputSnapshot.hasContent && !takesQueue) || (!currentSessionId && !newSessionDraftOpen)) {
            return;
        }

        let commandPlan = !queuedOnly && inputSnapshot.hasContent
            ? planLocalSlashCommand(inputSnapshot.message, inputMode, hasDrafts, Boolean(currentSessionId))
            : null;
        if (commandPlan?.kind === 'prompt') {
            const magicCommand = findMagicPromptCommand(commandPlan.command.name);
            const commandIsAvailable = commandPlan.command.name === 'btw'
                ? Boolean(currentSessionId)
                : magicCommand !== null && canRunCommand(magicCommand, {
                    hasSession: Boolean(currentSessionId),
                    hasDraft: newSessionDraftOpen,
                });
            if (!commandIsAvailable) commandPlan = null;
        }
        if (commandPlan?.command.name === 'handoff-review' && (isMobile || isVSCodeRuntime())) commandPlan = null;
        const guestRoute = !queuedOnly && !isBtwActive && inputSnapshot.hasContent
            ? routeGuestSlashCommand(inputSnapshot.message, inputMode, guestCommands)
            : null;
        const stoppedSpace = spaceTarget ? stoppedSpaceOfTarget(spaceTarget) : null;
        const shell = inputMode === 'shell';
        const captureContext = () => submissionContext(chatDraftIdentity, draftKey, mailboxTarget,
            shell || queuedOnly ? null : inlineDraftTarget, shell || isBtwActive || queuedOnly ? [] : pendingPartsAtStart, !!isCurrentDraft);
        const chatContext = isCurrentDraft && captureContext();
        const textBeforePreparation = composerText.get();
        const chatFiles = isCurrentDraft && firstSendFiles(chatDraftIdentity, attachedFiles, capturedDraftSnapshot);
        if (!stoppedSpace && !queuedOnly && inputMode === 'normal' && commandPlan?.kind !== 'action' && !guestRoute) {
            if (sessionFolder.missing && sessionFolder.confirmed && sendHeldByMissingFolder()) return;
            const model = isBtwActive ? selection.btwModelMetadata : selection.currentModelMetadata;
            const signal = draftSignal ? AbortSignal.any([modeSignal, draftSignal]) : modeSignal;
            const held = await saveComposerAttachments(sessionScope, messageQueueTarget?.directory, attachmentsToSend(inputSnapshot.message), t, directAttachmentInputs(model), composerText,
                { modeSignal: signal, isCurrentDraft, prepared: chatFiles?.prepared });
            if (held === 'stopped' || signal.aborted || !canContinue()) return;
            if (held === 'saved' && !chatFiles?.outgoing) return isCurrentDraft ? undefined : submitComposerRef.current(resumed, endPreparation);
        }
        if (!stoppedSpace && !shell && !queuedOnly && (!(await readSessionMentionsBeforeSend(inputSnapshot.message)) || !canContinue())) return;

        if (commandPlan?.kind === 'prompt' && commandPlan.command.name === 'btw' && currentSessionId) {
            const targetComposerId = btwSessionId ?? btwPendingComposerKey(currentSessionId);
            const targetIdentity = createChatDraftIdentity(
                activeRuntimeKey,
                btwDirectory ?? currentSessionDirectoryForSync ?? currentDirectory,
                targetComposerId,
            );
            const argument = commandPlan.command.argument.trim();
            endPreparation();
            handoffDraft(targetIdentity, isBtwActive ? argument : argument || null);
            useInputStore.getState().moveAttachedFiles(chatDraftIdentity, targetIdentity);
            if (argument && targetIdentity) immediateBtwSubmitRef.current = { identity: targetIdentity, text: argument };
            if (btwSessionId) {
                useBtwStore.getState().setPanelState(currentSessionId, { collapsed: false });
                return;
            }
            useBtwStore.getState().setPanelState(currentSessionId, { pending: true, creating: false, collapsed: false });
            return;
        }

        if (useAuthSessionStore.getState().state !== 'ok') return;

        if (sendHeldByMissingFolder()) return;

        const confirmedMentionsSnapshot = new Set(confirmedMentionsRef.current);
        const recoverInput = (target: ChatDraftIdentity | null, restore: () => void) => {
            if (shell || !target) restore();
            else recoverPrompt(getChatDraftIdentityKey(target), restore);
        };
        const restoreComposerText = (target: ChatDraftIdentity | null = chatDraftIdentity) => {
            if (queuedOnly || !inputSnapshot.message) return;
            recoverInput(target, () => restoreDraft(target, inputSnapshot.message, confirmedMentionsSnapshot));
        };

        if (guestRoute) {
            endPreparation();
            clearDraft(chatDraftIdentity, takenComposerText);
            messageHistory.reset();
            setPromptHistorySearch(null);
            const outcome = await runGuestCommand(guestRoute, chatScope).catch(() => ({ ok: false, reason: 'unavailable' } as const));
            if (!outcome.ok || !outcome.item) restoreComposerText();
            if (!isSubmitRuntime() || staleDraft()) return;
            if (outcome.ok) {
                if (outcome.item) {
                    const reference = guestComposerReference(outcome.item);
                    updateLinkedReferencesFor(chatDraftIdentity, (current) => withComposerReferences(current, [reference]));
                } else {
                    toast.info(t('chat.chatInput.toast.guestCommandNothing', { name: guestRoute.entry.guestName }));
                }
                return;
            }
            toast.error(outcome.reason === 'error'
                ? t('chat.chatInput.toast.guestCommandFailed', { command: guestRoute.entry.command.name, reason: outcome.message })
                : t('chat.chatInput.toast.guestCommandUnavailable', { name: guestRoute.entry.guestName }));
            return;
        }

        const sendModel = toSendModel({ providerId: providerIdToSend, modelId: modelIdToSend });
        if (stoppedSpace) {
            toast.error(stoppedSpaceText(t, stoppedSpace.reason), stoppedSpace.start ? {
                action: {
                    label: t(sendModel ? 'spaces.actions.startAndSend' : 'spaces.actions.start'),
                    onClick: () => startSpace(stoppedSpace.spaceId, sendModel, { ...options, composerTextAtStart }, modeSignal, isSubmitRuntime),
                },
            } : undefined);
            return;
        }

        if (!providerIdToSend || !modelIdToSend) {
            console.warn('Cannot send message: provider or model not selected');
            toast.error(t('chat.chatInput.toast.noModelSelected'));
            return;
        }

        if (spaceTarget && refuseSpaceModel(t, spaceTarget, options?.spaceSendModel?.providerId ?? providerIdToSend)) return;

        const heldModel = options?.spaceSendModel;
        if (heldModel && (heldModel.providerId !== providerIdToSend || heldModel.modelId !== modelIdToSend)) {
            toast.error(t('spaces.draft.modelChanged'));
            return;
        }

        if (!canContinue()) return;
        if (currentSessionId && !queuedOnly && autoReviewRunning && !isBtwActive && !commandPlan) {
            if (draftSignal?.aborted) return;
            endPreparation();
            void handleQueueMessageRef.current(draftKey, options?.panelAsked);
            return;
        }

        let deferredQuestions: readonly FormRequest[] = [];
        if (isChatActionUnavailable()) return;
        if (currentSessionId && !queuedOnly && !isBtwActive && !commandPlan) {
            const [deniedPermissions, forms] = await Promise.all([
                sessionActions.dismissOpenPermissionsForSession(currentSessionId),
                sessionActions.dismissOpenFormsForSession(currentSessionId, { deferQuestions: inputMode !== 'shell' }),
            ]);
            if (!canContinue()) return;
            if ((deniedPermissions || forms.dismissed) && delivery !== 'steer' && forms.deferred.length === 0) {
                if (draftSignal?.aborted) return;
                endPreparation();
                void handleQueueMessageRef.current(draftKey, options?.panelAsked);
                return;
            }
            deferredQuestions = forms.deferred;
        }

        if (commandPlan?.kind === 'action' && currentSessionId) {
            endPreparation();
            await runComposerActionCommand({
                setMessage, confirmedMentionsRef, persistDraftImmediately, chatDraftIdentity, messageHistory,
                setPromptHistorySearch, isBtwActive, setExpandedInput, isMobile, composerRef,
                currentSessionId, scrollToBottom, openTimelineDialog, setReviewDialogOpen, currentProviderId,
                currentModelId, currentAgentName, currentVariant, t, currentDirectory, getSubmitErrorMessage,
                commandPlan, capturedSendConfig, restoreComposerText,
            });
            return;
        }

        let sendMessageOptions: SendMessageOptions | undefined;
        if (isBtwActive && btwSessionId && btwDirectory) {
            sendMessageOptions = {
                target: { runtimeKey: submitRuntimeKey, sessionId: btwSessionId, directory: btwDirectory },
                sessionId: btwSessionId,
                directory: btwDirectory,
            };
        } else if (capturedTarget || capturedDraftSnapshot || delivery) {
            sendMessageOptions = {};
            if (capturedTarget) sendMessageOptions.target = capturedTarget;
            if (capturedDraftSnapshot) sendMessageOptions.draftSnapshot = capturedDraftSnapshot;
        }
        if (delivery && sendMessageOptions) sendMessageOptions.delivery = delivery;
        sendMessageOptions = {
            ...sendMessageOptions,
            isCurrentRuntime: isSubmitRuntime,
            userInitiated: true,
            recordEffort: !isBtwActive && !queuedOnly,
            effortRevision,
            keepSessionModel,
            ...(keepSessionModel && !queuedOnly && inputSnapshot.hasContent && { shownModelFallback: true }),
            keepSessionAgent: capturedSendConfig?.keepSessionAgent === true,
        };
        let sent: SentMessage | undefined;
        if (!currentSessionId || deferredQuestions.length > 0) sendMessageOptions.onSent = (route) => { sent = route; };

        const canReadMentions = () => canContinue() && !isChatActionUnavailable();
        const readOnSendMentions = shell || queuedOnly ? null : await prepareReadOnSendMentions(
            !isBtwActive && !queuedOnly && inputSnapshot.hasContent ? [inputSnapshot.message] : [],
            new Set([
                ...attachedFiles.map((attachment) => attachment.filename),
                ...queuedProjection.flatMap((queued) => queued.attachments?.map((attachment) => attachment.filename) ?? []),
            ]),
            canReadMentions,
            attachedFiles,
        );
        if (!canReadMentions() || readOnSendMentions?.status === 'cancelled') return;
        if (readOnSendMentions?.status === 'failed') {
            toast.error(t('chat.chatInput.toast.attachNamedFailed', { name: readOnSendMentions.filename }));
            return;
        }
        const preparedMentions = readOnSendMentions?.prepared;

        let queuedMessagesToSend: QueuedMessage[] = [];
        if (capturedTarget && (takesQueue || pendingQueueItem) && !commandPlan) {
            try {
                queuedMessagesToSend = await takeForSend(capturedTarget, queuedMessageId, pendingQueueItem);
            } catch (error) {
                console.warn('[queue] failed to take queued messages for sending:', error);
                toast.error(t('chat.queuedMessage.toast.takeFailed'));
                return;
            }
            if (queuedOnly && queuedMessagesToSend.length === 0) return;
            if (!canContinue()) return restoreQueuedToDraft(queuedMessagesToSend, submitRuntimeKey);
            const queuedGoal = queuedMessagesToSend.find((queued) => queued.goal)?.goal;
            if (queuedGoal || queuedOnly) {
                sendMessageOptions = { ...sendMessageOptions, queuedGoal: queuedGoal ?? null };
            }
            if (!isServerOwnedMessageQueue() && queuedMessagesToSend.length > 0) {
                const queuedIds = queuedMessagesToSend.map(({ id }) => id);
                const { onSent } = sendMessageOptions;
                sendMessageOptions = { ...sendMessageOptions, onSent: (sentMessage) => {
                    onSent?.(sentMessage);
                    if (sentMessage.route !== 'shell') void markQueuedSentByHand(queuedIds).catch(console.warn);
                } };
            }
        }

        const sentAttachedFiles = shell || queuedOnly ? [] : chatFiles?.outgoing ?? attachmentsToSend(inputSnapshot.message);
        const historySubmissions = buildChatInputHistorySubmissions({
            inputMode,
            queuedMessages: isServerOwnedMessageQueue() ? [] : queuedMessagesToSend,
            composerText: inputSnapshot.message,
            references: isBtwActive ? [] : referencesLinkedIn(inputSnapshot.message, linkedReferences),
            composerAttachments: sentAttachedFiles,
            includeComposer: !queuedOnly && inputSnapshot.hasContent,
        });
        if (historySubmissions?.length) sendMessageOptions = { ...sendMessageOptions, historySubmissions };

        const { syntheticParts, drafts, restore: restoreConsumedContext } = chatContext ?? captureContext();
        if (!shell) queuedMessagesToSend = queuedMessagesToSend.map((queued) => ({
            ...queued, context: queued.context?.map((part) => part.kind === 'synthetic' ? { ...part, id: part.id ?? ascendingId('msg') } : part),
        }));
        const restoreTakenMessages = () => restoreQueuedToDraft(queuedMessagesToSend, submitRuntimeKey);
        const restoreConsumedInput = () => {
            restoreConsumedContext();
            restoreComposerText();
            if (!queuedOnly && attachedFiles.length > 0) {
                recoverInput(chatDraftIdentity, () => useInputStore.getState().restoreAttachedFiles(attachedFiles, chatDraftIdentity));
            }
        };

        const availableSkillNames = new Set(
            availableSkills.map((skill) => skill.name),
        );

        const canExpand = () => isSubmitRuntime() && !staleDraft();
        const expandSnippetText = async (text: string) => (canExpand() ? useSnippetsStore.getState().expandText(text, snippetDirectory) : text);
        const expandedDrafts = await expandCommentSnippets(drafts, expandSnippetText);
        if (!canContinue()) { restoreConsumedContext(); restoreTakenMessages(); return; }

        const sentComposerText = !queuedOnly && !isBtwActive && inputSnapshot.hasContent ? inputSnapshot.message : '';
        const linkedReferencesToSend = shell || queuedOnly ? [] : markSharedPages(withReferencesFromText(referencesLinkedIn(sentComposerText, connectedComposerReferences(linkedReferences)), referenceLinksIn(sentComposerText)));

        const outgoing = shell ? buildShellCommand(inputSnapshot.message) : buildOutgoingMessage({
            queued: queuedMessagesToSend,
            composerText: !queuedOnly && inputSnapshot.hasContent ? withSharedPageMarkers(inputSnapshot.message, linkedReferencesToSend) : null,
            composerAttachments: sentAttachedFiles,
            inlineComments: expandedDrafts,
            synthetic: [
                ...buildBtwSyntheticTexts({ isBtwActive, isPromotedBtwSession }).map((text) => ({ text })),
                ...syntheticParts,
            ],
            references: isBtwActive ? [] : linkedReferencesToSend.map(toContextReference).concat(
                !queuedOnly && inputSnapshot.hasContent ? sessionMentionsIn(inputSnapshot.message) : [],
            ),
        }, {
            parseAgentMention: (text) => {
                if (isBtwActive) return { text };
                return { text, agentName: parseAgentMentions(text, mentionableAgents()) };
            },
            extractFileMentions: (text) => {
                if (isBtwActive || !preparedMentions) return { text, attachments: [] };
                const { sanitizedText, attachments } = extractInlineFileMentions(text, preparedMentions, attachedFiles);
                return { text: sanitizedText, attachments };
            },
            sanitizeAttachments: sanitizeAttachmentsForSend,
            collectSkillNames: (text) => collectInlineSkillMentions(text, availableSkillNames),
        });

        let primaryText = outgoing.primaryText;
        const { primaryAttachments, additionalParts, agentMentionName, skillNames } = outgoing;

        if (outgoing.isEmpty) { restoreConsumedContext(); restoreTakenMessages(); return; }

        const actionsNote = shell || queuedOnly || isBtwActive ? null : planRunningActionsNote(currentSessionId ?? null, collectRunningActions(projectActionsRef.current));
        if (actionsNote?.text) additionalParts.push({ text: actionsNote.text, synthetic: true });

        if (skillNames.length > 0) {
            sendMessageOptions = {
                ...sendMessageOptions,
                skills: { names: skillNames, instructionFor: buildSkillMentionInstruction },
            };
        }

        // external: #3898 OpenCode rejects the entire prompt when an inline file mention does not exist.
        const sendableAttachments = shell ? [] : (await filterMissingInlineAttachments(primaryAttachments, opencodeClient)).sendable;
        if (!canContinue()) { restoreConsumedContext(); restoreTakenMessages(); return; }
        let unconfirmedSend: ReturnType<typeof trackUnconfirmedSend> | undefined;
        let cleared = false;
        const clearInput = (id?: string, directory?: string) => {
            endPreparation();
            if (queuedOnly) return;
            chatContext?.accept();
            if (!isBtwActive && chatDraftIdentity && inputSnapshot.message) {
                unconfirmedSend = trackUnconfirmedSend({
                    identity: chatDraftIdentity, text: inputSnapshot.message, confirmedMentions: confirmedMentionsSnapshot,
                    attachmentNames: sentAttachedFiles.map((file) => file.filename),
                });
                if (sendMessageOptions) sendMessageOptions.progress = unconfirmedSend.progress;
                if (id && directory) unconfirmedSend.progress.sessionMinted(id, directory);
            }
            cleared = true;
            clearDraft(chatDraftIdentity, takenComposerText);
            messageHistory.reset();
            setPromptHistorySearch(null);
            if (attachedFiles.length && chatFiles?.current() !== false) clearAttachedFiles(chatDraftIdentity);
            if (!isBtwActive) setExpandedInput(false);
        };
        if (chatContext) {
            sendMessageOptions.isCurrentDraft = () => canContinue() && useAuthSessionStore.getState().state === 'ok'
                && chatContext.current() && textBeforePreparation === composerText.get()
                && chatFiles?.current() !== false;
            sendMessageOptions.onDraftAccepted = clearInput;
        } else clearInput();
        if (isMobile) composerRef.current?.blur();

        const recoverSend = (error: unknown) => {
            if (chatContext && !cleared) {
                if (sendMessageOptions?.isCurrentDraft?.()) {
                    keepPreset(options);
                    toast.error(getSubmitErrorMessage(error, t('chat.chatInput.toast.messageSendFailed')));
                }
                return;
            }
            handleComposerSendFailure(error, {
                currentChatDraftIdentityRef, handoffDraft, chatDraftIdentity, composerText, restoreDraft, t,
                sessionFolder, isBtwActive, submitRuntimeKey, restoreConsumedContext, restoreComposerText, recoverInput,
                allAttachments: queuedOnly ? [] : chatFiles ? chatFiles.originals : shell ? attachedFiles : [...sendableAttachments, ...additionalParts.flatMap(p => p.attachments ?? [])],
            });
        };
        const sendPrompt = (text: string, parts: typeof additionalParts) => sendMessage(text, providerIdToSend, modelIdToSend,
            agentNameToSend, sendableAttachments, agentMentionName, parts.length ? parts : undefined, variantToSend, inputMode, sendMessageOptions);
        if (commandPlan?.kind === 'prompt') {
            const { name: commandName, argument } = commandPlan.command;

            const command = findMagicPromptCommand(commandName);
            if (command) {
                const variables = buildCommandVariables(command, argument, sendSessionId);
                try {
                    await sessionActions.waitForConnectionOrThrow();
                    if (staleDraft()) return;
                    const prompts = await loadMagicPrompts(magicPromptDirectory);
                    const visibleText = prompts.render(command.visiblePrompt, variables.visible);
                    const instructionsText = prompts.render(command.instructionsPrompt, variables.instructions);
                    if (sendMessageOptions.isCurrentDraft?.() === false) return;
                    scrollToBottom?.();
                    await sendPrompt(visibleText, [...additionalParts, { text: instructionsText, synthetic: true }]);
                    if (currentSessionId) actionsNote?.commit(currentSessionId);
                } catch (error) {
                    if (error instanceof DraftSendError) recoverSend(error);
                    else if (!staleDraft()) {
                        if (cleared) restoreConsumedInput();
                        else if (sendMessageOptions.isCurrentDraft?.()) keepPreset(options);
                        toast.error(getSubmitErrorMessage(error, t(command.errorToastKey)));
                    }
                } finally {
                    unconfirmedSend?.settle();
                }
                return;
            }
        }

        const rollbackStaleSend = () => { restoreConsumedInput(); restoreTakenMessages(); unconfirmedSend?.settle(); };
        const expandOutgoingSnippets = async () => {
            try {
                primaryText = await expandOutgoingPartSnippets(primaryText, additionalParts, expandSnippetText, canExpand);
            } catch (error) {
                console.warn('[ChatInput] Failed to expand snippets, sending original text:', error);
            }
        };
        let pendingBtwSend: symbol | null = null;
        if (isBtwActive && btwPanel.pending && currentSessionId) {
            pendingBtwSend = await preparePendingBtwSend(currentSessionId, submitRuntimeKey, expandOutgoingSnippets);
            if (!pendingBtwSend) {
                if (getRuntimeKey() !== submitRuntimeKey) rollbackStaleSend();
                return;
            }
        } else {
            await expandOutgoingSnippets();
            await nextPaint();
            if (sendMessageOptions.isCurrentDraft?.() === false) return;
            if (!isSubmitRuntime()) { rollbackStaleSend(); return; }
        }
        const ownsPendingBtwSend = () => Boolean(pendingBtwSend && currentSessionId
            && useBtwStore.getState().byParent[currentSessionId]?.pendingSend === pendingBtwSend);

        scrollToBottom?.();

        if (isBtwActive && btwPanel.pending && currentSessionId && btwComposerSessionId) {
            const targetDirectory = useSessionUIStore.getState().getDirectoryForSession(currentSessionId)
                || currentDirectory
                || null;
            if (!targetDirectory) {
                useBtwStore.getState().setPanelState(currentSessionId, { pendingSend: undefined });
                restoreConsumedInput();
                toast.error(t('chat.btw.toast.createFailed'));
                return;
            }
            try {
                const fork = await startBtwSession({
                    parentSessionId: currentSessionId,
                    expectedRuntimeKey: submitRuntimeKey,
                    question: primaryText,
                    directory: targetDirectory,
                    providerID: providerIdToSend,
                    modelID: modelIdToSend,
                    agent: agentNameToSend,
                    variant: variantToSend,
                    attachments: sendableAttachments,
                    additionalParts,
                    skills: sendMessageOptions?.skills,
                    permissionMode: pendingBtwPermissionMode,
                });
                if (!ownsPendingBtwSend()) return;
                if (getRuntimeKey() !== submitRuntimeKey) {
                    useBtwStore.getState().clearPanelState(currentSessionId);
                    return;
                }
                const forkDirectory = fork.directory ?? targetDirectory;
                const forkIdentity = createChatDraftIdentity(activeRuntimeKey, forkDirectory, fork.id);
                migrateDraft(chatDraftIdentity, forkIdentity);
                useInputStore.getState().moveAttachedFiles(chatDraftIdentity, forkIdentity);
                if (inlineDraftTarget) {
                    const drafts = useInlineCommentDraftStore.getState();
                    drafts.restoreDrafts({ directory: forkDirectory, sessionKey: fork.id }, drafts.consumeDrafts(inlineDraftTarget));
                }
                useBtwStore.getState().setPanelState(currentSessionId, { pending: false, creating: false, pendingSend: undefined });
                useSelectionStore.getState().clearSessionSelections(btwComposerSessionId);
                scrollToBottom?.();
            } catch (error) {
                if (!ownsPendingBtwSend()) return;
                if (getRuntimeKey() !== submitRuntimeKey) {
                    useBtwStore.getState().clearPanelState(currentSessionId);
                    restoreComposerText();
                    return;
                }
                useBtwStore.getState().setPanelState(currentSessionId, { pending: true, creating: false, collapsed: false, pendingSend: undefined });
                restoreConsumedInput();
                toast.error(getSubmitErrorMessage(error, t('chat.btw.toast.createFailed')));
            }
            return;
        }

        const sendPromise = sendPrompt(primaryText, additionalParts);
        options?.onDispatched?.(sendPromise.then(() => undefined, () => undefined));
        void sendPromise.catch(restoreTakenMessages);
        void sendPromise.then(() => {
            if (!isSubmitRuntime()) return;
            if (deferredQuestions.length > 0) {
                void sessionActions.deferQuestionsAfterSend(deferredQuestions, sent);
            }
            if (isBtwActive || queuedOnly) return;
            const linkTargetSessionId = currentSessionId ?? sent?.sessionId;
            const linkTargetDirectory = currentSessionId ? currentSessionDirectoryForSync ?? currentDirectory : sent?.createdDirectory;
            if (linkTargetSessionId) {
                recordLinkedReferences(linkTargetSessionId, linkTargetDirectory, linkedReferencesToSend);
                actionsNote?.commit(linkTargetSessionId);
            }
            if (!currentSessionId && linkTargetSessionId) {
                for (const reference of linkedReferencesToSend) {
                    if (reference.kind !== 'tracker-item') continue;
                    void postTrackerSessionStarted(runtimeTrackers, reference.provider, {
                        sessionId: linkTargetSessionId,
                        identifier: reference.identifier,
                        instance: reference.instance ?? trackerInstanceOfUrl(reference.url) ?? undefined,
                    });
                }
            }

            const sentKeys = new Set(linkedReferences.map(composerReferenceKey));
            updateLinkedReferencesFor(chatDraftIdentity, (current) => current.filter((reference) => !sentKeys.has(composerReferenceKey(reference))));
        }).catch(recoverSend).finally(() => unconfirmedSend?.settle());

        if (!isMobile) composerRef.current?.focus();
        if (chatContext?.accepted) await Promise.race([chatContext.accepted, sendPromise.catch(() => undefined)]);
    };

    submitComposerRef.current = submitComposer;

    const handleSubmit = async (options?: SubmitOptions) => {
        if (options?.startedInDraft !== undefined && options.startedInDraft !== draftKey) return;
        const presetText = options?.presetText;
        const preparationKey = options?.queuedOnly ? JSON.stringify([draftKey, options.queuedMessageId ?? null]) : draftKey;
        const preparing = preparationsRef.current.get(preparationKey);
        if (preparing && preparing.isCurrentDraft?.() !== false) return presetText === preparing.presetText ? undefined : keepPreset(options);
        const isCurrentDraft = !options?.queuedOnly && newSessionDraftOpen && newSessionDraft.target === 'chat' ? captureChatDraftVisit() : undefined;
        const endPreparation = beginPreparation(preparationsRef.current, preparationKey, presetText, isCurrentDraft);
        try {
            await submitComposer(isCurrentDraft ? { ...options, isCurrentDraft } : options, endPreparation);
        } finally {
            endPreparation();
        }
    };

    return { handleSubmit };
}
