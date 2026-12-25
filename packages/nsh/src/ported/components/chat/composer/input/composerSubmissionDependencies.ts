import type { ChatInputProps } from "@/components/chat/composer/input/chatInputProps";
import type { ComposerSendHandlers } from "@/components/chat/composer/input/composerSendHandlers";
import type { recordLinkedReferences } from "@/components/chat/composer/input/recordLinkedReferences";
import type { useComposerAttachmentWork } from "@/components/chat/composer/input/useComposerAttachmentWork";
import type { useComposerColumn } from "@/components/chat/composer/input/useComposerColumn";
import type { useComposerDraftHistory } from "@/components/chat/composer/input/useComposerDraftHistory";
import type { useComposerDraftText } from "@/components/chat/composer/input/useComposerDraftText";
import type { useComposerExpansion } from "@/components/chat/composer/input/useComposerExpansion";
import type { useComposerInlineContext } from "@/components/chat/composer/input/useComposerInlineContext";
import type { useComposerLanguage } from "@/components/chat/composer/input/useComposerLanguage";
import type { useComposerLargePasteState } from "@/components/chat/composer/input/useComposerLargePasteState";
import type { useComposerMentionAttachments } from "@/components/chat/composer/input/useComposerMentionAttachments";
import type { useComposerParallelRun } from "@/components/chat/composer/input/useComposerParallelRun";
import type { useComposerPermissionSettings } from "@/components/chat/composer/input/useComposerPermissionSettings";
import type { useComposerPreferences } from "@/components/chat/composer/input/useComposerPreferences";
import type { useComposerQueueState } from "@/components/chat/composer/input/useComposerQueueState";
import type { useComposerReferenceDrafts } from "@/components/chat/composer/input/useComposerReferenceDrafts";
import type { useComposerRuntime } from "@/components/chat/composer/input/useComposerRuntime";
import type { useComposerSendAvailability } from "@/components/chat/composer/input/useComposerSendAvailability";
import type { useComposerSessionScope } from "@/components/chat/composer/input/useComposerSessionScope";
import type * as OutgoingMessage from "@/components/chat/composer/submit/buildOutgoingMessage";
import type { withRegisteredSharedPages } from "@/components/chat/sharePages/received/takeShareLink";
import type * as Btw from "@/lib/btw";
import type { useI18n } from "@/lib/i18n";
import type { isServerOwnedMessageQueue } from "@/stores/messageQueueStore";
import type * as SessionActions from "@/sync/session-actions";
import type { isSessionModelChosen } from "@/sync/session-selection";
import { useSessionUIStore } from "@/sync/session-ui-store";

import type { ComposerActionSessionActions } from "./runComposerActionCommand";
import type { useComposerEditorState } from "./useComposerEditorState";
import type { useComposerHistorySearchState } from "./useComposerHistorySearchState";
import type { useComposerQueueActions } from "./useComposerQueueActions";
import type { useComposerSelection } from "./useComposerSelection";
import type { useComposerSessionLifecycle } from "./useComposerSessionLifecycle";

export type ComposerSubmissionDependencies = {
    i18n: Pick<ReturnType<typeof useI18n>, 't'>;
    attachmentWork: Pick<ReturnType<typeof useComposerAttachmentWork>, 'waitForPendingAttachments'>;
    largePasteState: Pick<ReturnType<typeof useComposerLargePasteState>, 'largeTextPasteOffer'>;
    draftText: Pick<ReturnType<typeof useComposerDraftText>, 'confirmedMentionsRef' | 'setMessage' | 'currentChatDraftIdentityRef' | 'composerText'>;
    historySearchState: Pick<ReturnType<typeof useComposerHistorySearchState>, 'setPromptHistorySearch'>;
    editorState: Pick<ReturnType<typeof useComposerEditorState>, 'composerRef'>;
    column: Pick<ReturnType<typeof useComposerColumn>, 'openTimelineDialog'>;
    sending: Pick<ReturnType<typeof useSessionUIStore.getState>, 'sendMessage'>;
    inlineContext: Pick<ReturnType<typeof useComposerInlineContext>, 'isMobileCommentOpen' | 'hasDrafts' | 'attachmentsToSend' | 'inlineDraftTarget' | 'consumeDrafts'>;
    sendHandlers: Pick<ComposerSendHandlers, 'handleSubmitRef' | 'handleQueueMessageRef'>;
    sendAvailability: Pick<ReturnType<typeof useComposerSendAvailability>, 'pendingFirstSend' | 'composerQueuedMessages' | 'getCurrentInputSnapshot' | 'hasQueuedMessages'>;
    sessionScope: Pick<ReturnType<typeof useComposerSessionScope>, 'isBtwActive' | 'currentSessionId' | 'btwPanel' | 'newSessionDraftOpen' | 'newSessionDraft' | 'btwDirectory' | 'currentSessionDirectoryForSync' | 'currentDirectory' | 'attachedFiles' | 'inputMode' | 'btwSessionId' | 'activeRuntimeKey' | 'chatDraftIdentity' | 'immediateBtwSubmitRef' | 'sendHeldByMissingFolder' | 'setReviewDialogOpen' | 'consumePendingSyntheticParts' | 'isPromotedBtwSession' | 'projectActionsRef' | 'clearAttachedFiles' | 'btwComposerSessionId' | 'sessionFolder' | 'spaceTarget'>;
    parallelRun: Pick<ReturnType<typeof useComposerParallelRun>, 'parallel'>;
    sessionLifecycle: Pick<ReturnType<typeof useComposerSessionLifecycle>, 'sessionPhase' | 'autoReviewRunning'>;
    queueState: Pick<ReturnType<typeof useComposerQueueState>, 'messageQueueTarget' | 'takeForSend'>;
    selection: Pick<ReturnType<typeof useComposerSelection>, 'effectiveBtwSelection' | 'currentProviderId' | 'currentModelId' | 'currentAgentName' | 'currentVariant' | 'mailboxTarget'>;
    language: Pick<ReturnType<typeof useComposerLanguage>, 'readSessionMentionsBeforeSend' | 'guestCommands' | 'availableSkills' | 'linkedReferences' | 'referenceLinksIn' | 'sessionMentionsIn'>;
    preferences: Pick<ReturnType<typeof useComposerPreferences>, 'isMobile'>;
    expansion: Pick<ReturnType<typeof useComposerExpansion>, 'setExpandedInput'>;
    permissionSettings: Pick<ReturnType<typeof useComposerPermissionSettings>, 'pendingBtwPermissionMode'>;
    runtime: Pick<ReturnType<typeof useComposerRuntime>, 'runtimeTrackers'>;
    draftHistory: Pick<ReturnType<typeof useComposerDraftHistory>, 'handoffDraft' | 'restoreDraft' | 'persistDraftImmediately' | 'clearDraft' | 'messageHistory' | 'migrateDraft'>;
    props: Pick<ChatInputProps, 'scrollToBottom'>;
    mentionAttachments: Pick<ReturnType<typeof useComposerMentionAttachments>, 'prepareReadOnSendMentions' | 'mentionableAgents' | 'extractInlineFileMentions' | 'sanitizeAttachmentsForSend'>;
    referenceDrafts: Pick<ReturnType<typeof useComposerReferenceDrafts>, 'updateLinkedReferencesFor'>;
    queueActions: Pick<ReturnType<typeof useComposerQueueActions>, 'restoreQueuedToDraft'>;
    /**
     * React calls these packages/ui functions directly; their modules reach the sync layer's
     * per-event code (`sync/session-actions.ts` and what imports it). The host passes them in: the
     * NSH app's native counterparts (`openchamber-native` `Data`), or packages/ui's own functions
     * where a test runs the hook under the React stores.
     */
    live: {
        sessionActions: ComposerActionSessionActions & Pick<typeof SessionActions, 'dismissOpenPermissionsForSession' | 'dismissOpenFormsForSession' | 'deferQuestionsAfterSend'>;
        btw: Pick<typeof Btw, 'buildBtwSyntheticTexts' | 'btwPendingComposerKey' | 'preparePendingBtwSend' | 'startBtwSession'>;
        withRegisteredSharedPages: typeof withRegisteredSharedPages;
        recordLinkedReferences: typeof recordLinkedReferences;
        isSessionModelChosen: typeof isSessionModelChosen;
        messages: Pick<typeof OutgoingMessage, 'buildOutgoingMessage' | 'expandCommentSnippets'>;
        /** Whether the server owns the follow-up queue (`stores/messageQueueStore.ts` in React). */
        isServerOwnedMessageQueue: typeof isServerOwnedMessageQueue;
    };
};
