import type { useComposerSessionScope } from '@/components/chat/composer/input/useComposerSessionScope';
import type { useComposerPreferences } from '@/components/chat/composer/input/useComposerPreferences';
import type { useComposerMobileShell } from '@/components/chat/composer/input/useComposerMobileShell';
import type { useComposerLargePasteState } from '@/components/chat/composer/input/useComposerLargePasteState';
import type { useComposerInlineContext } from '@/components/chat/composer/input/useComposerInlineContext';
import type { useComposerDraftText } from '@/components/chat/composer/input/useComposerDraftText';
import type { useComposerDraftHistory } from '@/components/chat/composer/input/useComposerDraftHistory';
import type { useComposerDictationState } from '@/components/chat/composer/input/useComposerDictationState';
import type { useComposerAutocompleteState } from '@/components/chat/composer/input/useComposerAutocompleteState';
import type { AttachedFile } from '@/stores/types/sessionTypes';
import type { PromptHistoryCandidate } from '@/components/chat/composer/state/promptHistorySearch';
import type { MobileCommentMode, MobileCommentModeOptions } from '@/components/chat/composer/comment/useMobileCommentComposerMode';
import type { KeyEvent } from 'nsh';
import React from 'react';
import { shortcutRegistry } from '@/lib/shortcuts';
import { registerPromptHistorySearchRoute } from '@/components/chat/composer/state/promptHistorySearchRoute';
import type { useComposerDictation } from './useComposerDictation';
import type { useComposerHistorySearchState } from './useComposerHistorySearchState';
import type { useComposerEditorState } from './useComposerEditorState';

/** The part of a key event the prompt history shortcut reads: NSH's `KeyEvent` carries it. */
export type PromptHistoryShortcutEvent = Pick<KeyEvent, 'defaultPrevented'>;

type Dependencies = {
    dictation: Pick<ReturnType<typeof useComposerDictation>, 'markDictationSendConfirmed'>;
    dictationState: Pick<ReturnType<typeof useComposerDictationState>, 'dictationSendEndRef' | 'dictationSendInFlightRef'>;
    autocompleteState: Pick<ReturnType<typeof useComposerAutocompleteState>, 'openAutocomplete'>;
    largePasteState: Pick<ReturnType<typeof useComposerLargePasteState>, 'largeTextPasteOffer'>;
    historySearchState: Pick<ReturnType<typeof useComposerHistorySearchState>, 'setPromptHistorySearch' | 'promptHistorySearchOwner'>;
    editorState: Pick<ReturnType<typeof useComposerEditorState>, 'composerRef'>;
    draftText: Pick<ReturnType<typeof useComposerDraftText>, 'composerText'>;
    mobileShell: Pick<ReturnType<typeof useComposerMobileShell>, 'mobileShell'>;
    preferences: Pick<ReturnType<typeof useComposerPreferences>, 'isMobile'>;
    sessionScope: Pick<ReturnType<typeof useComposerSessionScope>, 'activeRuntimeKey' | 'inputMode' | 'isBtwActive' | 'isBtwPanelVisible' | 'attachedFiles'>;
    inlineContext: Pick<ReturnType<typeof useComposerInlineContext>, 'inlineDraftDirectory' | 'inlineDraftSessionKey' | 'attachMobileCommentRef'>;
    draftHistory: Pick<ReturnType<typeof useComposerDraftHistory>, 'isPromptHistorySearchOpen' | 'promptHistorySearchIdentity' | 'cancelHistoryFocusFrame' | 'promptHistorySearchIdentityRef' | 'scheduleHistoryFocusFrame' | 'messageHistory' | 'applyHistoryValue'>;
    /**
     * NSH only: packages/ui's useMobileCommentComposerMode, which this hook calls on every render.
     * React imports it directly; it renders through the DOM toast barrel and flushSync, so the unit
     * passes the ported mobile comment mode (the same function on every render, as a hook must be).
     */
    useMobileCommentMode: (options: MobileCommentModeOptions) => MobileCommentMode;
};

export function useComposerMobileActions({
    dictation, dictationState, autocompleteState, largePasteState, historySearchState, editorState, draftText,
    mobileShell: mobile, preferences, sessionScope, inlineContext, draftHistory, useMobileCommentMode,
}: Dependencies) {
    const { markDictationSendConfirmed } = dictation;
    const { dictationSendEndRef, dictationSendInFlightRef } = dictationState;
    const { openAutocomplete } = autocompleteState;
    const { largeTextPasteOffer } = largePasteState;
    const { setPromptHistorySearch, promptHistorySearchOwner } = historySearchState;
    const { composerRef } = editorState;
    const { composerText } = draftText;
    const { mobileShell } = mobile;
    const { isMobile } = preferences;
    const { activeRuntimeKey, inputMode, isBtwActive, isBtwPanelVisible, attachedFiles } = sessionScope;
    const { inlineDraftDirectory, inlineDraftSessionKey, attachMobileCommentRef } = inlineContext;
    const {
        isPromptHistorySearchOpen, promptHistorySearchIdentity, cancelHistoryFocusFrame,
        promptHistorySearchIdentityRef, scheduleHistoryFocusFrame, messageHistory, applyHistoryValue,
    } = draftHistory;

    dictationSendEndRef.current = () => {
        dictationSendInFlightRef.current = false;
        mobileShell.holdDictationSend(false);
    };

    const handleDictationSendStart = React.useCallback(() => {
        markDictationSendConfirmed();
        if (isMobile) mobileShell.holdDictationSend(true);
    }, [isMobile, markDictationSendConfirmed, mobileShell]);

    const { onDictationActiveChange } = mobileShell;

    const handleDictationActiveChange = React.useCallback((active: boolean) => {
        onDictationActiveChange(active);
        if (!active && !dictationSendInFlightRef.current) dictationSendEndRef.current?.();
    }, [onDictationActiveChange, dictationSendEndRef, dictationSendInFlightRef]);

    const mobileComment = useMobileCommentMode({
        isMobile,
        runtimeKey: activeRuntimeKey,
        directory: inlineDraftDirectory,
        sessionKey: inlineDraftSessionKey,
        mobileShell,
    });

    const mobileCommentActive = mobileComment.active;

    // React reaches this from the window's keydown through the route registered below and checks
    // that the key's target sits in the chat input (or the history search input, which is mounted
    // only while the search is open and answered by the branch above the check). NSH delivers keys
    // to the focused view, so the composer unit calls this from its own key handling and the
    // target check becomes "the composer editor holds the focus".
    const handlePromptHistoryShortcut = React.useCallback((event: PromptHistoryShortcutEvent) => {
        if (
            shortcutRegistry.isSuspended()
            || event.defaultPrevented
            || inputMode !== 'normal'
            || isBtwActive
            || isBtwPanelVisible
            || openAutocomplete !== null
            || mobileCommentActive
            || largeTextPasteOffer !== null
        ) return false;

        if (isPromptHistorySearchOpen) {
            setPromptHistorySearch((current) => current && current.identity === promptHistorySearchIdentity
                ? { ...current, olderRequest: current.olderRequest + 1 }
                : current);
            return true;
        }

        const editor = composerRef.current;
        if (!editor?.isFocused()) return false;
        const selection = editor.getSelection();
        const initialQuery = selection.start !== selection.end
            ? editor.getValue().slice(selection.start, selection.end)
            : '';
        cancelHistoryFocusFrame();
        setPromptHistorySearch({ identity: promptHistorySearchIdentity, initialQuery, olderRequest: 0 });
        return true;
    }, [cancelHistoryFocusFrame, inputMode, isBtwActive, isBtwPanelVisible, isPromptHistorySearchOpen, largeTextPasteOffer, mobileCommentActive, openAutocomplete, promptHistorySearchIdentity, setPromptHistorySearch, composerRef]);

    // The route maps the owner to the handler as in React; packages/ui's dispatcher walks DOM
    // targets, so in NSH it never finds this owner and the unit calls the handler directly.
    React.useEffect(() => {
        if (!promptHistorySearchOwner) return;
        // SAFETY: the route only uses its owner as a WeakMap key; NSH's owner is the composer's root ViewRef, an object like the Element React registers.
        return registerPromptHistorySearchRoute(promptHistorySearchOwner as unknown as Parameters<typeof registerPromptHistorySearchRoute>[0], handlePromptHistoryShortcut);
    }, [handlePromptHistoryShortcut, promptHistorySearchOwner]);

    const closePromptHistorySearch = React.useCallback((reason: 'dismiss' | 'blur') => {
        const identity = promptHistorySearchIdentityRef.current;
        setPromptHistorySearch(null);
        if (reason !== 'dismiss') return;
        scheduleHistoryFocusFrame(() => {
            if (promptHistorySearchIdentityRef.current === identity) composerRef.current?.focus();
        });
    }, [scheduleHistoryFocusFrame, setPromptHistorySearch, promptHistorySearchIdentityRef, composerRef]);

    const pickPromptHistoryCandidate = React.useCallback((candidate: PromptHistoryCandidate<AttachedFile>) => {
        if (!isPromptHistorySearchOpen || promptHistorySearchIdentityRef.current !== promptHistorySearchIdentity) return;
        const recalled = messageHistory.jumpTo(candidate.index, { text: composerText.get(), attachments: attachedFiles }, candidate.value);
        if (!recalled) return;
        setPromptHistorySearch(null);
        applyHistoryValue(recalled, 'end');
    }, [applyHistoryValue, attachedFiles, isPromptHistorySearchOpen, messageHistory, promptHistorySearchIdentity, composerText, setPromptHistorySearch, promptHistorySearchIdentityRef]);

    attachMobileCommentRef.current = mobileComment.submit;

    return {
        handlePromptHistoryShortcut, mobileCommentActive, mobileComment, pickPromptHistoryCandidate,
        closePromptHistorySearch, handleDictationSendStart, handleDictationActiveChange,
    };
}
