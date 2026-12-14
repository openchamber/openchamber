import type { useComposerSessionScope } from '@/components/chat/composer/input/useComposerSessionScope';
import type { useComposerSelection } from './useComposerSelection';
import type { useComposerPreferences } from '@/components/chat/composer/input/useComposerPreferences';
import type { useComposerMobilePanels } from '@/components/chat/composer/input/useComposerMobilePanels';
import type { useComposerEditorState } from './useComposerEditorState';
import type { useComposerDraftText } from '@/components/chat/composer/input/useComposerDraftText';
import type { useComposerDraftHistory } from '@/components/chat/composer/input/useComposerDraftHistory';
import type { useComposerColumn } from '@/components/chat/composer/input/useComposerColumn';
import React from 'react';
import { selectAutoReviewRunning, useAutoReviewStore } from '@/stores/useAutoReviewStore';
import { useSelectionStore } from '@/sync/selection-store';
import { useInputStore } from '@/sync/input-store';
import { useInlineCommentDraftStore } from '@/stores/useInlineCommentDraftStore';
import { createChatDraftIdentity, clearChatDraft, getChatDraftIdentityKey } from '@/lib/chatDraftPersistence';
import { useHeldQueuedSendRestore } from '@/hooks/useHeldQueuedSendRestore';
import { useBtwStore } from '@/stores/useBtwStore';
import type { btwPendingComposerKey } from '@/lib/btw';
import type { useSessionActivity } from '@/hooks/useSessionActivity';

type SessionActivityPhase = ReturnType<typeof useSessionActivity>['phase'];
import { type MobileControlsPanel } from '@/components/chat/mobileControlsUtils';
import { usePendingComposerText } from '@/components/chat/composer/state/usePendingComposerText';

type Dependencies = {
    sessionScope: Pick<ReturnType<typeof useComposerSessionScope>, 'currentSessionId' | 'immediateBtwSubmitRef' | 'btwSessionId' | 'activeRuntimeKey' | 'currentSessionDirectoryForSync' | 'currentDirectory' | 'pendingBtwComposerRequest' | 'isBtwActive' | 'chatDraftIdentity' | 'consumePendingBtwComposerRequest' | 'newSessionDraftOpen' | 'btwDirectory'>;
    draftHistory: Pick<ReturnType<typeof useComposerDraftHistory>, 'restoreDraft'>;
    column: Pick<ReturnType<typeof useComposerColumn>, 'focusColumnInput' | 'columnPinned'>;
    editorState: Pick<ReturnType<typeof useComposerEditorState>, 'composerRef'>;
    mobilePanels: Pick<ReturnType<typeof useComposerMobilePanels>, 'setMobileControlsPanel'>;
    draftText: Pick<ReturnType<typeof useComposerDraftText>, 'setInputMode' | 'composerText' | 'setMessage'>;
    preferences: Pick<ReturnType<typeof useComposerPreferences>, 'isMobile'>;
    selection: Pick<ReturnType<typeof useComposerSelection>, 'mailboxTarget' | 'shownSessionId'>;
    /**
     * React reads these through `hooks/useSessionActivity.ts` and `lib/btw.ts`, which reach the sync
     * layer's per-event modules. The host supplies them from native data: each phase from the native
     * session rows' `busy` (`Data.sessions()`), the pending side-chat key with packages/ui's own
     * `btwPendingComposerKey` once `lib/btw` is admitted, or the same `btw-pending:<id>` key.
     */
    live: {
        currentSessionPhase: SessionActivityPhase;
        btwSessionPhase: SessionActivityPhase;
        btwPendingComposerKey: typeof btwPendingComposerKey;
    };
};

export function useComposerSessionLifecycle({
    sessionScope, draftHistory, column, editorState, mobilePanels, draftText, preferences, selection, live,
}: Dependencies) {
    const { btwPendingComposerKey } = live;
    const {
        currentSessionId, immediateBtwSubmitRef, btwSessionId, activeRuntimeKey,
        currentSessionDirectoryForSync, currentDirectory, pendingBtwComposerRequest, isBtwActive,
        chatDraftIdentity, consumePendingBtwComposerRequest, newSessionDraftOpen, btwDirectory,
    } = sessionScope;
    const { restoreDraft } = draftHistory;
    const { focusColumnInput, columnPinned } = column;
    const { composerRef } = editorState;
    const { setMobileControlsPanel } = mobilePanels;
    const { setInputMode, composerText, setMessage } = draftText;
    const { isMobile } = preferences;
    const { mailboxTarget, shownSessionId } = selection;

    const handleExitBtw = React.useCallback(() => {
        if (!currentSessionId) return;
        immediateBtwSubmitRef.current = null;
        const panels = useBtwStore.getState();
        const pending = panels.byParent[currentSessionId];
        if (pending?.pending && !pending.creating && !btwSessionId) {
            const pendingSessionId = btwPendingComposerKey(currentSessionId);
            const identity = createChatDraftIdentity(activeRuntimeKey, currentSessionDirectoryForSync ?? currentDirectory, pendingSessionId);
            if (identity) {
                clearChatDraft(identity, true);
                useInlineCommentDraftStore.getState().clearDrafts({ directory: identity.directory, sessionKey: pendingSessionId });
            }
            useSelectionStore.getState().clearSessionSelections(pendingSessionId);
            useInputStore.getState().consumePendingBtwComposerRequest(currentSessionId);
            panels.clearPanelState(currentSessionId);
            return;
        }
        panels.setPanelState(currentSessionId, { collapsed: true });
    }, [activeRuntimeKey, btwSessionId, currentDirectory, currentSessionDirectoryForSync, currentSessionId, immediateBtwSubmitRef]);

    React.useEffect(() => {
        const request = pendingBtwComposerRequest;
        if (!request || request.parentSessionId !== currentSessionId) return;
        if (!isBtwActive) {
            useBtwStore.getState().setPanelState(
                request.parentSessionId,
                btwSessionId ? { collapsed: false } : { pending: true, collapsed: false },
            );
            return;
        }
        if (!chatDraftIdentity) return;
        const consumed = consumePendingBtwComposerRequest(currentSessionId);
        if (!consumed) return;
        restoreDraft(chatDraftIdentity, consumed.text, new Set());
        queueMicrotask(() => focusColumnInput());
    }, [btwSessionId, chatDraftIdentity, consumePendingBtwComposerRequest, currentSessionId, focusColumnInput, isBtwActive, pendingBtwComposerRequest, restoreDraft]);

    const draftKey = chatDraftIdentity ? getChatDraftIdentityKey(chatDraftIdentity) : null;
    useHeldQueuedSendRestore(draftKey, mailboxTarget);

    const prevNewSessionDraftOpenRef = React.useRef(newSessionDraftOpen);

    React.useEffect(() => {
        if (!prevNewSessionDraftOpenRef.current && newSessionDraftOpen && !columnPinned) {
            // React waits a frame so the draft's composer, mounted in this commit, holds its ref;
            // an NSH view's ref is set once its commit lands, so the next task is that boundary.
            // NSH scrolls no page when a field takes the focus and its focus takes no options, so
            // the phone's focus({ preventScroll: true }) is the plain focus here.
            setTimeout(() => {
                composerRef.current?.focus();
            }, 0);
        }
        prevNewSessionDraftOpenRef.current = newSessionDraftOpen;
    }, [columnPinned, newSessionDraftOpen, composerRef]);

    const currentSessionPhase = live.currentSessionPhase;

    const btwSessionPhase = live.btwSessionPhase;

    const sessionPhase = isBtwActive ? btwSessionPhase : currentSessionPhase;

    const autoReviewDirectory = currentSessionDirectoryForSync ?? currentDirectory;

    const autoReviewRunning = useAutoReviewStore(React.useMemo(
        () => selectAutoReviewRunning(currentSessionId, autoReviewDirectory),
        [currentSessionId, autoReviewDirectory],
    ));

    const handleOpenMobilePanel = React.useCallback((panel: MobileControlsPanel) => {
        if (!isMobile) {
            return;
        }
        setMobileControlsPanel(panel);
        composerRef.current?.blur();
    }, [isMobile, composerRef, setMobileControlsPanel]);

    const focusComposer = React.useCallback(() => composerRef.current?.focus(), [composerRef]);

    const leaveShellMode = React.useCallback(() => setInputMode('normal'), [setInputMode]);

    usePendingComposerText({
        target: mailboxTarget,
        sessionId: shownSessionId,
        text: composerText,
        setMessage,
        focus: focusComposer,
        holdSlashCommand: isBtwActive,
        onSlashCommand: leaveShellMode,
    });

    return {
        sessionPhase, autoReviewRunning, currentSessionPhase, handleExitBtw, handleOpenMobilePanel,
    };
}
