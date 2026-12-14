import type { useI18n } from '@/lib/i18n';
import { isChatActionUnavailable } from '@/components/connection/connectionRecovery';
import type { useComposerSessionScope } from '@/components/chat/composer/input/useComposerSessionScope';
import type { useComposerSendAvailability } from '@/components/chat/composer/input/useComposerSendAvailability';
import type { useComposerSelection } from './useComposerSelection';
import type { useComposerReferenceDrafts } from '@/components/chat/composer/input/useComposerReferenceDrafts';
import type { useComposerQueueState } from '@/components/chat/composer/input/useComposerQueueState';
import type { useComposerPreferences } from '@/components/chat/composer/input/useComposerPreferences';
import type { useComposerMentionAttachments } from '@/components/chat/composer/input/useComposerMentionAttachments';
import type { useComposerLanguage } from '@/components/chat/composer/input/useComposerLanguage';
import type { useComposerInlineContext } from '@/components/chat/composer/input/useComposerInlineContext';
import type { useComposerEditorState } from './useComposerEditorState';
import type { useComposerDraftText } from '@/components/chat/composer/input/useComposerDraftText';
import type { useComposerDraftHistory } from '@/components/chat/composer/input/useComposerDraftHistory';
import type { useComposerAttachmentWork } from '@/components/chat/composer/input/useComposerAttachmentWork';
import type { useComposerLargePasteState } from '@/components/chat/composer/input/useComposerLargePasteState';
import type { ComposerSendHandlers } from '@/components/chat/composer/input/composerSendHandlers';
import React from 'react';
import { useUIStore } from '@/stores/useUIStore';
import type { useMessageQueueStore, QueuedContextPart, QueuedMessage, QueuedMessageGoal } from '@/stores/messageQueueStore';
import { withOriginalAttachment } from '@/stores/messageQueueAttachments';
import { useSessionGoalArmStore } from '@/stores/useSessionGoalArmStore';
import { holdForDraft, takeOwnPendingParts } from '@/stores/useHeldQueuedSendStore';
import { useSelectionStore } from '@/sync/selection-store';
import type { isSessionModelChosen } from '@/sync/session-selection';
import type { prepareUserMessageResume } from '@/sync/user-message-resume';
import { attachedFilesForModel, AttachmentPathSaveError } from '@/sync/model-attachment-paths';
import { useInputStore, type SyntheticContextPart } from '@/sync/input-store';
import { withContextIds } from '@/sync/synthetic-context-part';
import { useInlineCommentDraftStore, type InlineCommentDraftTarget } from '@/stores/useInlineCommentDraftStore';
import { useSnippetsStore } from '@/stores/useSnippetsStore';
import { captureRuntimeInstance, getRuntimeKey } from '@/lib/runtime-switch';
import { getChatDraftIdentityKey } from '@/lib/chatDraftPersistence';
import { parseAgentMentions } from '@/lib/messages/agentMentions';
import type * as ContextParts from '@/lib/messages/contextParts';
import { toast } from '../../../../../ui/toast';
import { collectRunningActions, planRunningActionsNote } from '@/components/chat/lib/runningActionsNote';
import { toContextReference, withComposerReferences, type ComposerReference } from '@/components/chat/composer/composerReferences';
import { referencesLinkedIn, withoutSharedPageLinks, withReferencesFromText } from '@/components/chat/composer/referenceLinks';
import { type SessionReference } from '@/components/chat/composer/sessionReferences';
import { routeGuestSlashCommand } from '@/components/chat/composer/submit/guestCommands';
import { opencodeClient } from '@/lib/opencode/client';
import { withMissingCitations } from '@/lib/attachmentIdentity';
import { filterMissingInlineAttachments } from '@/components/chat/composer/attachments/inlineMentionAttachments';
import type * as OutgoingMessage from '@/components/chat/composer/submit/buildOutgoingMessage';
import { planLocalSlashCommand } from '@/components/chat/composer/submit/slashCommands';
import { withoutShareLinkKeys } from '@/lib/received-pages/link';
import type { withRegisteredSharedPages } from '@/components/chat/sharePages/received/takeShareLink';
import { collectInlineSkillMentions } from '@/components/chat/composer/input/composerMentionTokens';
import type { recordLinkedReferences } from '@/components/chat/composer/input/recordLinkedReferences';
import { saveAttachmentsHeldForSend } from '@/components/chat/composer/input/saveAttachmentsHeldForSend';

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
    draftText: Pick<ReturnType<typeof useComposerDraftText>, 'setMessage' | 'currentChatDraftIdentityRef'>;
    draftHistory: Pick<ReturnType<typeof useComposerDraftHistory>, 'restoreDraft' | 'clearDraft'>;
    editorState: Pick<ReturnType<typeof useComposerEditorState>, 'composerRef'>;
    sendHandlers: Pick<ComposerSendHandlers, 'handleQueueMessageRef' | 'handleSubmitRef'>;
    sendAvailability: Pick<ReturnType<typeof useComposerSendAvailability>, 'getCurrentInputSnapshot'>;
    sessionScope: Pick<ReturnType<typeof useComposerSessionScope>, 'currentSessionId' | 'inputMode' | 'sendHeldByMissingFolderRef' | 'consumePendingSyntheticParts' | 'projectActionsRef' | 'clearAttachedFiles' | 'chatDraftIdentity'>;
    queueState: Pick<ReturnType<typeof useComposerQueueState>, 'messageQueueTarget' | 'queueActionScope' | 'addToQueue' | 'popQueuedToInput'>;
    language: Pick<ReturnType<typeof useComposerLanguage>, 'guestCommands' | 'readSessionMentionsBeforeSend' | 'linkedReferences' | 'availableSkills' | 'referenceLinksIn' | 'sessionMentionsIn' | 'rememberSessionMentions'>;
    selection: Pick<ReturnType<typeof useComposerSelection>, 'currentProviderId' | 'currentModelId' | 'mailboxTarget' | 'currentAgentName' | 'currentVariant'>;
    mentionAttachments: Pick<ReturnType<typeof useComposerMentionAttachments>, 'sanitizeAttachmentsForSend' | 'prepareReadOnSendMentions' | 'mentionableAgents' | 'extractInlineFileMentions'>;
    referenceDrafts: Pick<ReturnType<typeof useComposerReferenceDrafts>, 'setLinkedReferencesFor' | 'updateLinkedReferencesFor' | 'updateLinkedReferences'>;
    preferences: Pick<ReturnType<typeof useComposerPreferences>, 'isMobile'>;
    /**
     * React calls these packages/ui functions directly; their modules reach the sync layer's
     * per-event code (`sync/session-actions.ts` and what imports it). The host passes them in: the
     * NSH app's native counterparts (`openchamber-native` `Data`), or packages/ui's own functions
     * where a test runs the hook under the React stores.
     */
    live: {
        prepareUserMessageResume: typeof prepareUserMessageResume;
        withRegisteredSharedPages: typeof withRegisteredSharedPages;
        recordLinkedReferences: typeof recordLinkedReferences;
        isSessionModelChosen: typeof isSessionModelChosen;
        messages: Pick<typeof ContextParts, 'CONTEXT_METADATA_KEY' | 'draftFromContextPayload'> & Pick<typeof OutgoingMessage, 'buildComposerContext' | 'expandCommentSnippets'>;
        /** The follow-up queue (`stores/messageQueueStore.ts` in React). */
        messageQueue: Pick<ReturnType<typeof useMessageQueueStore.getState>, 'capturePendingQueueItem' | 'getQueueForTarget'>;
    };
};

export function useComposerQueueActions({
    inlineContext, attachmentWork, largePasteState, i18n, draftText, draftHistory, editorState, sendHandlers, sendAvailability,
    sessionScope, queueState, language, selection, mentionAttachments, referenceDrafts,
    preferences, live,
}: Dependencies) {
    const { prepareUserMessageResume, withRegisteredSharedPages, recordLinkedReferences, isSessionModelChosen } = live;
    const { CONTEXT_METADATA_KEY, draftFromContextPayload, buildComposerContext, expandCommentSnippets } = live.messages;
    const { isMobileCommentOpen, hasDrafts, attachmentsToSend, inlineDraftTarget, consumeDrafts } = inlineContext;
    const { waitForPendingAttachments } = attachmentWork;
    const { largeTextPasteOffer } = largePasteState;
    const { t } = i18n;
    const { setMessage, currentChatDraftIdentityRef } = draftText;
    const { restoreDraft, clearDraft } = draftHistory;
    const { composerRef } = editorState;
    const { handleQueueMessageRef, handleSubmitRef } = sendHandlers;
    const { getCurrentInputSnapshot } = sendAvailability;
    const {
        currentSessionId, inputMode, sendHeldByMissingFolderRef, consumePendingSyntheticParts,
        projectActionsRef, clearAttachedFiles, chatDraftIdentity,
    } = sessionScope;
    const { messageQueueTarget, queueActionScope, addToQueue, popQueuedToInput } = queueState;
    const {
        guestCommands, readSessionMentionsBeforeSend, linkedReferences, availableSkills,
        referenceLinksIn, sessionMentionsIn, rememberSessionMentions,
    } = language;
    const { currentProviderId, currentModelId, mailboxTarget, currentAgentName, currentVariant } = selection;
    const {
        sanitizeAttachmentsForSend, prepareReadOnSendMentions, mentionableAgents,
        extractInlineFileMentions,
    } = mentionAttachments;
    const { setLinkedReferencesFor, updateLinkedReferencesFor, updateLinkedReferences } = referenceDrafts;
    const { isMobile } = preferences;

    const handleQueueMessage = React.useCallback(async (startedInDraft?: string | null) => {
        if (isChatActionUnavailable() || isMobileCommentOpen()) return;
        const draftKey = chatDraftIdentity ? getChatDraftIdentityKey(chatDraftIdentity) : null;
        if (startedInDraft !== undefined && startedInDraft !== draftKey) return;
        if (largeTextPasteOffer) return;
        const pendingPartsAtStart = useInputStore.getState().getPendingSyntheticParts(mailboxTarget) ?? [];
        if (await waitForPendingAttachments()) {
            void handleQueueMessageRef.current(draftKey);
            return;
        }
        if (isChatActionUnavailable()) return;
        const sent = attachmentsToSend(getCurrentInputSnapshot().message);
        const held = await saveAttachmentsHeldForSend(chatDraftIdentity, messageQueueTarget?.directory ?? undefined, sent, t);
        if (held === 'stopped') return;
        if (held === 'saved') {
            void handleQueueMessageRef.current(draftKey);
            return;
        }
        const inputSnapshot = getCurrentInputSnapshot();
        if (!inputSnapshot.hasContent || !currentSessionId || !messageQueueTarget) return;

        if (planLocalSlashCommand(inputSnapshot.message, inputMode, hasDrafts, true)
            || routeGuestSlashCommand(inputSnapshot.message, inputMode, guestCommands)) {
            void handleSubmitRef.current({ startedInDraft: draftKey });
            return;
        }
        if (sendHeldByMissingFolderRef.current()) return;
        const queueRuntimeKey = getRuntimeKey();
        const isQueueRuntime = captureRuntimeInstance();
        const queueTarget = messageQueueTarget;
        const queueSessionId = currentSessionId;
        const keepSessionAgent = !(currentAgentName && useSelectionStore.getState().getSessionAgentPick(queueSessionId) === currentAgentName);
        const keepSessionModel = keepSessionAgent && !(currentProviderId && currentModelId && isSessionModelChosen(queueSessionId, currentProviderId, currentModelId));
        const settleModelPick = useSelectionStore.getState().captureSessionModelPickSettlement(
            queueSessionId, currentProviderId, currentModelId, queueRuntimeKey,
        );
        const resumeAfterQueue = prepareUserMessageResume(queueSessionId, queueRuntimeKey);
        const messageToQueue = withoutShareLinkKeys(inputSnapshot.message.replace(/^\n+|\n+$/g, ''));
        if (!(await readSessionMentionsBeforeSend(messageToQueue))) return;
        const composerAttachments = sanitizeAttachmentsForSend(attachmentsToSend(messageToQueue));

        const readOnSendMentions = await prepareReadOnSendMentions(
            [messageToQueue],
            new Set(composerAttachments.map((attachment) => attachment.filename)),
            queueRuntimeKey,
            composerAttachments,
        );
        if (isChatActionUnavailable() || readOnSendMentions.status === 'runtime-changed') return;
        if (readOnSendMentions.status === 'failed') {
            toast.error(t('chat.chatInput.toast.attachNamedFailed', { name: readOnSendMentions.filename }));
            return;
        }
        const { sanitizedText, mention } = parseAgentMentions(withoutSharedPageLinks(messageToQueue, linkedReferences), mentionableAgents());
        const { attachments: extractedMentionAttachments } = extractInlineFileMentions(sanitizedText, readOnSendMentions.prepared, composerAttachments);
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
            toast.error(t('chat.chatInput.toast.textModelImageSaveFailed', { files: error.filenames.join(', ') }));
            return;
        }
        if (!isQueueRuntime()) return;
        const availableSkillNames = new Set(
            availableSkills.map((skill) => skill.name),
        );
        const skillNames = collectInlineSkillMentions(sanitizedText, availableSkillNames);
        const textToQueue = await useSnippetsStore.getState().expandText(sanitizedText).catch((error) => {
            console.warn('[queue] Failed to expand snippets, queueing original text:', error);
            return sanitizedText;
        });

        const syntheticParts = takeOwnPendingParts(pendingPartsAtStart, consumePendingSyntheticParts(mailboxTarget, pendingPartsAtStart), draftKey);
        const draftTarget = inlineDraftTarget;
        const drafts = draftTarget ? consumeDrafts(draftTarget) : [];
        const linked = referencesLinkedIn(messageToQueue, linkedReferences);
        const linkedToQueue = await withRegisteredSharedPages(withReferencesFromText(linked, referenceLinksIn(messageToQueue)));
        const expandedDrafts = await expandCommentSnippets(drafts, useSnippetsStore.getState().expandText);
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

        clearDraft(chatDraftIdentity, inputSnapshot.message);
        if (composerAttachments.length > 0) {
            clearAttachedFiles(chatDraftIdentity);
        }
        setLinkedReferencesFor(chatDraftIdentity, []);
        if (!isMobile) {
            composerRef.current?.focus();
        }

        try {
            await addToQueue(queueTarget, {
                content: messageToQueue,
                text: textToQueue,
                agentMention: mention?.name,
                skills: skillNames.length > 0 ? skillNames : undefined,
                attachments: attachmentsToQueue.length > 0 ? attachmentsToQueue : undefined,
                context: context.length > 0 ? context : undefined,
                sendConfig: currentProviderId && currentModelId ? {
                    providerID: currentProviderId,
                    modelID: currentModelId,
                    agent: currentAgentName ?? undefined,
                    variant: currentVariant ?? undefined,
                    ...(keepSessionModel && { keepSessionModel: true }),
                    ...(keepSessionAgent && { keepSessionAgent: true }),
                } : undefined,
                goal,
            });
        } catch (error) {
            console.warn('[queue] failed to queue message:', error);
            toast.error(t('chat.queuedMessage.toast.queueFailed'));
            if (goalArm.armed) useSessionGoalArmStore.getState().setArmed(true, goalArm.objectiveOverride);
            restoreDraft(chatDraftIdentity, messageToQueue, new Set());
            if (composerAttachments.length > 0) {
                useInputStore.getState().restoreAttachedFiles(composerAttachments, chatDraftIdentity);
            }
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
        if (inputMode !== 'shell') settleModelPick();
        void resumeAfterQueue().catch(console.warn);
        recordLinkedReferences(queueSessionId, queueTarget.directory, linkedToQueue);
        if (currentSessionId) actionsNote?.commit(currentSessionId);
    }, [getCurrentInputSnapshot, currentSessionId, messageQueueTarget, inputMode, hasDrafts, guestCommands, attachmentsToSend, sanitizeAttachmentsForSend, prepareReadOnSendMentions, extractInlineFileMentions, mentionableAgents, availableSkills, consumePendingSyntheticParts, mailboxTarget, inlineDraftTarget, consumeDrafts, linkedReferences, clearAttachedFiles, chatDraftIdentity, setLinkedReferencesFor, updateLinkedReferencesFor, isMobile, isMobileCommentOpen, addToQueue, currentProviderId, currentModelId, currentAgentName, currentVariant, t, readSessionMentionsBeforeSend, sessionMentionsIn, referenceLinksIn, restoreDraft, clearDraft, waitForPendingAttachments, largeTextPasteOffer, projectActionsRef, handleSubmitRef, handleQueueMessageRef, sendHeldByMissingFolderRef, composerRef]);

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
                    contextText: part.text,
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

    const restoreQueuedToDraft = React.useCallback((messages: readonly QueuedMessage[], runtimeKey: string) => {
        const owner = {
            runtimeKey,
            inlineDraftTarget,
            updateReferences: (update: Parameters<typeof updateLinkedReferencesFor>[1]) => updateLinkedReferencesFor(chatDraftIdentity, update),
        };
        const texts = messages.map((queued) => withMissingCitations(queued.content, queued.attachments ?? [])).filter(Boolean);
        if (texts.length > 0) restoreDraft(chatDraftIdentity, texts.join('\n\n'), new Set());
        for (const queued of messages) {
            useInputStore.getState().restoreAttachedFiles((queued.attachments ?? []).map(withOriginalAttachment), chatDraftIdentity);
            const context = queued.context ?? [];
            restoreQueuedContext(context.filter((part) => part.kind !== 'synthetic'), owner);
            holdForDraft(chatDraftIdentity, {
                goal: queued.goal ? { objective: queued.goal.objective ?? null } : null,
                synthetic: context.flatMap((part) => part.kind === 'synthetic' ? [{ text: part.text, synthetic: true as const, ...(part.id && { id: part.id }) }] : []),
            });
        }
    }, [chatDraftIdentity, inlineDraftTarget, restoreDraft, restoreQueuedContext, updateLinkedReferencesFor]);

    const handleQueuedMessageEdit = React.useCallback((messageId: string) => {
        if (!messageQueueTarget) return;
        const editRuntimeKey = getRuntimeKey();
        void popQueuedToInput(messageQueueTarget, messageId, queueActionScope.current ?? undefined).then((queued) => {
            if (!queued) return;
            const shownDraft = currentChatDraftIdentityRef.current;
            if (chatDraftIdentity && (!shownDraft || getChatDraftIdentityKey(shownDraft) !== getChatDraftIdentityKey(chatDraftIdentity))) {
                restoreQueuedToDraft([queued], editRuntimeKey);
                return;
            }
            if (queued.attachments && queued.attachments.length > 0) {
                const currentAttachments = useInputStore.getState().attachedFiles;
                useInputStore.getState().setAttachedFiles([...currentAttachments, ...queued.attachments.map(withOriginalAttachment)]);
            }
            const queuedText = withMissingCitations(queued.content, queued.attachments ?? []);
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
    }, [messageQueueTarget, queueActionScope, popQueuedToInput, currentChatDraftIdentityRef, chatDraftIdentity, restoreQueuedToDraft, restoreQueuedContext, t, getCurrentInputSnapshot, setMessage, composerRef]);

    const handleQueuedMessageSend = React.useCallback((messageId: string) => {
        if (!messageQueueTarget || isChatActionUnavailable()) return;
        const queue = live.messageQueue;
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
