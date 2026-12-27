import type { useComposerSessionScope } from './useComposerSessionScope';
import type { useComposerPreferences } from './useComposerPreferences';
import type { useComposerColumn } from './useComposerColumn';
import React from 'react';
import type { ComposerAddress } from '@/sync/composer-address';
import { useInputStore } from '@/sync/input-store';
import type { AttachedFile } from '@/stores/types/sessionTypes';
import { getInlineCommentDraftKey, useInlineCommentDraftStore, type InlineCommentDraftTarget } from '@/stores/useInlineCommentDraftStore';
import { attachmentsCitedIn } from '@/lib/attachmentIdentity';
import { useAnnotationScreenshots } from '@/hooks/useAnnotationScreenshots';
import { useMobileCommentComposerController } from '../../composer/comment/MobileCommentComposerContext';
import { getVSCodeBootstrapConfig } from '@/lib/vscodeBootstrap';
import { getChatsRoot } from '@/lib/chatDirectories';
import { NEW_CHAT_DRAFT_DIRECTORY } from './composerDraftIdentity';

type Dependencies = {
    sessionScope: Pick<ReturnType<typeof useComposerSessionScope>, 'isBtwActive' | 'btwComposerSessionId' | 'currentSessionId' | 'newSessionDraftOpen' | 'currentSessionDirectoryForSync' | 'currentDirectory' | 'attachedFiles' | 'activeRuntimeKey' | 'chatDraftIdentity' | 'snippetDirectory'>;
    column: Pick<ReturnType<typeof useComposerColumn>, 'columnPinned'>;
    preferences: Pick<ReturnType<typeof useComposerPreferences>, 'isMobile'>;
};

export function useComposerInlineContext({
    sessionScope, column, preferences,
}: Dependencies) {
    const {
        isBtwActive, btwComposerSessionId, currentSessionId, newSessionDraftOpen,
        currentSessionDirectoryForSync, currentDirectory, attachedFiles, activeRuntimeKey,
        chatDraftIdentity, snippetDirectory,
    } = sessionScope;
    const { columnPinned } = column;
    const { isMobile } = preferences;

    const editorDraftId = getVSCodeBootstrapConfig()?.editorDraftId;
    const chat = newSessionDraftOpen && chatDraftIdentity?.directory === NEW_CHAT_DRAFT_DIRECTORY;
    const draftSessionKey = editorDraftId || chat ? chatDraftIdentity?.sessionId ?? 'draft' : 'draft';
    const inlineDraftSessionKey = isBtwActive ? btwComposerSessionId ?? '' : currentSessionId ?? (newSessionDraftOpen ? draftSessionKey : '');

    const inlineDraftDirectory = chat ? getChatsRoot() : currentSessionDirectoryForSync ?? currentDirectory;

    const inlineDraftTarget = React.useMemo<InlineCommentDraftTarget | null>(
        () => inlineDraftSessionKey && inlineDraftDirectory
            ? { directory: inlineDraftDirectory, sessionKey: inlineDraftSessionKey }
            : null,
        [inlineDraftDirectory, inlineDraftSessionKey],
    );

    const attachmentsToSend = React.useCallback((text: string): AttachedFile[] => {
        const drafts = inlineDraftTarget ? useInlineCommentDraftStore.getState().getDrafts(inlineDraftTarget) : [];
        const screenshots = new Set(drafts.flatMap((draft) => (draft.screenshot ? [draft.screenshot.toLowerCase()] : [])));
        const cited = new Set(attachmentsCitedIn([text, ...drafts.map((draft) => draft.text)].join('\n'), attachedFiles));
        return attachedFiles.filter((file) => cited.has(file) || screenshots.has(file.filename.toLowerCase()));
    }, [attachedFiles, inlineDraftTarget]);

    const inlineDraftKey = inlineDraftTarget
        ? getInlineCommentDraftKey(activeRuntimeKey, inlineDraftTarget.directory, inlineDraftTarget.sessionKey)
        : null;

    useAnnotationScreenshots(inlineDraftKey, attachedFiles, chatDraftIdentity);

    const composerAddress = React.useMemo<ComposerAddress | null>(
        () => ({ inline: inlineDraftTarget, attachments: chatDraftIdentity, snippetDirectory }),
        [chatDraftIdentity, inlineDraftTarget, snippetDirectory],
    );

    React.useLayoutEffect(() => {
        if (columnPinned) return;
        useInputStore.getState().setComposerAddress(composerAddress);
        return () => useInputStore.getState().setComposerAddress(null);
    }, [columnPinned, composerAddress]);

    const inlineDrafts = useInlineCommentDraftStore((state) => inlineDraftKey ? state.drafts[inlineDraftKey] : undefined);

    const consumeDrafts = useInlineCommentDraftStore((state) => state.consumeDrafts);

    const hasDrafts = Boolean(inlineDrafts?.length);

    const mobileCommentController = useMobileCommentComposerController();

    const isMobileCommentOpen = React.useCallback(
        () => isMobile && mobileCommentController?.getState().status === 'open',
        [isMobile, mobileCommentController],
    );

    const attachMobileCommentRef = React.useRef<() => void>(() => undefined);

    return {
        inlineDraftSessionKey, inlineDrafts, hasDrafts, isMobileCommentOpen, attachmentsToSend, inlineDraftTarget,
        consumeDrafts, inlineDraftDirectory, attachMobileCommentRef,
    };
}
