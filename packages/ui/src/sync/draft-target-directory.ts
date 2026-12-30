import type { StoreApi } from 'zustand';
import { noteDraftSendWaiting, waitForPendingDraftWorktreeRequest } from '@/lib/worktrees/pendingDraftWorktree';
import type { NewSessionDraftState, SessionUIState } from './session-ui-store';
import type { DraftCreation } from './draft-creation';

export async function resolveDraftTargetDirectory(
    store: StoreApi<SessionUIState>, draft: NewSessionDraftState,
    owner?: DraftCreation | null,
): Promise<string | null> {
    const state = store.getState();
    let directory = draft.bootstrapPendingDirectory ?? draft.directoryOverride ?? null;
    if (draft.pendingWorktreeRequestId) {
        const requestId = draft.pendingWorktreeRequestId;
        noteDraftSendWaiting(requestId, true);
        try {
            directory = await waitForPendingDraftWorktreeRequest(requestId);
        } finally {
            noteDraftSendWaiting(requestId, false);
        }
        if (owner && !owner.current()) throw new Error('Draft changed');
        state.resolvePendingDraftWorktreeTarget(requestId, directory);
    }
    if (draft.target !== 'chat') return directory;

    const live = store.getState().newSessionDraft;
    if (!owner?.current() || !live.open || live.target !== 'chat' || live.draftId !== draft.draftId
        || (draft.preparedChatDirectory && draft.preparedChatDirectory !== live.preparedChatDirectory)) {
        throw new Error('Chat draft changed');
    }
    directory = await state.prepareChatDraftDirectory();
    if (!directory) throw new Error('Failed to prepare chat directory');
    const current = store.getState().newSessionDraft;
    if (!current.open || current.target !== 'chat' || current.draftId !== draft.draftId
        || current.preparedChatDirectory !== directory) throw new Error('Chat draft changed');
    if (!owner.consume(directory)) throw new Error('Chat draft changed');
    store.setState({ newSessionDraft: { ...current, preparedChatDirectory: null } });
    return directory;
}
