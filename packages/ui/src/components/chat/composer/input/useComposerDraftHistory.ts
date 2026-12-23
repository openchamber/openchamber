import type { useComposerSessionScope } from './useComposerSessionScope';
import type { useComposerInlineContext } from './useComposerInlineContext';
import type { useComposerHistorySearchState } from './useComposerHistorySearchState';
import type { useComposerDictationState } from './useComposerDictationState';
import type { useComposerEditorState } from './useComposerEditorState';
import type { useComposerDraftText } from './useComposerDraftText';
import type { useComposerColumn } from './useComposerColumn';
import type { useComposerAutocompleteState } from './useComposerAutocompleteState';
import React from 'react';
import { useInputStore } from '@/sync/input-store';
import type { AttachedFile } from '@/stores/types/sessionTypes';
import { getChatDraftIdentityKey } from '@/lib/chatDraftPersistence';
import { withMissingCitations } from '@/lib/attachmentIdentity';
import { useUnconfirmedSendRecovery } from '@/hooks/useUnconfirmedSendRecovery';
import { useMessageHistory, type MessageHistoryValue } from '../../composer/state/useMessageHistory';
import { useComposerTextEffect } from '../state/composerText';
import { useComposerDraft } from '../../composer/state/useComposerDraft';
import { followMovedNewSessionDraft } from '../../composer/state/useDictationOrigin';
import { useSessionDraftPublishing } from '../../composer/state/useSessionDraftPublishing';
import { createInputHistoryIdentity, selectInputHistoryEntries, useInputHistoryStore } from '@/stores/useInputHistoryStore';
import { buildInputHistoryNavigatorIdentity } from '../../inputHistory';
import { useComposerHistoryValues } from './useComposerHistoryValues';
import { useTranscriptHistory } from '@/sync/sync-context';
import { readLinkedReferences, useLinkedReferenceDrafts } from '../linkedReferenceDrafts';
import { withComposerReferences } from '../composerReferences';

type Dependencies = {
    dictationState: Pick<ReturnType<typeof useComposerDictationState>, 'dictationOriginRef'>;
    sessionScope: Pick<ReturnType<typeof useComposerSessionScope>, 'activeRuntimeKey' | 'currentSessionDirectoryForSync' | 'currentDirectory' | 'isBtwActive' | 'btwSessionId' | 'btwDirectory' | 'currentSessionId' | 'chatDraftIdentity' | 'inputMode' | 'isBtwPanelVisible' | 'newSessionDraftOpen' | 'newSessionDraft' | 'draftCaretModeRef' | 'attachedFiles'>;
    inlineContext: Pick<ReturnType<typeof useComposerInlineContext>, 'inlineDraftSessionKey' | 'hasDrafts'>;
    historySearchState: Pick<ReturnType<typeof useComposerHistorySearchState>, 'promptHistorySearch' | 'setPromptHistorySearch' | 'setHistoryFocusPending'>;
    draftText: Pick<ReturnType<typeof useComposerDraftText>, 'setMessage' | 'currentChatDraftIdentityRef' | 'composerText' | 'confirmedMentionsRef' | 'initialDraftRef' | 'initialDraftIdentityRef' | 'setInputMode'>;
    editorState: Pick<ReturnType<typeof useComposerEditorState>, 'composerRef'>;
    column: Pick<ReturnType<typeof useComposerColumn>, 'columnPinned' | 'chatColumnSession'>;
    autocompleteState: Pick<ReturnType<typeof useComposerAutocompleteState>, 'mentionCompletion' | 'closeAutocomplete'>;
};

export function useComposerDraftHistory({
    dictationState, sessionScope, inlineContext, historySearchState, draftText, editorState, column, autocompleteState,
}: Dependencies) {
    const {
        activeRuntimeKey, currentSessionDirectoryForSync, currentDirectory, isBtwActive, btwSessionId, btwDirectory,
        currentSessionId, chatDraftIdentity, inputMode, isBtwPanelVisible, newSessionDraftOpen,
        newSessionDraft, draftCaretModeRef,
    } = sessionScope;
    const { inlineDraftSessionKey, hasDrafts } = inlineContext;
    const { attachedFiles } = sessionScope;
    const { promptHistorySearch, setPromptHistorySearch, setHistoryFocusPending } = historySearchState;
    const {
        setMessage, currentChatDraftIdentityRef, composerText, confirmedMentionsRef, initialDraftRef,
        initialDraftIdentityRef, setInputMode,
    } = draftText;
    const { composerRef } = editorState;
    const { dictationOriginRef } = dictationState;
    const { columnPinned, chatColumnSession } = column;
    const { mentionCompletion, closeAutocomplete } = autocompleteState;

    const inputHistoryScope = useInputHistoryStore((state) => state.scope);

    const inputHistoryIdentity = React.useMemo(
        () => createInputHistoryIdentity(
            activeRuntimeKey,
            currentSessionDirectoryForSync ?? currentDirectory ?? '',
            inlineDraftSessionKey || 'draft',
        ),
        [activeRuntimeKey, currentDirectory, currentSessionDirectoryForSync, inlineDraftSessionKey],
    );

    const inputHistoryEntries = useInputHistoryStore(React.useCallback(
        (state) => selectInputHistoryEntries(state, inputHistoryIdentity),
        [inputHistoryIdentity],
    ));

    const transcript = useTranscriptHistory(
        (isBtwActive ? btwSessionId : currentSessionId) ?? '',
        (isBtwActive ? btwDirectory : null) ?? chatColumnSession?.directory ?? currentSessionDirectoryForSync ?? currentDirectory ?? undefined,
    );

    const historyValues = useComposerHistoryValues({
        inputMode,
        scope: inputHistoryScope,
        transcript,
        entries: inputHistoryEntries,
    });

    const messageHistoryIdentity = React.useMemo(
        () => `${buildInputHistoryNavigatorIdentity(inputHistoryScope, inputHistoryIdentity)}\n${inputMode}`,
        [inputHistoryIdentity, inputHistoryScope, inputMode],
    );

    const messageHistory = useMessageHistory<AttachedFile>(historyValues, messageHistoryIdentity);
    const { isBrowsing, reset } = messageHistory;
    const recalled = React.useRef<MessageHistoryValue<AttachedFile> | null>(null);

    useComposerTextEffect(composerText, (text) => {
        if (isBrowsing && inputMode === 'normal' && text !== recalled.current?.text) reset();
    }, [inputMode, isBrowsing, reset]);

    const canBrowsePrompts = () => {
        if (hasDrafts) return false;
        if (!isBrowsing) return composerText.get() === '' && attachedFiles.length === 0;
        const value = recalled.current;
        return value?.text === composerText.get()
            && value.attachments.length === attachedFiles.length
            && value.attachments.every((file, index) => file === attachedFiles[index]);
    };

    const promptHistorySearchIdentity = `${chatDraftIdentity ? getChatDraftIdentityKey(chatDraftIdentity) : 'none'}:${messageHistoryIdentity}:${inputMode}:${isBtwActive}:${isBtwPanelVisible}`;

    const isPromptHistorySearchOpen = promptHistorySearch?.identity === promptHistorySearchIdentity;

    const promptHistorySearchIdentityRef = React.useRef(promptHistorySearchIdentity);

    promptHistorySearchIdentityRef.current = promptHistorySearchIdentity;

    React.useEffect(() => {
        if (!isPromptHistorySearchOpen && promptHistorySearch) setPromptHistorySearch(null);
    }, [isPromptHistorySearchOpen, promptHistorySearch, setPromptHistorySearch]);

    const historyFocusFrameRef = React.useRef<number | null>(null);

    const cancelHistoryFocusFrame = React.useCallback(() => {
        if (historyFocusFrameRef.current === null) return;
        window.cancelAnimationFrame(historyFocusFrameRef.current);
        historyFocusFrameRef.current = null;
        setHistoryFocusPending(false);
    }, [setHistoryFocusPending]);

    const scheduleHistoryFocusFrame = React.useCallback((run: () => void) => {
        cancelHistoryFocusFrame();
        setHistoryFocusPending(true);
        historyFocusFrameRef.current = window.requestAnimationFrame(() => {
            historyFocusFrameRef.current = null;
            run();
            setHistoryFocusPending(false);
        });
    }, [cancelHistoryFocusFrame, setHistoryFocusPending]);

    React.useEffect(() => cancelHistoryFocusFrame, [cancelHistoryFocusFrame]);

    const applyHistoryValue = React.useCallback((value: MessageHistoryValue<AttachedFile>, selection: 'start' | 'end') => {
        const identity = promptHistorySearchIdentityRef.current;
        const text = withMissingCitations(value.text, value.attachments).replace(/\r\n?/g, '\n');
        recalled.current = { text, attachments: value.attachments };
        if (value.pages?.length && !isBtwActive) {
            const references = withComposerReferences(readLinkedReferences(chatDraftIdentity), value.pages.map((page) => ({
                ...page, kind: 'shared-page', shareKey: page.receivedId, opened: false, contextText: '',
            })));
            useLinkedReferenceDrafts.getState().set(references, chatDraftIdentity);
        }
        setMessage(text);
        useInputStore.getState().setAttachedFiles([...value.attachments], chatDraftIdentity);
        scheduleHistoryFocusFrame(() => {
            if (promptHistorySearchIdentityRef.current !== identity || composerText.get() !== text) return;
            const editor = composerRef.current;
            if (!editor) return;
            const position = selection === 'start' ? 0 : editor.getValue().length;
            editor.focus();
            editor.setSelection(position, position);
        });
    }, [chatDraftIdentity, isBtwActive, scheduleHistoryFocusFrame, setMessage, composerRef, composerText]);

    React.useEffect(() => {
        currentChatDraftIdentityRef.current = chatDraftIdentity;
    }, [chatDraftIdentity, currentChatDraftIdentityRef]);

    const {
        persistNow: persistDraftImmediately,
        handoffDraft,
        updateAwayDraft,
        restoreDraft,
        migrateDraft,
        clearDraft,
    } = useComposerDraft({
        text: composerText,
        setMessage,
        confirmedMentionsRef,
        identity: chatDraftIdentity,
        selectAttachmentsOnIdentityChange: !columnPinned,
        initialDraft: {
            text: initialDraftRef.current ?? '',
            identity: initialDraftIdentityRef.current,
        },
        newSessionDraftId: newSessionDraftOpen ? newSessionDraft.draftId : null,
        onIdentityChange: () => {
            mentionCompletion.clear();
            closeAutocomplete();
            setInputMode('normal');
            draftCaretModeRef.current.atEnd = isBtwActive || draftCaretModeRef.current.btw;
            draftCaretModeRef.current.btw = isBtwActive;
        },
        onNewSessionDraftMoved: (moved) => followMovedNewSessionDraft(dictationOriginRef, moved),
        onDraftRestored: (source) => {
            const editor = composerRef.current;
            if (!editor) return;
            if (source === 'fork') editor.focus();
            if (source !== 'fork' && draftCaretModeRef.current.atEnd) {
                editor.setSelection(editor.getValue().length);
            } else {
                editor.selectAll();
            }
        },
    });

    useUnconfirmedSendRecovery(columnPinned ? null : activeRuntimeKey, restoreDraft, currentChatDraftIdentityRef);

    useSessionDraftPublishing({
        identity: isBtwActive ? null : chatDraftIdentity,
        text: composerText,
        confirmedMentionsRef,
        projectId: newSessionDraftOpen ? newSessionDraft.selectedProjectId ?? null : null,
        targetFolderId: newSessionDraftOpen ? newSessionDraft.targetFolderId : undefined,
        lead: newSessionDraftOpen && newSessionDraft.lead === true,
        enabled: newSessionDraftOpen && !currentSessionId,
    });

    return {
        restoreDraft, updateAwayDraft, handoffDraft, persistDraftImmediately, clearDraft, messageHistory, migrateDraft, applyHistoryValue, canBrowsePrompts,
        isPromptHistorySearchOpen, promptHistorySearchIdentity, cancelHistoryFocusFrame,
        promptHistorySearchIdentityRef, scheduleHistoryFocusFrame, historyValues,
    };
}
