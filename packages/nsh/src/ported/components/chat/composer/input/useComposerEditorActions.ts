import type { useI18n } from '@/lib/i18n';
import type { useComposerSessionScope } from '@/components/chat/composer/input/useComposerSessionScope';
import type { useComposerSessionLifecycle } from '@/components/chat/composer/input/useComposerSessionLifecycle';
import type { useComposerSelection } from '@/components/chat/composer/input/useComposerSelection';
import type { useComposerReferenceDrafts } from '@/components/chat/composer/input/useComposerReferenceDrafts';
import type { useComposerPreferences } from '@/components/chat/composer/input/useComposerPreferences';
import type { useComposerLargePasteState } from '@/components/chat/composer/input/useComposerLargePasteState';
import type { useComposerLargePasteScope } from '@/components/chat/composer/input/useComposerLargePasteScope';
import type { useComposerLanguage } from '@/components/chat/composer/input/useComposerLanguage';
import type { useComposerExpansion } from '@/components/chat/composer/input/useComposerExpansion';
import type { useComposerDraftText } from '@/components/chat/composer/input/useComposerDraftText';
import type { useComposerColumn } from '@/components/chat/composer/input/useComposerColumn';
import type { useComposerAutocompleteState } from '@/components/chat/composer/input/useComposerAutocompleteState';
import type { FileMentionAutocompleteInputSource } from '@/components/chat/fileMentionAutocompleteState';
import type { ComposerChange } from '@/components/chat/composer/editor/ComposerEditor';
import type { AutocompleteOverlayPosition } from '@/components/chat/composer/ui/ComposerAutocompletePopups';
import type { ViewRef } from 'nsh';
import React from 'react';
import { useUIStore } from '@/stores/useUIStore';
import { carryColumnLevelToAgent } from '@/components/chat/columnAgentLevel';
import { cycleThinkingVariant } from '@/lib/cycleThinkingVariant';
import { isVSCodeRuntime } from '@/lib/desktop';
import { getCycledPrimaryAgentName } from '@/components/chat/mobileControlsUtils';
import { isAutoModel } from '@/lib/routing/autoModel';
import { composerReferenceKey, withComposerReferences } from '@/components/chat/composer/composerReferences';
import { resolveAutocompleteTrigger } from '@/components/chat/composer/language/triggers';
import { getComposerHostHeightLimit } from '@/components/chat/composer/editor/heightLimit';
import { findShareLink, withoutShareLinkKeys } from '@/lib/received-pages/link';
import type { takeShareLink } from '@/components/chat/sharePages/received/takeShareLink';
import { MAX_MOBILE_COMPOSER_LINES, MAX_VISIBLE_COMPOSER_LINES, MOBILE_COMPOSER_BOUND_GAP_PX } from '@/components/chat/composer/input/composerInputLimits';
import { continuesSessionMention } from '@/components/chat/composer/input/composerMentionTokens';
import type { useComposerDropState } from './useComposerDropState';
import type { useComposerEditorState } from './useComposerEditorState';

/**
 * What React's useComposerHeightLimit reads from the DOM under the dictation host, measured by the
 * NSH unit that renders the host (onLayout of each view, the editor's line height).
 */
export type ComposerHostMetrics = {
    /** The editor content's line height (React: `getComputedStyle(.cm-content).lineHeight`). */
    lineHeight: number;
    /** The `[data-chat-input]` editor's height (React: its `offsetHeight`). */
    editorHeight: number;
    /** The editor's scroller's height (React: `.cm-scroller`'s `offsetHeight`). */
    renderedScrollHeight: number;
    /**
     * On phones, the `[data-composer-bound]` view around the host (React: `clientHeight`), the
     * host's ancestor directly under it and the host itself (`offsetHeight`). Absent when the host
     * has no such bound, as `closest` finding none.
     */
    bound?: { boundHeight: number; branchHeight: number; hostHeight: number };
};

type Dependencies = {
    preferences: Pick<ReturnType<typeof useComposerPreferences>, 'isMobile' | 'largeTextPasteBehavior'>;
    expansion: Pick<ReturnType<typeof useComposerExpansion>, 'isComposerExpanded'>;
    largePasteScope: Pick<ReturnType<typeof useComposerLargePasteScope>, 'getLargeTextPasteScope'>;
    autocompleteState: Pick<ReturnType<typeof useComposerAutocompleteState>, 'openAutocomplete' | 'autocompleteQuery' | 'mentionCompletion' | 'setOpenAutocomplete' | 'setAutocompleteQuery' | 'completingMentionRef' | 'closeAutocomplete'>;
    draftText: Pick<ReturnType<typeof useComposerDraftText>, 'composerText' | 'setMessage' | 'setEditorValueRevision' | 'setInputMode'>;
    editorState: Pick<ReturnType<typeof useComposerEditorState>, 'composerRef' | 'shellTriggerNormalizationRef'>;
    dropState: Pick<ReturnType<typeof useComposerDropState>, 'dropZoneRef' | 'suppressNextFileDropTextInsertRef' | 'pendingDroppedAbsolutePathsRef' | 'suppressNextFileDropTextInsertTimeoutRef' | 'suppressNextFileMentionPasteRef' | 'suppressNextFileMentionPasteTimeoutRef'>;
    column: Pick<ReturnType<typeof useComposerColumn>, 'columnPinned'>;
    i18n: Pick<ReturnType<typeof useI18n>, 't'>;
    largePasteState: Pick<ReturnType<typeof useComposerLargePasteState>, 'largeTextPasteGesture'>;
    sessionScope: Pick<ReturnType<typeof useComposerSessionScope>, 'clearAbortPrompt' | 'isBtwActive' | 'btwSessionId' | 'currentSessionId' | 'abortCurrentOperation' | 'pickSessionAgent' | 'inputMode'>;
    sessionLifecycle: Pick<ReturnType<typeof useComposerSessionLifecycle>, 'handleOpenMobilePanel'>;
    selection: Pick<ReturnType<typeof useComposerSelection>, 'currentProviderId' | 'currentModelId' | 'agents' | 'currentAgentName' | 'setAgent' | 'pinnedComposerSelection'>;
    language: Pick<ReturnType<typeof useComposerLanguage>, 'pastedSessionIds' | 'linkPastedSessionId' | 'setOpenSharedPageKey'>;
    referenceDrafts: Pick<ReturnType<typeof useComposerReferenceDrafts>, 'receivedPageBases' | 'updateLinkedReferences'>;
    /**
     * React calls these packages/ui functions directly; their modules reach the sync layer's
     * per-event code (`sync/session-actions.ts` and what imports it). The host passes them in: the
     * NSH app's native counterparts (`openchamber-native` `Data`), or packages/ui's own functions
     * where a test runs the hook under the React stores.
     */
    live: { takeShareLink: typeof takeShareLink };
};

// `i18n` and `dropState.dropZoneRef` stay in the dependencies for React's callers: React measures
// the placeholder (t()) and places the autocomplete against the drop zone, which NSH does natively.
export function useComposerEditorActions({
    preferences, expansion, largePasteScope, autocompleteState, draftText, editorState, dropState,
    column, largePasteState, sessionScope, sessionLifecycle, selection, language, referenceDrafts, live,
}: Dependencies) {
    const { takeShareLink } = live;
    const { isMobile, largeTextPasteBehavior } = preferences;
    const { isComposerExpanded } = expansion;
    const { getLargeTextPasteScope } = largePasteScope;
    const {
        openAutocomplete, mentionCompletion, setOpenAutocomplete,
        setAutocompleteQuery, completingMentionRef, closeAutocomplete,
    } = autocompleteState;
    const { composerText, setMessage, setEditorValueRevision, setInputMode } = draftText;
    const { composerRef, shellTriggerNormalizationRef } = editorState;
    const {
        suppressNextFileDropTextInsertRef, pendingDroppedAbsolutePathsRef,
        suppressNextFileDropTextInsertTimeoutRef, suppressNextFileMentionPasteRef,
        suppressNextFileMentionPasteTimeoutRef,
    } = dropState;
    const { columnPinned } = column;
    const { largeTextPasteGesture } = largePasteState;
    const {
        clearAbortPrompt, isBtwActive, btwSessionId, currentSessionId, abortCurrentOperation,
        pickSessionAgent, inputMode,
    } = sessionScope;
    const { handleOpenMobilePanel } = sessionLifecycle;
    const { currentProviderId, currentModelId, agents, currentAgentName, setAgent, pinnedComposerSelection } = selection;
    const { pastedSessionIds, linkPastedSessionId, setOpenSharedPageKey } = language;
    const { receivedPageBases, updateLinkedReferences } = referenceDrafts;

    // NSH: the autocomplete list is an <Overlay> anchored to the composer and placed natively
    // (src/ui/composer/autocomplete-overlay.ts), so there is no caret-relative pixel position to
    // compute. The position stays null, React's value while no list is open, and update() is a no-op.
    const autocompleteOverlayPosition: AutocompleteOverlayPosition | null = null;
    const updateAutocompleteOverlayPosition = React.useCallback(() => {}, []);

    const handleAbort = React.useCallback(() => {
        clearAbortPrompt();

        const abortTarget = isBtwActive && btwSessionId ? btwSessionId : currentSessionId;
        void abortCurrentOperation(abortTarget || undefined);
    }, [abortCurrentOperation, btwSessionId, clearAbortPrompt, currentSessionId, isBtwActive]);

    const handleCycleThinking = React.useCallback(() => {
        cycleThinkingVariant(currentSessionId);
    }, [currentSessionId]);

    const handleOpenThinkingPanel = React.useCallback(() => handleOpenMobilePanel('variant'), [handleOpenMobilePanel]);

    const handleCycleAgent = React.useCallback((direction: 1 | -1 = 1) => {
        if (isAutoModel(currentProviderId, currentModelId)) return;
        const nextAgentName = getCycledPrimaryAgentName(agents, currentAgentName, direction, useUIStore.getState().favoriteAgents);
        if (!nextAgentName) return;

        if (currentSessionId) {
            pickSessionAgent(currentSessionId, nextAgentName);
        }

        if (!columnPinned) {
            setAgent(nextAgentName, { pick: true });
            return;
        }
        const pinnedModel = pinnedComposerSelection?.model;
        if (currentSessionId && pinnedModel) {
            carryColumnLevelToAgent(currentSessionId, nextAgentName, pinnedModel, pinnedComposerSelection.variant, { fillUnremembered: false });
        }
    }, [agents, columnPinned, currentAgentName, currentModelId, currentProviderId, currentSessionId, pinnedComposerSelection, setAgent, pickSessionAgent]);

    const dictationHeightHostRef = React.useRef<ViewRef | null>(null);

    // React measures t('chat.chatInput.placeholder.chat') on a canvas against the editor content's
    // width. NSH has no canvas text measuring in JS, so the unit that lays the placeholder out
    // reports whether it fits on one line; until it does, this is React's initial answer, true.
    const [fullChatPlaceholderFits, setFullChatPlaceholderFits] = React.useState(true);

    const handlePlaceholderFitChange = React.useCallback((fits: boolean) => {
        setFullChatPlaceholderFits((previous) => (previous === fits ? previous : fits));
    }, []);

    const useCompactChatPlaceholder = isMobile || !fullChatPlaceholderFits;

    const [dictationContentHeight, setDictationContentHeight] = React.useState<number | null>(null);

    const handleDictationContentHeightChange = React.useCallback((height: number | null) => {
        setDictationContentHeight((prev) => (prev === height ? prev : height));
    }, []);

    // React's useComposerHeightLimit with the measurements reported by the dictation host's unit
    // (handleDictationHostMetrics) instead of DOM reads and a ResizeObserver.
    const [dictationHostMetrics, setDictationHostMetrics] = React.useState<ComposerHostMetrics | null>(null);

    const handleDictationHostMetrics = React.useCallback((metrics: ComposerHostMetrics | null) => {
        setDictationHostMetrics(metrics);
    }, []);

    const [dictationHeightLimit, setDictationHeightLimit] = React.useState<number | null>(null);

    const heightLimitActive = dictationContentHeight !== null;
    const heightLimitMaxLines = isMobile ? MAX_MOBILE_COMPOSER_LINES : MAX_VISIBLE_COMPOSER_LINES;
    const heightLimitBoundGapPx = isMobile ? MOBILE_COMPOSER_BOUND_GAP_PX : 0;

    React.useLayoutEffect(() => {
        if (!heightLimitActive || isComposerExpanded) {
            setDictationHeightLimit(null);
            return;
        }
        if (!dictationHostMetrics) return;
        const { lineHeight } = dictationHostMetrics;
        if (!Number.isFinite(lineHeight) || lineHeight <= 0) return;
        // React only looks for a bound with its mobile selector.
        const bound = isMobile ? dictationHostMetrics.bound : undefined;
        const next = getComposerHostHeightLimit({
            maxLinesHeight: lineHeight * heightLimitMaxLines,
            editorHeight: dictationHostMetrics.editorHeight,
            renderedScrollHeight: dictationHostMetrics.renderedScrollHeight,
            boundHeight: bound?.boundHeight,
            branchHeight: bound?.branchHeight,
            hostHeight: bound?.hostHeight,
            boundGapPx: heightLimitBoundGapPx,
        });
        setDictationHeightLimit((previous) => (previous === next ? previous : next));
    }, [heightLimitActive, isComposerExpanded, dictationHostMetrics, heightLimitMaxLines, heightLimitBoundGapPx, isMobile]);

    const updateAutocompleteState = React.useCallback((
        value: string,
        cursorPosition: number,
        inputSource: FileMentionAutocompleteInputSource = 'manual',
        insertedText?: string,
    ) => {
        const trigger = resolveAutocompleteTrigger(value, cursorPosition, {
            inputMode,
            mentionsEnabled: !isBtwActive,
            inputSource,
            insertedText,
            mentionIsCompleted: (start) => mentionCompletion.isCompleted(start),
            mentionContinuesPastSpace: isVSCodeRuntime()
                ? undefined
                : (query) => continuesSessionMention(query, currentSessionId),
        });
        setOpenAutocomplete(trigger?.kind ?? null);
        setAutocompleteQuery(trigger?.query ?? '');
    }, [currentSessionId, inputMode, isBtwActive, mentionCompletion, setOpenAutocomplete, setAutocompleteQuery]);

    const insertTextAtSelection = React.useCallback((
        text: string,
        inputSource: FileMentionAutocompleteInputSource = 'manual',
    ) => {
        if (!text) {
            return;
        }

        const editor = composerRef.current;
        if (!editor) {
            const nextValue = composerText.get() + text;
            setMessage(nextValue);
            updateAutocompleteState(nextValue, nextValue.length, inputSource, text);
            return;
        }

        const { start, end } = editor.getSelection();
        const currentMessage = editor.getValue();
        const nextValue = `${currentMessage.substring(0, start)}${text}${currentMessage.substring(end)}`;
        const cursorPosition = start + text.length;

        editor.insertText(text);
        updateAutocompleteState(nextValue, cursorPosition, inputSource, text);
    }, [updateAutocompleteState, setMessage, composerText, composerRef]);

    const clearDropTextSuppression = React.useCallback(() => {
        suppressNextFileDropTextInsertRef.current = false;
        pendingDroppedAbsolutePathsRef.current = [];
        if (suppressNextFileDropTextInsertTimeoutRef.current) {
            clearTimeout(suppressNextFileDropTextInsertTimeoutRef.current);
            suppressNextFileDropTextInsertTimeoutRef.current = null;
        }
    }, [suppressNextFileDropTextInsertTimeoutRef, suppressNextFileDropTextInsertRef, pendingDroppedAbsolutePathsRef]);

    const scheduleDropTextSuppressionExpiry = React.useCallback(() => {
        if (suppressNextFileDropTextInsertTimeoutRef.current) {
            clearTimeout(suppressNextFileDropTextInsertTimeoutRef.current);
        }
        suppressNextFileDropTextInsertTimeoutRef.current = setTimeout(() => {
            clearDropTextSuppression();
        }, 700);
    }, [clearDropTextSuppression, suppressNextFileDropTextInsertTimeoutRef]);

    const clearFileMentionPasteSuppression = React.useCallback(() => {
        suppressNextFileMentionPasteRef.current = false;
        if (suppressNextFileMentionPasteTimeoutRef.current) {
            clearTimeout(suppressNextFileMentionPasteTimeoutRef.current);
            suppressNextFileMentionPasteTimeoutRef.current = null;
        }
    }, [suppressNextFileMentionPasteRef, suppressNextFileMentionPasteTimeoutRef]);

    const markFileMentionPasteSuppression = React.useCallback(() => {
        suppressNextFileMentionPasteRef.current = true;
        if (suppressNextFileMentionPasteTimeoutRef.current) {
            clearTimeout(suppressNextFileMentionPasteTimeoutRef.current);
        }
        suppressNextFileMentionPasteTimeoutRef.current = setTimeout(() => {
            suppressNextFileMentionPasteRef.current = false;
            suppressNextFileMentionPasteTimeoutRef.current = null;
        }, 700);
    }, [suppressNextFileMentionPasteRef, suppressNextFileMentionPasteTimeoutRef]);

    const handleComposerChange = ({ value, selection, changes, fromPaste, insertedText, fromValueProp }: ComposerChange) => {
        const pastedSessionId = pastedSessionIds.applyChange({ value, changes, fromPaste, fromValueProp });
        if (pastedSessionId) void linkPastedSessionId(pastedSessionId);
        if (fromValueProp) {
            mentionCompletion.clear();
        } else {
            mentionCompletion.applyChange(changes, completingMentionRef.current);
        }
        if (largeTextPasteBehavior === 'inline-double-paste') {
            largeTextPasteGesture.change({
                value, selection, fromPaste, insertedText,
                scope: getLargeTextPasteScope(),
            });
        }
        if (shellTriggerNormalizationRef.current) {
            shellTriggerNormalizationRef.current = false;
            composerText.set(value);
            return;
        }

        if (isVSCodeRuntime() && suppressNextFileDropTextInsertRef.current) {
            const candidateAbsolutePaths = pendingDroppedAbsolutePathsRef.current;
            if (candidateAbsolutePaths.some((path) => path.length > 0 && value.includes(path))) {
                clearDropTextSuppression();
                setEditorValueRevision((revision) => revision + 1);
                return;
            }
        }

        const pastedInsertedText = fromPaste ? insertedText : '';
        const isPasteInput = pastedInsertedText.includes('@') || suppressNextFileMentionPasteRef.current;
        if (suppressNextFileMentionPasteRef.current) {
            clearFileMentionPasteSuppression();
        }
        const inputSource: FileMentionAutocompleteInputSource = isPasteInput ? 'paste' : 'manual';

        if (!isBtwActive && inputMode === 'normal' && value.startsWith('!')) {
            const shellCommand = value.slice(1);
            const nextCursor = Math.max(0, selection.start - 1);
            setInputMode('shell');
            closeAutocomplete();
            const editor = composerRef.current;
            if (editor) {
                shellTriggerNormalizationRef.current = true;
                editor.replaceRange(0, 1, '', nextCursor);
            } else {
                setMessage(shellCommand);
            }
            return;
        }

        const shareLink = !fromValueProp && !isBtwActive && inputMode === 'normal' ? findShareLink(value, receivedPageBases) : null;
        if (shareLink && composerRef.current) {
            const link = withoutShareLinkKeys(shareLink.url);
            const reference = { ...takeShareLink(shareLink), link };
            updateLinkedReferences((current) => withComposerReferences(current, [reference]));
            setOpenSharedPageKey(composerReferenceKey(reference));
            composerRef.current.replaceRange(shareLink.start, shareLink.end, link, shareLink.start + link.length);
            return;
        }

        composerText.set(value);
        if (fromValueProp) {
            closeAutocomplete();
            return;
        }
        updateAutocompleteState(value, selection.start, inputSource, pastedInsertedText);
    };

    React.useEffect(() => {
        return () => {
            clearDropTextSuppression();
            clearFileMentionPasteSuppression();
        };
    }, [clearDropTextSuppression, clearFileMentionPasteSuppression]);

    return {
        handleCycleAgent, insertTextAtSelection, updateAutocompleteState, markFileMentionPasteSuppression,
        clearDropTextSuppression, scheduleDropTextSuppressionExpiry, handleCycleThinking,
        handleOpenThinkingPanel, handleComposerChange, updateAutocompleteOverlayPosition, handleAbort,
        autocompleteOverlayPosition, dictationHeightHostRef, dictationContentHeight, dictationHeightLimit,
        useCompactChatPlaceholder, handleDictationContentHeightChange,
        handlePlaceholderFitChange, handleDictationHostMetrics,
    };
}
