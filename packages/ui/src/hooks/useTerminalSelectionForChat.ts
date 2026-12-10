import React from 'react';
import { toast } from '@/components/ui';
import { focusChatInput } from '@/components/chat/composer/editor/dom';
import type { TerminalController } from '@/components/terminal/TerminalViewport';
import { readComposerDraftTarget } from '@/hooks/useComposerAddress';
import { registerTerminalSelectionForChat } from '@/lib/addSelectionToChat';
import { useI18n } from '@/lib/i18n';
import { useInlineCommentDraftStore } from '@/stores/useInlineCommentDraftStore';
import type { TerminalTab } from '@/stores/useTerminalStore';

type Options = {
  rootRef: React.RefObject<Element | null>;
  controllerRef: React.RefObject<TerminalController | null>;
  contextDirectory: string | null;
  activeTab: TerminalTab | null | undefined;
};

export function useTerminalSelectionForChat({ rootRef, controllerRef, contextDirectory, activeTab }: Options): () => boolean {
  const { t } = useI18n();
  const addContextDraft = useInlineCommentDraftStore((s) => s.addDraft);

  const attachSelection = React.useCallback(() => {
    const selection = controllerRef.current?.getSelection();
    const target = readComposerDraftTarget(contextDirectory);
    if (!selection || !target || !activeTab) return false;
    const draftId = addContextDraft(target, {
      source: 'terminal',
      fileLabel: activeTab.label,
      startLine: selection.startLine,
      endLine: selection.endLine,
      code: selection.text,
      language: '',
      terminalId: activeTab.terminalSessionId ?? activeTab.id,
      text: '',
    });
    if (!draftId && selection.text.trim()) {
      toast.error(t('inlineComment.toast.noRoom'));
      return true;
    }
    queueMicrotask(focusChatInput);
    return true;
  }, [activeTab, addContextDraft, contextDirectory, controllerRef, t]);

  React.useEffect(() => registerTerminalSelectionForChat((target) => (
    Boolean(rootRef.current?.contains(target)) && attachSelection()
  )), [attachSelection, rootRef]);

  return attachSelection;
}
