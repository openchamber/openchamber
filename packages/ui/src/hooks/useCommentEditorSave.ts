import React from 'react';

import type { InlineCommentDraftTarget } from '@/stores/useInlineCommentDraftStore';
import { registerCommentEditor } from '@/components/comments/openCommentEdits';

export const useCommentEditorSave = (target: InlineCommentDraftTarget | null, save: React.RefObject<(() => boolean | Promise<boolean>) | null>): void => {
  React.useEffect(() => (
    target ? registerCommentEditor(target, () => save.current?.() ?? true) : undefined
  ), [save, target]);
};
