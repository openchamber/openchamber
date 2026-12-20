import React from 'react';

import { focusChatInput } from '@/components/chat/composer/editor/dom';
import { toast } from '@/components/ui';
import { useComposerDraftTarget } from '@/hooks/useComposerAddress';
import { useEffectiveDirectory } from '@/hooks/useEffectiveDirectory';
import { useI18n } from '@/lib/i18n';
import { useInlineCommentDraftStore } from '@/stores/useInlineCommentDraftStore';
import { InlineCommentInput } from './InlineCommentInput';
import { SelectionCommentPopup } from './SelectionCommentPopup';

export function QuoteCommentMenu({ anchor, quote, fileLabel, onOpen, onClose, onDirtyChange }: {
  anchor: { x: number; y: number };
  quote: string;
  fileLabel: string;
  onOpen?: () => void;
  onClose: () => void;
  onDirtyChange?: (dirty: boolean) => void;
}) {
  const { t } = useI18n();
  const directory = useEffectiveDirectory();
  const target = useComposerDraftTarget(directory);
  const addDraft = useInlineCommentDraftStore((state) => state.addDraft);
  const [commentMode, setCommentMode] = React.useState(false);
  const hasCommentTextRef = React.useRef(false);
  const menuRef = React.useRef<HTMLDivElement>(null);

  const setDirty = React.useCallback((dirty: boolean) => {
    if (hasCommentTextRef.current === dirty) return;
    hasCommentTextRef.current = dirty;
    onDirtyChange?.(dirty);
  }, [onDirtyChange]);

  const close = React.useCallback(() => {
    setDirty(false);
    onClose();
  }, [onClose, setDirty]);

  React.useEffect(() => {
    const closeOutside = (event: PointerEvent) => {
      // SAFETY: a pointer event target inside the document is always a Node;
      // `contains` only needs that.
      if (menuRef.current?.contains(event.target as Node)) return;
      if (hasCommentTextRef.current) return;
      close();
    };
    document.addEventListener('pointerdown', closeOutside);
    return () => document.removeEventListener('pointerdown', closeOutside);
  }, [close]);

  const save = (text: string) => {
    if (target) {
      if (!addDraft(target, { source: 'file-quote', fileLabel, startLine: 0, endLine: 0, code: quote, language: '', text: text.trim() })) {
        toast.error(t('inlineComment.toast.noRoom'));
        return false;
      }
      queueMicrotask(() => focusChatInput());
    }
    close();
    return true;
  };

  return (
    <SelectionCommentPopup
      anchor={anchor}
      menuRef={menuRef}
      commentMode={commentMode}
      commentInput={(
        <InlineCommentInput
          initialText=""
          onTextChange={(text) => setDirty(text.trim().length > 0)}
          fileLabel={fileLabel}
          onSave={save}
          onCancel={close}
          floating
        />
      )}
      onComment={() => {
        setCommentMode(true);
        onOpen?.();
      }}
    />
  );
}
