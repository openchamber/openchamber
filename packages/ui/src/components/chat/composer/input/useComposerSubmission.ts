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
import { submitWithDraftVisit, type ComposerSendHandlers } from './composerSendHandlers';
import { nextPaint } from '@/lib/timing/nextPaint';
import { isServerOwnedMessageQueue, type QueuedMessage } from '@/stores/messageQueueStore';
import { markQueuedSentByHand } from '@/stores/messageQueuePanels';
import { holdForDraft, takeOwnPendingParts } from '@/stores/useHeldQueuedSendStore';
import { readEffortRevision } from '@/lib/modelEfforts';
import { useSessionUIStore, type SendMessageOptions, type SentMessage } from '@/sync/session-ui-store';
import { useSelectionStore } from '@/sync/selection-store';
import { isSessionModelChosen } from '@/sync/session-selection';
import { useInputStore } from '@/sync/input-store';
import { ascendingId } from '@/lib/opencode/ids';
import { withContextIds } from '@/sync/synthetic-context-part';
import * as sessionActions from '@/sync/session-actions';
import { useInlineCommentDraftStore, type InlineCommentDraft } from '@/stores/useInlineCommentDraftStore';
import { useSnippetsStore } from '@/stores/useSnippetsStore';
import { loadMagicPrompts } from '@/lib/magicPrompts';
import { captureRuntimeInstance, getRuntimeKey } from '@/lib/runtime-switch';
import { createChatDraftIdentity, type ChatDraftIdentity } from '@/lib/chatDraftPersistence';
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
import { buildOutgoingMessage, expandCommentSnippets, expandOutgoingPartSnippets } from '../../composer/submit/buildOutgoingMessage';
import { buildCommandVariables, canRunCommand, findMagicPromptCommand, planLocalSlashCommand } from '../../composer/submit/slashCommands';
import { refuseSpaceModel, stoppedSpaceText } from './refuseSpaceModel';
import { stoppedSpaceOfTarget } from '@/lib/spaces/space-model-access';
import { useNodesStore } from '@/lib/locations/nodes-store';
import { unavailableMachineOf } from '../state/machineTargetOptions';
import { runSpaceAction } from '@/lib/spaces/space-repair';
import { settleShownSpaceModel, toSendModel, type PendingSpaceSend } from '@/lib/spaces/space-send';
import { useSendWhenSpaceReady } from '@/hooks/useSendWhenSpaceReady';
import { blockedSharedPage } from '../../sharePages/received/takeShareLink';
import { buildChatInputHistorySubmissions } from '../../inputHistory';
import type { ChatInputProps, SubmitOptions } from './chatInputProps';
import { runComposerActionCommand } from './runComposerActionCommand';
import { collectInlineSkillMentions } from './composerMentionTokens';
import { recordLinkedReferences } from './recordLinkedReferences';
import { handleComposerSendFailure } from './handleComposerSendFailure';
import { createComposerSubmitErrorMessage } from './createComposerSubmitErrorMessage';
import { saveAttachmentsHeldForSend } from './saveAttachmentsHeldForSend';
import { settleBeforeSend } from './settleBeforeSend';
import { directAttachmentInputs } from '@/sync/model-attachment-paths';
import { pendingVideoOffer, videoDraftKey } from './useComposerFileIntake';
import { isShownDraft, keepPresetText } from './keepPresetText';
import { useComposerDraftVisit } from '@/hooks/useComposerDraftVisit';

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
    const { isMobileCommentOpen, hasDrafts, attachmentsToSend, inlineDraftTarget, consumeDrafts } = inlineContext;
    const { handleSubmitRef, handleQueueMessageRef, preparationsRef } = sendHandlers;
    const { pendingFirstSend, composerQueuedMessages, getCurrentInputSnapshot, hasQueuedMessages } = sendAvailability;
    const {
        isBtwActive, currentSessionId, btwPanel, newSessionDraftOpen, newSessionDraft, btwDirectory,
        currentSessionDirectoryForSync, currentDirectory, attachedFiles, inputMode, btwSessionId,
        activeRuntimeKey, chatDraftIdentity, immediateBtwSubmitRef, sendHeldByMissingFolder,
        setReviewDialogOpen, consumePendingSyntheticParts, isPromotedBtwSession, projectActionsRef,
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
    const {
        prepareReadOnSendMentions, mentionableAgents, extractInlineFileMentions,
        sanitizeAttachmentsForSend,
    } = mentionAttachments;
    const { updateLinkedReferencesFor } = referenceDrafts;
    const { restoreQueuedToDraft } = queueActions;

    const submitComposerRef = React.useRef<(options: SubmitOptions | undefined, endPreparation: () => void) => Promise<void>>(async () => {});
    const [pendingSpaceSend, setPendingSpaceSend] = React.useState<(PendingSpaceSend & { options?: SubmitOptions }) | null>(null);
    const settlePendingSpaceSend = React.useCallback((pending: PendingSpaceSend & { options?: SubmitOptions }, send: boolean) => {
        setPendingSpaceSend(null);
        if (send) void handleSubmitRef.current({ ...pending.options, startedInDraft: pending.draftKey });
    }, [handleSubmitRef]);
    const { draftKey, draftVisitRef } = useComposerDraftVisit({ identity: chatDraftIdentity, draft: newSessionDraftOpen ? newSessionDraft : null, preparationsRef });
    const shownModel = toSendModel(isBtwActive ? effectiveBtwSelection.model : { providerId: currentProviderId, modelId: currentModelId });
    const pendingSpaceModel = pendingSpaceSend?.options?.queuedOnly ? pendingSpaceSend.model : shownModel;
    const readShown = useSendWhenSpaceReady(pendingSpaceSend, {
        draftKey,
        providerId: pendingSpaceModel?.providerId ?? '',
        modelId: pendingSpaceModel?.modelId ?? '',
    }, shownModel, settlePendingSpaceSend);

    const getSubmitErrorMessage = createComposerSubmitErrorMessage(t);
    const keepPreset = (options?: SubmitOptions) => keepPresetText(options, { own: chatDraftIdentity, shown: currentChatDraftIdentityRef.current, text: () => getCurrentInputSnapshot().message, setMessage, updateAwayDraft });
    const submitComposer = async (options: SubmitOptions | undefined, endPreparation: () => void) => {
        const draftVisit = options?.queuedOnly ? undefined : options?.draftVisit ?? draftVisitRef.current;
        const ownsDraft = () => draftVisit === undefined || draftVisit === draftVisitRef.current;
        if (!ownsDraft()) return;
        if (isChatActionUnavailable() || isMobileCommentOpen()) return;
        if (newSessionDraftOpen && newSessionDraft.target !== 'chat' && unavailableMachineOf(useNodesStore.getState().nodes, useNodesStore.getState().loaded, newSessionDraft.directoryOverride, '') !== null) return;
        if (options?.startedInDraft !== undefined && options.startedInDraft !== draftKey) return;
        if (!options?.queuedOnly && (largeTextPasteOffer || pendingVideoOffer(composerRef, videoDraftKey(chatDraftIdentity, newSessionDraftOpen ? newSessionDraft.draftId : null)))) {
            return keepPreset(options);
        }
        const pendingQueueItem = options?.pendingQueueItem;
        const pendingPartsAtStart = useInputStore.getState().getPendingSyntheticParts(mailboxTarget) ?? [];
        const composerTextAtStart = options?.composerTextAtStart ?? composerText.get();
        const resumed = { ...options, startedInDraft: draftKey, composerTextAtStart, ...(draftVisit && { draftVisit }) };
        const input = await settleBeforeSend({ comments: hasDrafts && !parallel.isActive ? { target: inlineDraftTarget, attachments: chatDraftIdentity, t, panelAsked: options?.panelAsked } : null, composerRef, holdSend: isMobile ? holdSend : null });
        if (!ownsDraft()) {
            if ((input === 'held' || input === 'waited') && !isShownDraft(chatDraftIdentity, currentChatDraftIdentityRef.current)) return keepPreset(resumed);
            return;
        }
        if (input === 'gone') return;
        if (input === 'held' || (input === 'waited' && !isShownDraft(chatDraftIdentity, currentChatDraftIdentityRef.current))) return keepPreset(resumed);
        if (input === 'waited') return submitComposerRef.current({ ...resumed, panelAsked: true }, endPreparation);
        if (input === 'read') {
            return submitComposerRef.current({ ...options, startedInDraft: draftKey, ...(draftVisit && { draftVisit }) }, endPreparation);
        }
        const attachmentsWerePending = await waitForPendingAttachments();
        if (!ownsDraft() || isChatActionUnavailable() || (pendingQueueItem && !pendingQueueItem.isCurrent())) return;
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
                if (parallel.runCount >= 2) await parallel.launch();
                return;
            }
            const sent = attachmentsToSend(message);
            const draftDirectory = newSessionDraft.target === 'chat' ? null : newSessionDraft.bootstrapPendingDirectory ?? newSessionDraft.directoryOverride;
            const sessionDirectory = isBtwActive ? btwDirectory ?? currentSessionDirectoryForSync : messageQueueTarget?.directory ?? currentSessionDirectoryForSync;
            const fileDirectory = (newSessionDraftOpen ? draftDirectory : sessionDirectory) ?? currentDirectory;
            const model = isBtwActive ? selection.btwModelMetadata : selection.currentModelMetadata;
            const held = await saveAttachmentsHeldForSend(chatDraftIdentity, fileDirectory ?? undefined, sent, t, directAttachmentInputs(model));
            if (!ownsDraft() || held === 'stopped') return;
            if (held === 'saved') return submitComposerRef.current(resumed, endPreparation);
        }
        const submitRuntimeKey = getRuntimeKey();
        const isSubmitRuntime = captureRuntimeInstance();
        const queuedOnly = options?.queuedOnly ?? false;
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
        const inputSnapshot = options?.presetText != null
            ? {
                message: options.presetText,
                hasContent: options.presetText.trim().length > 0 || hasDrafts,
            }
            : getCurrentInputSnapshot();
        const takenComposerText = options?.presetText != null ? composerTextAtStart : inputSnapshot.message;
        if (queuedOnly && autoReviewRunning) return;
        if ((!queuedOnly && !(await readSessionMentionsBeforeSend(inputSnapshot.message))) || !ownsDraft()) return;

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

        if (useAuthSessionStore.getState().state !== 'ok') {
            toast.error(t('sessionAuth.expired.sendBlocked'));
            return;
        }

        if (sendHeldByMissingFolder()) return;

        const confirmedMentionsSnapshot = new Set(confirmedMentionsRef.current);
        const restoreComposerText = (target: ChatDraftIdentity | null = chatDraftIdentity) => {
            if (queuedOnly || !inputSnapshot.message) return;
            restoreDraft(target, inputSnapshot.message, confirmedMentionsSnapshot);
        };

        const guestRoute = !queuedOnly && !isBtwActive && inputSnapshot.hasContent
            ? routeGuestSlashCommand(inputSnapshot.message, inputMode, guestCommands)
            : null;
        if (guestRoute) {
            endPreparation();
            clearDraft(chatDraftIdentity, takenComposerText);
            messageHistory.reset();
            setPromptHistorySearch(null);
            const outcome = await runGuestCommand(guestRoute, chatScope);
            if (!isSubmitRuntime()) return;
            if (outcome.ok) {
                if (outcome.item) {
                    const reference = guestComposerReference(outcome.item);
                    updateLinkedReferencesFor(chatDraftIdentity, (current) => withComposerReferences(current, [reference]));
                } else {
                    restoreComposerText();
                    toast.info(t('chat.chatInput.toast.guestCommandNothing', { name: guestRoute.entry.guestName }));
                }
                return;
            }
            restoreComposerText();
            toast.error(outcome.reason === 'error'
                ? t('chat.chatInput.toast.guestCommandFailed', { command: guestRoute.entry.command.name, reason: outcome.message })
                : t('chat.chatInput.toast.guestCommandUnavailable', { name: guestRoute.entry.guestName }));
            return;
        }

        const stoppedSpace = spaceTarget ? stoppedSpaceOfTarget(spaceTarget) : null;
        const sendModel = toSendModel({ providerId: providerIdToSend, modelId: modelIdToSend });
        if (stoppedSpace) {
            toast.error(stoppedSpaceText(t, stoppedSpace.reason), stoppedSpace.start ? {
                action: {
                    label: t(sendModel ? 'spaces.actions.startAndSend' : 'spaces.actions.start'),
                    onClick: () => {
                        if (!isSubmitRuntime()) return;
                        const shown = readShown();
                        const model = queuedOnly ? sendModel : shown.model;
                        if (model && draftKey && shown.draftKey === draftKey) {
                            if (!queuedOnly && !isBtwActive) settleShownSpaceModel(model, stoppedSpace.spaceId);
                            setPendingSpaceSend({ spaceId: stoppedSpace.spaceId, directory: spaceTarget?.directory ?? null, draftKey, model, options: { ...options, composerTextAtStart, spaceSendModel: model, ...(draftVisit && { draftVisit }) } });
                        }
                        void runSpaceAction(stoppedSpace.spaceId, 'start');
                    },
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

        if (currentSessionId && !queuedOnly && autoReviewRunning && !isBtwActive && !commandPlan) {
            endPreparation();
            void handleQueueMessageRef.current(draftKey);
            return;
        }

        let deferredQuestions: readonly FormRequest[] = [];
        if (isChatActionUnavailable()) return;
        if (currentSessionId && !queuedOnly && !isBtwActive && !commandPlan) {
            const [deniedPermissions, forms] = await Promise.all([
                sessionActions.dismissOpenPermissionsForSession(currentSessionId),
                sessionActions.dismissOpenFormsForSession(currentSessionId, { deferQuestions: inputMode !== 'shell' }),
            ]);
            if (!ownsDraft()) return;
            if ((deniedPermissions || forms.dismissed) && delivery !== 'steer' && forms.deferred.length === 0) {
                endPreparation();
                void handleQueueMessageRef.current(draftKey);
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
        if (deferredQuestions.length > 0) sendMessageOptions.onSent = (route) => { sent = route; };

        const reservedFilenames = new Set([
            ...attachedFiles.map((attachment) => attachment.filename),
            ...queuedProjection.flatMap((queued) => queued.attachments?.map((attachment) => attachment.filename) ?? []),
        ]);
        const readOnSendMentions = await prepareReadOnSendMentions(
            !isBtwActive && !queuedOnly && inputSnapshot.hasContent ? [inputSnapshot.message] : [],
            reservedFilenames,
            submitRuntimeKey,
            attachedFiles,
        );
        if (!ownsDraft() || isChatActionUnavailable() || readOnSendMentions.status === 'runtime-changed') return;
        if (readOnSendMentions.status === 'failed') {
            toast.error(t('chat.chatInput.toast.attachNamedFailed', { name: readOnSendMentions.filename }));
            return;
        }
        const preparedMentions = readOnSendMentions.prepared;

        let queuedMessagesToSend: QueuedMessage[] = [];
        if (capturedTarget && (takesQueue || pendingQueueItem) && !commandPlan) {
            try {
                queuedMessagesToSend = await takeForSend(capturedTarget, queuedMessageId, pendingQueueItem);
            } catch (error) {
                if (!ownsDraft()) return;
                console.warn('[queue] failed to take queued messages for sending:', error);
                toast.error(t('chat.queuedMessage.toast.takeFailed'));
                return;
            }
            if (!ownsDraft()) { restoreQueuedToDraft(queuedMessagesToSend, submitRuntimeKey); return; }
            if (queuedOnly && queuedMessagesToSend.length === 0) return;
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

        const sentAttachedFiles = attachmentsToSend(inputSnapshot.message);
        const historySubmissions = buildChatInputHistorySubmissions({
            inputMode,
            queuedMessages: isServerOwnedMessageQueue() ? [] : queuedMessagesToSend,
            composerText: inputSnapshot.message,
            references: isBtwActive ? [] : referencesLinkedIn(inputSnapshot.message, linkedReferences),
            composerAttachments: sentAttachedFiles,
            includeComposer: !queuedOnly && inputSnapshot.hasContent,
        });
        if (historySubmissions?.length) sendMessageOptions = { ...sendMessageOptions, historySubmissions };

        const syntheticParts = isBtwActive || queuedOnly ? [] : withContextIds(takeOwnPendingParts(pendingPartsAtStart, consumePendingSyntheticParts(mailboxTarget, pendingPartsAtStart), draftKey));
        queuedMessagesToSend = queuedMessagesToSend.map((queued) => ({
            ...queued, context: queued.context?.map((part) => part.kind === 'synthetic' ? { ...part, id: part.id ?? ascendingId('msg') } : part),
        }));
        const consumedDraftTarget = inlineDraftTarget;
        const consumedDraftRuntimeKey = getRuntimeKey();
        const drafts: InlineCommentDraft[] = consumedDraftTarget
            ? consumeDrafts(consumedDraftTarget)
            : [];
        const restoreConsumedContext = (owner: ChatDraftIdentity | null = chatDraftIdentity) => {
            if (consumedDraftTarget && drafts.length > 0) {
                useInlineCommentDraftStore.getState().restoreDrafts({ ...consumedDraftTarget, runtimeKey: consumedDraftRuntimeKey }, drafts);
            }
            if (syntheticParts.length > 0) holdForDraft(owner, { goal: null, synthetic: syntheticParts });
        };
        const restoreTakenMessages = () => restoreQueuedToDraft(queuedMessagesToSend, submitRuntimeKey);
        const restoreConsumedInput = () => {
            restoreConsumedContext();
            restoreComposerText();
            if (!queuedOnly && attachedFiles.length > 0) {
                useInputStore.getState().restoreAttachedFiles(attachedFiles, chatDraftIdentity);
            }
        };

        const availableSkillNames = new Set(
            availableSkills.map((skill) => skill.name),
        );

        const expandSnippetText = async (text: string) => (isSubmitRuntime() ? useSnippetsStore.getState().expandText(text, snippetDirectory) : text);
        const expandedDrafts = await expandCommentSnippets(drafts, expandSnippetText);
        if (!isSubmitRuntime() || !ownsDraft()) { restoreConsumedContext(); restoreTakenMessages(); return; }

        const sentComposerText = !queuedOnly && !isBtwActive && inputSnapshot.hasContent ? inputSnapshot.message : '';
        const linkedReferencesToSend = markSharedPages(withReferencesFromText(referencesLinkedIn(sentComposerText, connectedComposerReferences(linkedReferences)), referenceLinksIn(sentComposerText)));

        const outgoing = buildOutgoingMessage({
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
                if (isBtwActive) return { text, attachments: [] };
                const { sanitizedText, attachments } = extractInlineFileMentions(text, preparedMentions, attachedFiles);
                return { text: sanitizedText, attachments };
            },
            sanitizeAttachments: sanitizeAttachmentsForSend,
            collectSkillNames: (text) => collectInlineSkillMentions(text, availableSkillNames),
        });

        let primaryText = outgoing.primaryText;
        const { primaryAttachments, additionalParts, agentMentionName, skillNames } = outgoing;

        if (outgoing.isEmpty) return;

        const actionsNote = isBtwActive ? null : planRunningActionsNote(currentSessionId ?? null, collectRunningActions(projectActionsRef.current));
        if (actionsNote?.text) additionalParts.push({ text: actionsNote.text, synthetic: true });

        if (skillNames.length > 0) {
            sendMessageOptions = {
                ...sendMessageOptions,
                skills: { names: skillNames, instructionFor: buildSkillMentionInstruction },
            };
        }

        // external: #3898 OpenCode rejects the entire prompt when an inline file mention does not exist.
        const { sendable: sendableAttachments } = await filterMissingInlineAttachments(
            primaryAttachments,
            opencodeClient,
        );
        if (!ownsDraft()) { restoreConsumedContext(); restoreTakenMessages(); return; }

        const unconfirmedSend = !queuedOnly && !isBtwActive && chatDraftIdentity && inputSnapshot.message
            ? trackUnconfirmedSend({
                identity: chatDraftIdentity,
                text: inputSnapshot.message,
                confirmedMentions: confirmedMentionsSnapshot,
                attachmentNames: sentAttachedFiles.map((file) => file.filename),
            })
            : null;
        if (unconfirmedSend) sendMessageOptions = { ...sendMessageOptions, progress: unconfirmedSend.progress };

        endPreparation();
        if (!queuedOnly) {
            clearDraft(chatDraftIdentity, takenComposerText);
            messageHistory.reset();
            setPromptHistorySearch(null);
            if (attachedFiles.length > 0) {
                clearAttachedFiles(chatDraftIdentity);
            }
            if (!isBtwActive) setExpandedInput(false);
        }

        if (isMobile) {
            composerRef.current?.blur();
        }

        if (commandPlan?.kind === 'prompt') {
            const { name: commandName, argument } = commandPlan.command;

            const command = findMagicPromptCommand(commandName);
            if (command) {
                const variables = buildCommandVariables(command, argument, sendSessionId);
                try {
                    await sessionActions.waitForConnectionOrThrow();
                    const prompts = await loadMagicPrompts(magicPromptDirectory);
                    if (!ownsDraft()) { restoreConsumedInput(); return; }
                    const visibleText = prompts.render(command.visiblePrompt, variables.visible);
                    const instructionsText = prompts.render(command.instructionsPrompt, variables.instructions);
                    scrollToBottom?.();
                    await sendMessage(
                        visibleText,
                        providerIdToSend,
                        modelIdToSend,
                        agentNameToSend,
                        sendableAttachments,
                        agentMentionName,
                        [...additionalParts, { text: instructionsText, synthetic: true }],
                        variantToSend,
                        inputMode,
                        sendMessageOptions,
                    );
                    if (currentSessionId) actionsNote?.commit(currentSessionId);
                } catch (error) {
                    restoreConsumedInput();
                    toast.error(getSubmitErrorMessage(error, t(command.errorToastKey)));
                } finally { unconfirmedSend?.settle(); }
                return;
            }
        }

        const rollbackStaleSend = () => { restoreConsumedInput(); restoreTakenMessages(); unconfirmedSend?.settle(); };
        const expandOutgoingSnippets = async () => {
            try {
                primaryText = await expandOutgoingPartSnippets(primaryText, additionalParts, expandSnippetText, isSubmitRuntime);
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
            if (!isSubmitRuntime() || !ownsDraft()) { rollbackStaleSend(); return; }
        }
        const ownsPendingBtwSend = () => Boolean(pendingBtwSend && currentSessionId
            && useBtwStore.getState().byParent[currentSessionId]?.pendingSend === pendingBtwSend);

        const allAttachments = [
            ...sendableAttachments,
            ...additionalParts.flatMap(p => p.attachments ?? []),
        ];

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

        const sendPromise = sendMessage(
            primaryText,
            providerIdToSend,
            modelIdToSend,
            agentNameToSend,
            sendableAttachments,
            agentMentionName,
            additionalParts.length > 0 ? additionalParts : undefined,
            variantToSend,
            inputMode,
            sendMessageOptions,
        );
        options?.onDispatched?.(sendPromise.then(() => undefined, () => undefined));
        void sendPromise.catch(restoreTakenMessages);
        void sendPromise.then(() => {
            if (deferredQuestions.length > 0 && getRuntimeKey() === submitRuntimeKey) {
                void sessionActions.deferQuestionsAfterSend(deferredQuestions, sent);
            }
            if (isBtwActive) return;
            const sessionState = useSessionUIStore.getState();
            const linkTargetSessionId = currentSessionId ?? sessionState.currentSessionId;
            const linkTargetDirectory = currentSessionId
                ? currentSessionDirectoryForSync ?? currentDirectory
                : sessionState.currentSessionDirectory
                    ?? (linkTargetSessionId ? sessionState.getDirectoryForSession(linkTargetSessionId) : null)
                    ?? currentDirectory;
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
        }).catch((error) => handleComposerSendFailure(error, {
            currentChatDraftIdentityRef, handoffDraft, chatDraftIdentity, composerText, restoreDraft, t,
            sessionFolder, isBtwActive, allAttachments, submitRuntimeKey, restoreConsumedContext,
            restoreComposerText,
        })).finally(() => unconfirmedSend?.settle());

        if (!isMobile) {
            composerRef.current?.focus();
        }
    };

    submitComposerRef.current = submitComposer;

    const handleSubmit = (options?: SubmitOptions) => submitWithDraftVisit(options, {
        draftKey, currentVisit: draftVisitRef.current, preparations: preparationsRef.current, keepPreset, submit: submitComposer,
    });

    return { handleSubmit };
}
