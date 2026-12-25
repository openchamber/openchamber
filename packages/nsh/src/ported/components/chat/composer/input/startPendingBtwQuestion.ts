import { toast } from '../../../../../ui/toast';
import type * as Btw from '@/lib/btw';
import { createChatDraftIdentity } from '@/lib/chatDraftPersistence';
import { getRuntimeKey } from '@/lib/runtime-switch';
import { useBtwStore } from '@/stores/useBtwStore';
import { useInlineCommentDraftStore } from '@/stores/useInlineCommentDraftStore';
import { useInputStore } from '@/sync/input-store';
import { useSelectionStore } from '@/sync/selection-store';
import { useSessionUIStore } from '@/sync/session-ui-store';
import type { createComposerSubmitErrorMessage } from '@/components/chat/composer/input/createComposerSubmitErrorMessage';
import type { ComposerSubmissionDependencies } from './composerSubmissionDependencies';

type Question = Omit<Parameters<typeof Btw.startBtwSession>[0], 'parentSessionId' | 'expectedRuntimeKey' | 'directory' | 'permissionMode'>;

export async function startPendingBtwQuestion(
    { live, i18n, sessionScope, draftHistory, inlineContext, permissionSettings, props }:
        Pick<ComposerSubmissionDependencies, 'live' | 'i18n' | 'sessionScope' | 'draftHistory' | 'inlineContext' | 'permissionSettings' | 'props'>,
    { currentSessionId, btwComposerSessionId, submitRuntimeKey, question, ownsPendingBtwSend, restoreConsumedInput, restoreComposerText, getSubmitErrorMessage }: {
        currentSessionId: string;
        btwComposerSessionId: string;
        submitRuntimeKey: string;
        question: Question;
        ownsPendingBtwSend: () => boolean;
        restoreConsumedInput: () => void;
        restoreComposerText: () => void;
        getSubmitErrorMessage: ReturnType<typeof createComposerSubmitErrorMessage>;
    },
): Promise<void> {
    const { startBtwSession } = live.btw;
    const { t } = i18n;
    const { activeRuntimeKey, chatDraftIdentity, currentDirectory } = sessionScope;
    const { migrateDraft } = draftHistory;
    const { inlineDraftTarget } = inlineContext;
    const { pendingBtwPermissionMode } = permissionSettings;
    const { scrollToBottom } = props;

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
            ...question,
            directory: targetDirectory,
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
}
