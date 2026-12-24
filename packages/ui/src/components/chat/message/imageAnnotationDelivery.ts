import { useChatColumnActions, useComposerTarget } from '@/components/chat/chatColumnSession';
import { useMobileCommentComposerController } from '@/components/chat/composer/comment/MobileCommentComposerContext';
import { readComposerAttachmentTarget } from '@/hooks/useComposerAddress';
import { citedAttachmentKeys } from '@/lib/attachmentIdentity';
import { createChatDraftIdentity, getChatDraftIdentityKey, readChatDraft } from '@/lib/chatDraftPersistence';
import { heldCommentImageNames } from '@/lib/unfinishedComments';
import { useInputStore } from '@/sync/input-store';
import { assignImageAttachmentFilenames, buildAttachmentCitationText, renameFileForAttachmentCitation } from '../attachmentCitations';
import { usePendingMachineCompose } from '../composer/pendingMachineCompose';

export function useAnnotationDelivery() {
    const { pinned, focusInput } = useChatColumnActions();
    const mailboxTarget = useComposerTarget();
    const composer = useMobileCommentComposerController();
    const capture = () => {
        const scope = pinned ? composer?.getScope() : null;
        const target = pinned ? scope && createChatDraftIdentity(scope.runtimeKey, scope.directory, scope.sessionKey) : readComposerAttachmentTarget();
        if (!target) return null;
        const key = getChatDraftIdentityKey(target);
        return (file: File, signal: AbortSignal) => {
            const store = useInputStore.getState();
            const [name] = assignImageAttachmentFilenames([file], [
                ...store.getAttachedFiles(target).map(item => item.filename),
                ...citedAttachmentKeys(readChatDraft(target).text),
                ...heldCommentImageNames(),
            ]);
            return store.addAttachedFile(renameFileForAttachmentCitation(file, name), target, landed => {
                const citation = buildAttachmentCitationText(landed.map(item => item.filename));
                const current = useInputStore.getState();
                if (pinned || current.attachmentDraftKey === key) current.setPendingInputText(citation, 'append-inline', mailboxTarget);
                else usePendingMachineCompose.getState().push(target, { text: citation, mode: 'append' });
            }, { shared: pinned, signal });
        };
    };
    return { capture, focusInput };
}
