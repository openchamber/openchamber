import type { useI18n } from '@/lib/i18n';
import { isChatActionUnavailable } from '@/components/connection/connectionRecovery';
import type { useComposerSessionScope } from './useComposerSessionScope';
import type { useComposerSendAvailability } from './useComposerSendAvailability';
import type { useComposerSelection } from './useComposerSelection';
import type { useComposerReferenceDrafts } from './useComposerReferenceDrafts';
import type { useComposerQueueState } from './useComposerQueueState';
import type { useComposerPreferences } from './useComposerPreferences';
import type { useComposerMentionAttachments } from './useComposerMentionAttachments';
import type { useComposerLanguage } from './useComposerLanguage';
import type { useComposerInlineContext } from './useComposerInlineContext';
import type { useComposerEditorState } from './useComposerEditorState';
import type { useComposerDraftText } from './useComposerDraftText';
import type { useComposerDraftHistory } from './useComposerDraftHistory';
import type { useComposerAttachmentWork } from './useComposerAttachmentWork';
import type { useComposerLargePasteState } from './useComposerLargePasteState';
import type { MobileComposerShell } from '../state/useMobileComposerShell';
import { beginPreparation, type ComposerSendHandlers } from './composerSendHandlers';
import React from 'react';
import { useUIStore } from '@/stores/useUIStore';
import { useMessageQueueStore, type QueuedContextPart, type QueuedMessage, type QueuedMessageGoal } from '@/stores/messageQueueStore';
import { withOriginalAttachment } from '@/stores/messageQueueAttachments';
import { useSessionGoalArmStore } from '@/stores/useSessionGoalArmStore';
import { holdForDraft, takeOwnPendingParts } from '@/stores/useHeldQueuedSendStore';
import { useSelectionStore } from '@/sync/selection-store';
import { isSessionModelChosen } from '@/sync/session-selection';
import { prepareUserMessageResume } from '@/sync/user-message-resume';
import { attachedFilesForModel, AttachmentPathSaveError, directAttachmentInputs } from '@/sync/model-attachment-paths';
import { useInputStore, type SyntheticContextPart } from '@/sync/input-store';
import { withContextIds } from '@/sync/synthetic-context-part';
import { useInlineCommentDraftStore, type InlineCommentDraftTarget } from '@/stores/useInlineCommentDraftStore';
import { useSnippetsStore } from '@/stores/useSnippetsStore';
import { captureRuntimeInstance, getRuntimeKey } from '@/lib/runtime-switch';
import { getChatDraftIdentityKey } from '@/lib/chatDraftPersistence';
import { parseAgentMentions } from '@/lib/messages/agentMentions';
import { CONTEXT_METADATA_KEY, draftFromContextPayload } from '@/lib/messages/contextParts';
import { toast } from '@/components/ui';
import { collectRunningActions, planRunningActionsNote } from '../../lib/runningActionsNote';
import { toContextReference, withComposerReferences, type ComposerReference } from '../../composer/composerReferences';
import { connectedComposerReferences } from '../../composer/linkedReferenceDrafts';
import { markSharedPages, referencesLinkedIn, restoreSharedPageLinks, withSharedPageMarkers, withReferencesFromText } from '../../composer/referenceLinks';
import { type SessionReference } from '../../composer/sessionReferences';
import { routeGuestSlashCommand } from '../../composer/submit/guestCommands';
import { opencodeClient } from '@/lib/opencode/client';
import { withMissingCitations } from '@/lib/attachmentIdentity';
import { filterMissingInlineAttachments } from '../../composer/attachments/inlineMentionAttachments';
import { buildComposerContext, expandCommentSnippets } from '../../composer/submit/buildOutgoingMessage';
import { planLocalSlashCommand } from '../../composer/submit/slashCommands';
import { withoutShareLinkKeys } from '@/lib/received-pages/link';
import { blockedSharedPage } from '../../sharePages/received/takeShareLink';
import { collectInlineSkillMentions } from './composerMentionTokens';
import { recordLinkedReferences } from './recordLinkedReferences';
import { saveAttachmentsHeldForSend } from './saveAttachmentsHeldForSend';
import { pendingVideoOffer, videoDraftKey } from './useComposerFileIntake';
import { isShownDraft } from './keepPresetText';
import { saveCommentEditsForSend } from '@/components/comments/openCommentEdits';
import { isAutoModel } from '@/lib/routing/autoModel';
import { useComposerSendScope, usePromptRecovery } from '@/hooks/useComposerSendScope';

type QueuedContextOwner = {
    runtimeKey: string;
    inlineDraftTarget: InlineCommentDraftTarget | null;
    updateReferences: (update: (current: ComposerReference[]) => ComposerReference[]) => void;
};

type Dependencies = {
    inlineContext: Pick<ReturnType<typeof useComposerInlineContext>, 'isMobileCommentOpen' | 'hasDrafts' | 'attachmentsToSend' | 'inlineDraftTarget' | 'consumeDrafts'>;
    attachmentWork: Pick<ReturnType<typeof useComposerAttachmentWork>, 'waitForPendingAttachments'>;
    largePasteState: Pick<ReturnType<typeof useComposerLargePasteState>, 'largeTextPasteOffer'>;
    i18n: Pick<ReturnType<typeof useI18n>, 't'>;
    draftText: Pick<ReturnType<typeof useComposerDraftText>, 'setMessage' | 'currentChatDraftIdentityRef' | 'composerText'>;
    draftHistory: Pick<ReturnType<typeof useComposerDraftHistory>, 'restoreDraft' | 'clearDraft'>;
    editorState: Pick<ReturnType<typeof useComposerEditorState>, 'composerRef'>;
    sendHandlers: Pick<ComposerSendHandlers, 'handleSubmitRef' | 'preparationsRef'>;
    sendAvailability: Pick<ReturnType<typeof useComposerSendAvailability>, 'getCurrentInputSnapshot'>;
    sessionScope: Pick<ReturnType<typeof useComposerSessionScope>, 'currentSessionId' | 'inputMode' | 'sendHeldByMissingFolderRef' | 'consumePendingSyntheticParts' | 'projectActionsRef' | 'clearAttachedFiles' | 'chatDraftIdentity'>;
    queueState: Pick<ReturnType<typeof useComposerQueueState>, 'messageQueueTarget' | 'queueActionScope' | 'addToQueue' | 'popQueuedToInput'>;
    language: Pick<ReturnType<typeof useComposerLanguage>, 'guestCommands' | 'readSessionMentionsBeforeSend' | 'linkedReferences' | 'availableSkills' | 'referenceLinksIn' | 'sessionMentionsIn' | 'rememberSessionMentions' | 'setOpenSharedPageKey'>;
    selection: Pick<ReturnType<typeof useComposerSelection>, 'currentProviderId' | 'currentModelId' | 'mailboxTarget' | 'currentAgentName' | 'currentVariant' | 'currentModelMetadata'>;
    mentionAttachments: Pick<ReturnType<typeof useComposerMentionAttachments>, 'sanitizeAttachmentsForSend' | 'prepareReadOnSendMentions' | 'mentionableAgents' | 'extractInlineFileMentions'>;
    referenceDrafts: Pick<ReturnType<typeof useComposerReferenceDrafts>, 'setLinkedReferencesFor' | 'updateLinkedReferencesFor' | 'updateLinkedReferences'>;
    preferences: Pick<ReturnType<typeof useComposerPreferences>, 'isMobile'>;
    mobileShell: { mobileShell: Pick<MobileComposerShell, 'holdSend'> };
};

export function useComposerQueueActions({
    inlineContext, attachmentWork, largePasteState, i18n, draftText, draftHistory, editorState, sendHandlers, sendAvailability,
    sessionScope, queueState, language, selection, mentionAttachments, referenceDrafts,
    preferences, mobileShell: mobile,
}: Dependencies) {
    const { isMobileCommentOpen, hasDrafts, attachmentsToSend, inlineDraftTarget, consumeDrafts } = inlineContext;
    const { waitForPendingAttachments } = attachmentWork;
    const { largeTextPasteOffer } = largePasteState;
    const { t } = i18n;
    const { setMessage, currentChatDraftIdentityRef } = draftText;
    const { restoreDraft, clearDraft } = draftHistory;
    const { composerRef } = editorState;
    const { handleSubmitRef, preparationsRef } = sendHandlers;
    const { getCurrentInputSnapshot } = sendAvailability;
    const {
        currentSessionId, inputMode, sendHeldByMissingFolderRef, consumePendingSyntheticParts,
        projectActionsRef, clearAttachedFiles, chatDraftIdentity,
    } = sessionScope;
    const { messageQueueTarget, queueActionScope, addToQueue, popQueuedToInput } = queueState;
    const {
        guestCommands, readSessionMentionsBeforeSend, linkedReferences, availableSkills,
        referenceLinksIn, sessionMentionsIn, rememberSessionMentions, setOpenSharedPageKey,
    } = language;
    const { currentProviderId, currentModelId, mailboxTarget, currentAgentName, currentVariant } = selection;
    const {
        sanitizeAttachmentsForSend, prepareReadOnSendMentions, mentionableAgents,
        extractInlineFileMentions,
    } = mentionAttachments;
    const { setLinkedReferencesFor, updateLinkedReferencesFor, updateLinkedReferences } = referenceDrafts;
    const { isMobile } = preferences;
    const { holdSend } = mobile.mobileShell;

    const queueComposerRef = React.useRef<(startedInDraft: string | null | undefined, endPreparation: () => void, panelAsked?: boolean) => Promise<void>>(async () => {});
    const captureMode = useComposerSendScope(inputMode);
    const recoverPrompt = usePromptRecovery(inputMode === 'shell' && chatDraftIdentity ? getChatDraftIdentityKey(chatDraftIdentity) : null);
    const queueComposer = React.useCallback(async (startedInDraft: string | null | undefined, endPreparation: () => void, panelAsked = false) => {
        const modeSignal = captureMode();
        if (!modeSignal || modeSignal.aborted || isChatActionUnavailable() || isMobileCommentOpen()) return;
        const draftSignal = queueActionScope.current;
        const initialText = draftText.composerText.get();
        const queueRuntimeKey = getRuntimeKey();
        const isCurrentRuntime = captureRuntimeInstance();
        const isQueueRuntime = () => !modeSignal.aborted && isCurrentRuntime();
        const draftKey = chatDraftIdentity ? getChatDraftIdentityKey(chatDraftIdentity) : null;
        if (startedInDraft !== undefined && startedInDraft !== draftKey) return;
        if (largeTextPasteOffer || pendingVideoOffer(composerRef, videoDraftKey(chatDraftIdentity, null))) return;
        const pendingPartsAtStart = useInputStore.getState().getPendingSyntheticParts(mailboxTarget) ?? [];
        const edits = hasDrafts && inputMode !== 'shell' ? await saveCommentEditsForSend({ target: inlineDraftTarget, attachments: chatDraftIdentity, t, panelAsked }) : 'ready';
        if (edits === 'held' || !isQueueRuntime()) return;
        if (edits === 'waited' && (draftSignal?.aborted || !isShownDraft(chatDraftIdentity, currentChatDraftIdentityRef.current))) return;
        if (edits === 'waited') return queueComposerRef.current(draftKey, endPreparation, true);
        const editor = composerRef.current;
        if (isMobile && editor) holdSend(true);
        const input = await editor?.waitForPendingInput();
        if (isMobile && editor) holdSend(false);
        if (input === 'gone' || !isQueueRuntime()) return;
        if (input === 'read') {
            if (draftSignal?.aborted) return;
            return queueComposerRef.current(draftKey, endPreparation, panelAsked);
        }
        const attachmentsPending = await waitForPendingAttachments();
        if (!isQueueRuntime() || isChatActionUnavailable()) return;
        if (attachmentsPending) {
            if (draftSignal?.aborted) return;
            return queueComposerRef.current(draftKey, endPreparation, panelAsked);
        }
        const inputSnapshot = getCurrentInputSnapshot();
        if (draftSignal?.aborted && inputSnapshot.message !== initialText) return;
        if (!inputSnapshot.hasContent || !currentSessionId || !messageQueueTarget) return;
        const blocked = blockedSharedPage(inputSnapshot.message, linkedReferences);
        if (blocked) {
            setOpenSharedPageKey(blocked);
            toast.error(t('chat.sharedPage.chip.blocked'));
            return;
        }
        const localCommand = planLocalSlashCommand(inputSnapshot.message, inputMode, hasDrafts, true);
        if (localCommand?.command.name === 'compact') {
            const text = inputSnapshot.message.replace(/^\n+|\n+$/g, '');
            const concreteModel = Boolean(currentProviderId && currentModelId && !isAutoModel(currentProviderId, currentModelId));
            const modelExplicitlyPicked = Boolean(
                concreteModel && currentProviderId && currentModelId
                && isSessionModelChosen(currentSessionId, currentProviderId, currentModelId),
            );
            const capturesModel = concreteModel
                && (modelExplicitlyPicked || Boolean(useSelectionStore.getState().getSessionAgentPick(currentSessionId)));
            const settleModelPick = modelExplicitlyPicked
                ? useSelectionStore.getState().captureSessionModelPickSettlement(
                    currentSessionId, currentProviderId, currentModelId, getRuntimeKey(),
                )
                : undefined;
            if (capturesModel) {
                useSelectionStore.getState().markSessionModelQueued(currentSessionId, `${currentProviderId}/${currentModelId}#${currentVariant ?? ''}`);
            }
            endPreparation();
            clearDraft(chatDraftIdentity, inputSnapshot.message);
            try {
                await addToQueue(messageQueueTarget, {
                    action: 'compact',
                    content: text,
                    text: '',
                    ...(capturesModel && currentProviderId && currentModelId && {
                        actionSelection: 'captured',
                        sendConfig: { providerID: currentProviderId, modelID: currentModelId, variant: currentVariant ?? undefined },
                    }),
                });
                settleModelPick?.();
            } catch (error) {
                console.warn('[queue] failed to queue compaction:', error);
                toast.error(t('chat.queuedMessage.toast.queueFailed'));
                recoverPrompt(draftKey, () => restoreDraft(chatDraftIdentity, inputSnapshot.message, new Set()));
            }
            return;
        }
        if (localCommand || routeGuestSlashCommand(inputSnapshot.message, inputMode, guestCommands)) {
            endPreparation();
            void handleSubmitRef.current({ startedInDraft: draftKey, panelAsked });
            return;
        }
        if (sendHeldByMissingFolderRef.current()) return;
        if (inputMode !== 'shell') {
            const sent = attachmentsToSend(inputSnapshot.message);
            if (sent.length) {
                if (!chatDraftIdentity || currentSessionId !== messageQueueTarget.sessionId || chatDraftIdentity.sessionId !== messageQueueTarget.sessionId
                    || chatDraftIdentity.runtimeKey !== messageQueueTarget.runtimeKey) return;
                const signal = draftSignal ? AbortSignal.any([modeSignal, draftSignal]) : modeSignal;
                const held = await saveAttachmentsHeldForSend(chatDraftIdentity, messageQueueTarget.directory ?? undefined, sent, t, directAttachmentInputs(selection.currentModelMetadata), inputMode, draftText.composerText, { modeSignal: signal });
                if (held === 'stopped' || signal.aborted || !isQueueRuntime()) return;
                if (held === 'saved') return queueComposerRef.current(draftKey, endPreparation, panelAsked);
            }
        }
        const queueTarget = messageQueueTarget;
        const queueSessionId = currentSessionId;
        const keepSessionAgent = !(currentAgentName && useSelectionStore.getState().getSessionAgentPick(queueSessionId) === currentAgentName);
        const keepSessionModel = keepSessionAgent && !(currentProviderId && currentModelId && isSessionModelChosen(queueSessionId, currentProviderId, currentModelId));
        const settleModelPick = useSelectionStore.getState().captureSessionModelPickSettlement(
            queueSessionId, currentProviderId, currentModelId, queueRuntimeKey,
        );
        const resumeAfterQueue = prepareUserMessageResume(queueSessionId, queueRuntimeKey);
        const messageToQueue = withoutShareLinkKeys(inputSnapshot.message.replace(/^\n+|\n+$/g, ''));
        const sendConfig = currentProviderId && currentModelId ? {
            providerID: currentProviderId,
            modelID: currentModelId,
            agent: currentAgentName ?? undefined,
            variant: currentVariant ?? undefined,
            ...(keepSessionModel && { keepSessionModel: true }),
            ...(keepSessionAgent && { keepSessionAgent: true }),
        } : undefined;
        if (inputMode === 'shell') {
            if (!isQueueRuntime() || !messageToQueue.trim()) return;
            const files = useInputStore.getState().getAttachedFiles(chatDraftIdentity);
            endPreparation();
            clearDraft(chatDraftIdentity, inputSnapshot.message);
            if (files.length) clearAttachedFiles(chatDraftIdentity);
            if (!isMobile) composerRef.current?.focus();
            try {
                await addToQueue(queueTarget, { content: messageToQueue, text: messageToQueue, sendConfig });
                void resumeAfterQueue().catch(console.warn);
            } catch {
                toast.error(t('chat.queuedMessage.toast.queueFailed'));
                restoreDraft(chatDraftIdentity, messageToQueue, new Set());
                if (files.length) useInputStore.getState().restoreAttachedFiles(files, chatDraftIdentity);
            }
            return;
        }
        if (!(await readSessionMentionsBeforeSend(messageToQueue)) || !isQueueRuntime()) return;
        const cited = attachmentsToSend(messageToQueue);
        const composerAttachments = sanitizeAttachmentsForSend(cited);

        const canReadMentions = () => isQueueRuntime() && !isChatActionUnavailable();
        const readOnSendMentions = await prepareReadOnSendMentions(
            [messageToQueue],
            new Set(composerAttachments.map((attachment) => attachment.filename)),
            canReadMentions,
            composerAttachments,
        );
        if (!canReadMentions() || readOnSendMentions.status === 'cancelled') return;
        if (readOnSendMentions.status === 'failed') {
            toast.error(t('chat.chatInput.toast.attachNamedFailed', { name: readOnSendMentions.filename }));
            return;
        }
        const linked = referencesLinkedIn(messageToQueue, connectedComposerReferences(linkedReferences));
        const linkedToQueue = markSharedPages(withReferencesFromText(linked, referenceLinksIn(messageToQueue)));
        const markedMessage = withSharedPageMarkers(messageToQueue, linkedToQueue);
        const agentMention = parseAgentMentions(markedMessage, mentionableAgents());
        const { attachments: extractedMentionAttachments } = extractInlineFileMentions(markedMessage, readOnSendMentions.prepared, composerAttachments);
        // external: #3898 OpenCode rejects the entire prompt when an inline file mention does not exist.
        const { sendable: mentionAttachments } = await filterMissingInlineAttachments(
            extractedMentionAttachments,
            opencodeClient,
        );
        if (!isQueueRuntime() || isChatActionUnavailable()) return;
        let attachmentsToQueue = [...composerAttachments, ...mentionAttachments];
        try {
            if (currentProviderId && currentModelId) {
                attachmentsToQueue = await attachedFilesForModel(
                    { providerID: currentProviderId, modelID: currentModelId }, attachmentsToQueue, queueTarget.directory, isQueueRuntime,
                );
            }
        } catch (error) {
            if (!isQueueRuntime()) return;
            if (!(error instanceof AttachmentPathSaveError)) throw error;
            toast.error(t(error.toastKey, { files: error.filenames.join(', ') }));
            return;
        }
        if (!isQueueRuntime()) return;
        const availableSkillNames = new Set(
            availableSkills.map((skill) => skill.name),
        );
        const skillNames = collectInlineSkillMentions(markedMessage, availableSkillNames);
        const expandSnippetText = async (text: string) => {
            if (!isQueueRuntime()) return text;
            return useSnippetsStore.getState().expandText(text, queueTarget.directory);
        };
        const textToQueue = await expandSnippetText(markedMessage).catch((error) => {
            console.warn('[queue] Failed to expand snippets, queueing original text:', error);
            return markedMessage;
        });

        if (!isQueueRuntime()) return;
        const syntheticParts = takeOwnPendingParts(pendingPartsAtStart, consumePendingSyntheticParts(mailboxTarget, pendingPartsAtStart), draftKey);
        const draftTarget = inlineDraftTarget;
        const drafts = draftTarget ? consumeDrafts(draftTarget) : [];
        const expandedDrafts = await expandCommentSnippets(drafts, expandSnippetText);
        if (!isQueueRuntime()) {
            if (draftTarget && drafts.length > 0) useInlineCommentDraftStore.getState().restoreDrafts(draftTarget, drafts);
            if (syntheticParts.length > 0) holdForDraft(chatDraftIdentity, { goal: null, synthetic: withContextIds(syntheticParts) });
            return;
        }
        const actionsNote = currentSessionId
            ? planRunningActionsNote(currentSessionId, collectRunningActions(projectActionsRef.current))
            : null;
        const context = buildComposerContext({
            inlineComments: expandedDrafts,
            synthetic: [...syntheticParts, ...(actionsNote?.text ? [{ text: actionsNote.text }] : [])],
            references: [...linkedToQueue.map(toContextReference), ...sessionMentionsIn(messageToQueue)],
        });
        const goalArm = textToQueue.trim()
            ? useSessionGoalArmStore.getState().consume()
            : { armed: false, objectiveOverride: null };
        const goalSettings = useUIStore.getState();
        const goal: QueuedMessageGoal | undefined = goalArm.armed ? {
            tokenBudget: goalSettings.sessionGoalDefaultBudgetEnabled ? goalSettings.sessionGoalDefaultBudget : null,
        } : undefined;
        if (goal && goalArm.objectiveOverride?.trim()) goal.objective = goalArm.objectiveOverride;

        endPreparation();
        clearDraft(chatDraftIdentity, inputSnapshot.message);
        if (cited.length > 0) {
            clearAttachedFiles(chatDraftIdentity);
        }
        setLinkedReferencesFor(chatDraftIdentity, []);
        if (!isMobile) {
            composerRef.current?.focus();
        }

        try {
            await addToQueue(queueTarget, {
                content: markedMessage,
                text: textToQueue,
                agentMention,
                skills: skillNames.length > 0 ? skillNames : undefined,
                attachments: attachmentsToQueue.length > 0 ? attachmentsToQueue : undefined,
                context: context.length > 0 ? context : undefined,
                sendConfig,
                goal,
            });
        } catch (error) {
            console.warn('[queue] failed to queue message:', error);
            toast.error(t('chat.queuedMessage.toast.queueFailed'));
            if (goalArm.armed) useSessionGoalArmStore.getState().setArmed(true, goalArm.objectiveOverride);
            recoverPrompt(draftKey, () => {
                restoreDraft(chatDraftIdentity, messageToQueue, new Set());
                if (cited.length > 0) useInputStore.getState().restoreAttachedFiles(composerAttachments, chatDraftIdentity);
            });
            if (draftTarget && drafts.length > 0) {
                useInlineCommentDraftStore.getState().restoreDrafts(draftTarget, drafts);
            }
            if (syntheticParts.length > 0) {
                holdForDraft(chatDraftIdentity, { goal: null, synthetic: withContextIds(syntheticParts) });
            }
            updateLinkedReferencesFor(chatDraftIdentity, (current) => withComposerReferences(linked, current));
            return;
        }
        if (queueSessionId && currentAgentName) {
            useSelectionStore.getState().settleSessionAgentPick(queueSessionId, currentAgentName);
        }
        settleModelPick();
        void resumeAfterQueue().catch(console.warn);
        recordLinkedReferences(queueSessionId, queueTarget.directory, linkedToQueue);
        if (currentSessionId) actionsNote?.commit(currentSessionId);
    }, [getCurrentInputSnapshot, currentSessionId, messageQueueTarget, inputMode, captureMode, currentChatDraftIdentityRef, queueActionScope, recoverPrompt, draftText.composerText, hasDrafts, guestCommands, attachmentsToSend, sanitizeAttachmentsForSend, prepareReadOnSendMentions, extractInlineFileMentions, mentionableAgents, availableSkills, consumePendingSyntheticParts, mailboxTarget, inlineDraftTarget, consumeDrafts, linkedReferences, clearAttachedFiles, chatDraftIdentity, setLinkedReferencesFor, updateLinkedReferencesFor, isMobile, isMobileCommentOpen, addToQueue, currentProviderId, currentModelId, selection.currentModelMetadata, currentAgentName, currentVariant, t, readSessionMentionsBeforeSend, sessionMentionsIn, referenceLinksIn, restoreDraft, clearDraft, waitForPendingAttachments, largeTextPasteOffer, projectActionsRef, handleSubmitRef, sendHeldByMissingFolderRef, composerRef, holdSend, setOpenSharedPageKey]);
    queueComposerRef.current = queueComposer;

    const handleQueueMessage = React.useCallback(async (startedInDraft?: string | null, panelAsked?: boolean) => {
        const draftKey = chatDraftIdentity ? getChatDraftIdentityKey(chatDraftIdentity) : null;
        if (startedInDraft !== undefined && startedInDraft !== draftKey) return;
        if (preparationsRef.current.has(draftKey)) return;
        const endPreparation = beginPreparation(preparationsRef.current, draftKey);
        try {
            await queueComposer(startedInDraft, endPreparation, panelAsked);
        } finally {
            endPreparation();
        }
    }, [chatDraftIdentity, preparationsRef, queueComposer]);

    const restoreQueuedContext = React.useCallback((
        context: readonly QueuedContextPart[],
        owner?: QueuedContextOwner,
    ) => {
        const updateReferences = owner?.updateReferences ?? updateLinkedReferences;
        const restoreComment = (draft: NonNullable<ReturnType<typeof draftFromContextPayload>>) => {
            const drafts = useInlineCommentDraftStore.getState();
            if (!owner) {
                if (inlineDraftTarget) drafts.addDraft(inlineDraftTarget, draft, { written: true });
                return;
            }
            if (owner.inlineDraftTarget) drafts.restoreWrittenDraft({ ...owner.inlineDraftTarget, runtimeKey: owner.runtimeKey }, draft);
        };
        const synthetic: SyntheticContextPart[] = [];
        const restored: Exclude<ComposerReference, { kind: 'shared-page' }>[] = [];
        const sharedPages: ComposerReference[] = [];
        const mentions: SessionReference[] = [];
        for (const part of context) {
            if (part.kind === 'synthetic') {
                synthetic.push({ text: part.text, synthetic: true, ...(part.id && { id: part.id }) });
                continue;
            }
            if (part.kind !== 'context') continue;
            const payload = part.metadata[CONTEXT_METADATA_KEY];
            if (payload.kind === 'shared-page') {
                sharedPages.push({
                    kind: 'shared-page',
                    shareKey: payload.receivedId ?? payload.host,
                    receivedId: payload.receivedId,
                    host: payload.host,
                    title: payload.title || null,
                    opened: payload.opened,
                    contextText: payload.marker && part.text.startsWith(`${payload.marker}\n`)
                        ? part.text.slice(payload.marker.length + 1) : part.text,
                });
            } else if (payload.kind === 'repository-issue') {
                restored.push({
                    kind: 'repository-issue',
                    ...(payload.provider ? { provider: payload.provider } : {}),
                    number: payload.number,
                    title: payload.title,
                    url: payload.url,
                    contextText: part.text,
                });
            } else if (payload.kind === 'repository-discussion') {
                restored.push({
                    kind: 'repository-discussion',
                    provider: payload.provider,
                    number: payload.number,
                    title: payload.title,
                    url: payload.url,
                    contextText: part.text,
                });
            } else if (payload.kind === 'change-request') {
                const reference: Extract<ComposerReference, { kind: 'change-request' }> = {
                    kind: 'change-request',
                    provider: payload.provider ?? 'github',
                    number: payload.number,
                    title: payload.title,
                    url: payload.url,
                    head: '',
                    base: '',
                    includeDiff: false,
                    contextText: part.text,
                };
                if (payload.sourceLinks) reference.sourceLinks = payload.sourceLinks;
                restored.push(reference);
            } else if (payload.kind === 'tracker-item') {
                const reference: Extract<ComposerReference, { kind: 'tracker-item' }> = {
                    kind: 'tracker-item',
                    provider: payload.provider,
                    identifier: payload.identifier,
                    title: payload.title,
                    url: payload.url,
                    contextText: part.text,
                };
                if (payload.instance) reference.instance = payload.instance;
                restored.push(reference);
            } else if (payload.kind === 'session') {
                mentions.push({ kind: 'session', sessionId: payload.sessionId, title: payload.title, contextText: part.text });
            } else if (payload.kind === 'session-message') {
                mentions.push({
                    kind: 'session-message',
                    sessionId: payload.sessionId,
                    messageId: payload.messageId,
                    sessionTitle: payload.sessionTitle,
                    excerpt: payload.excerpt,
                    contextText: part.text,
                });
            } else if (payload.kind === 'guest-issue' || payload.kind === 'guest-pr') {
                restored.push({
                    kind: 'guest',
                    providerId: payload.providerId,
                    id: payload.id,
                    title: payload.title,
                    url: payload.url,
                    contextText: part.text,
                    thread: payload.kind === 'guest-pr' ? 'pull' : 'issue',
                    data: payload.data,
                });
            } else {
                const draft = draftFromContextPayload(payload);
                if (draft) restoreComment(draft);
            }
        }
        const chips: ComposerReference[] = [...restored, ...sharedPages];
        if (chips.length > 0) {
            updateReferences((current) => withComposerReferences(current, chips));
        }
        rememberSessionMentions(mentions);
        holdForDraft(chatDraftIdentity, { goal: null, synthetic });
    }, [chatDraftIdentity, inlineDraftTarget, rememberSessionMentions, updateLinkedReferences]);

    const restoreQueuedPrompt = React.useCallback((messages: readonly QueuedMessage[], runtimeKey: string) => {
        const owner = {
            runtimeKey,
            inlineDraftTarget,
            updateReferences: (update: Parameters<typeof updateLinkedReferencesFor>[1]) => updateLinkedReferencesFor(chatDraftIdentity, update),
        };
        const restored = messages.map(queued => ({ queued, attachments: (queued.attachments ?? []).map(withOriginalAttachment) }));
        const texts = restored.map(({ queued, attachments }) => withMissingCitations(restoreSharedPageLinks(queued.content, queued.context), attachments)).filter(Boolean);
        if (texts.length > 0) restoreDraft(chatDraftIdentity, texts.join('\n\n'), new Set());
        for (const { queued, attachments } of restored) {
            useInputStore.getState().restoreAttachedFiles(attachments, chatDraftIdentity);
            const context = queued.context ?? [];
            restoreQueuedContext(context.filter((part) => part.kind !== 'synthetic'), owner);
            holdForDraft(chatDraftIdentity, {
                goal: queued.goal ? { objective: queued.goal.objective ?? null } : null,
                synthetic: context.flatMap((part) => part.kind === 'synthetic' ? [{ text: part.text, synthetic: true as const, ...(part.id && { id: part.id }) }] : []),
            });
        }
    }, [chatDraftIdentity, inlineDraftTarget, restoreDraft, restoreQueuedContext, updateLinkedReferencesFor]);

    const restoreQueuedToDraft = React.useCallback((messages: readonly QueuedMessage[], runtimeKey: string) => {
        if (!messages.length) return;
        const key = chatDraftIdentity ? getChatDraftIdentityKey(chatDraftIdentity) : null;
        recoverPrompt(key, () => restoreQueuedPrompt(messages, runtimeKey));
    }, [chatDraftIdentity, recoverPrompt, restoreQueuedPrompt]);

    const handleQueuedMessageEdit = React.useCallback((messageId: string) => {
        if (!messageQueueTarget) return;
        const editRuntimeKey = getRuntimeKey();
        void popQueuedToInput(messageQueueTarget, messageId, queueActionScope.current ?? undefined).then((queued) => {
            if (!queued) return;
            const shownDraft = currentChatDraftIdentityRef.current;
            if (inputMode === 'shell' || !captureMode() || (chatDraftIdentity && (!shownDraft || getChatDraftIdentityKey(shownDraft) !== getChatDraftIdentityKey(chatDraftIdentity)))) {
                restoreQueuedToDraft([queued], editRuntimeKey);
                return;
            }
            const attachments = (queued.attachments ?? []).map(withOriginalAttachment);
            if (attachments.length > 0) {
                const currentAttachments = useInputStore.getState().attachedFiles;
                useInputStore.getState().setAttachedFiles([...currentAttachments, ...attachments]);
            }
            const queuedText = withMissingCitations(restoreSharedPageLinks(queued.content, queued.context), attachments);
            const draft = getCurrentInputSnapshot().message.replace(/\s+$/, '');
            setMessage(draft.trim() ? `${draft}\n\n${queuedText}` : queuedText);
            if (queued.goal) useSessionGoalArmStore.getState().setArmed(true, queued.goal.objective ?? null);
            restoreQueuedContext(queued.context ?? []);
            setTimeout(() => {
                composerRef.current?.focus();
            }, 0);
        }).catch((error) => {
            console.warn('[queue] failed to take queued message for editing:', error);
            toast.error(t('chat.queuedMessage.toast.takeFailed'));
        });
    }, [messageQueueTarget, queueActionScope, popQueuedToInput, inputMode, captureMode, currentChatDraftIdentityRef, chatDraftIdentity, restoreQueuedToDraft, restoreQueuedContext, t, getCurrentInputSnapshot, setMessage, composerRef]);

    const handleQueuedMessageSend = React.useCallback((messageId: string) => {
        if (!messageQueueTarget || isChatActionUnavailable()) return;
        const queue = useMessageQueueStore.getState();
        const pending = queue.capturePendingQueueItem(messageQueueTarget, messageId, queueActionScope.current ?? undefined);
        void handleSubmitRef.current({
            queuedOnly: true, queuedMessageId: messageId, delivery: 'steer',
            ...(pending && { pendingQueueItem: { ...pending, sendConfig: queue.getQueueForTarget(messageQueueTarget).find(({ id }) => id === messageId)?.sendConfig } }),
        });
    }, [handleSubmitRef, messageQueueTarget, queueActionScope]);

    return {
        handleQueueMessage, handleQueuedMessageEdit, handleQueuedMessageSend, restoreQueuedToDraft,
    };
}
