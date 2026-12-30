import type React from 'react';
import { saveCommentEditsForSend, type SendEditsCheck } from '@/components/comments/openCommentEdits';
import type { ComposerEditorHandle } from '../editor/ComposerEditor';

type Dependencies = {
    comments: SendEditsCheck | null;
    composerRef: React.RefObject<ComposerEditorHandle | null>;
    holdSend: ((held: boolean) => void) | null;
};

export const settleBeforeSend = async ({ comments, composerRef, holdSend }: Dependencies) => {
    const edits = comments ? await saveCommentEditsForSend(comments) : 'ready';
    if (edits !== 'ready') return edits;
    const editor = composerRef.current;
    if (!editor) return undefined;
    holdSend?.(true);
    const input = await editor.waitForPendingInput();
    holdSend?.(false);
    return input;
};
