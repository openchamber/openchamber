import type { SavedCommentEdits } from '@/components/comments/openCommentEdits';
import type { ChatDraftIdentity } from '@/lib/chatDraftPersistence';
import type { InlineCommentDraftTarget } from '@/stores/useInlineCommentDraftStore';

type PanelCommentSaver = (target: InlineCommentDraftTarget, attachments: ChatDraftIdentity | null) => Promise<SavedCommentEdits | null> | null;

let saver: PanelCommentSaver | null = null;

export const setPanelCommentSaver = (next: PanelCommentSaver | null): void => {
  saver = next;
};

export const askPanelForCommentEdits: PanelCommentSaver = (target, attachments) => (
  saver ? saver(target, attachments) : null
);
