import { useChatColumnActions } from '../chatColumnSession';
import { useMobileCommentComposerController } from '../composer/comment/MobileCommentComposerContext';
import { Icon } from '@/components/icon/Icon';
import { toast } from '@/components/ui';
import { Button } from '@/components/ui/button';
import type { ChatQuoteAnchor } from '@/lib/chatQuoteAnchor';
import { HoverTooltip } from '@/components/ui/row-tooltip';
import { useI18n } from '@/lib/i18n';
import { getRuntimeKey } from '@/lib/runtime-switch';
import type { SelectionQuickReply } from '@/lib/selectionQuickReplies';
import { cn } from '@/lib/utils';
import { useInlineCommentDraftStore } from '@/stores/useInlineCommentDraftStore';

interface SelectionQuickReplyButtonProps {
  reply: SelectionQuickReply;
  mobile: boolean;
  labeled?: boolean;
  getSelection: () => { markdownText: string; messageId: string | null; anchor: ChatQuoteAnchor | null } | null;
  onSuccess: () => void;
}

export function SelectionQuickReplyButton({ reply, mobile, labeled = false, getSelection, onSuccess }: SelectionQuickReplyButtonProps) {
  const { t } = useI18n();
  const controller = useMobileCommentComposerController();
  const { focusInput } = useChatColumnActions();
  const prompt = reply.prompt.trim();

  const replyToSelection = () => {
    const selection = getSelection();
    if (!selection?.markdownText || !prompt) return;
    const target = controller?.getScope();
    if (!target || target.runtimeKey !== getRuntimeKey()) {
      toast.error(t('chat.textSelection.comment.attachFailed'));
      return;
    }
    const draftId = useInlineCommentDraftStore.getState().addDraft(
      { directory: target.directory, sessionKey: target.sessionKey },
      {
        source: 'chat-quote',
        fileLabel: selection.messageId ?? '',
        startLine: 1,
        endLine: 1,
        code: selection.markdownText,
        language: '',
        text: prompt,
        anchor: selection.anchor ?? undefined,
      },
    );
    if (!draftId) {
      toast.error(t('inlineComment.toast.noRoom'));
      return;
    }
    onSuccess();
    if (!mobile) queueMicrotask(() => focusInput());
  };

  if (!prompt) return null;

  if (mobile) {
    return (
      <button
        type="button"
        onClick={replyToSelection}
        aria-label={prompt}
        title={prompt}
        className={cn(
          'flex h-10 min-w-0 flex-1 items-center bg-foreground/[0.04] text-sm font-medium text-foreground transition-opacity duration-150 active:opacity-80',
          labeled ? 'gap-2 rounded-xl px-3' : 'justify-center rounded-full',
        )}
      >
        <Icon name={reply.icon} className="h-5 w-5 flex-shrink-0" />
        {labeled && <span className="min-w-0 truncate">{prompt}</span>}
      </button>
    );
  }

  return (
    <HoverTooltip label={prompt}>
      <Button type="button" variant="ghost" size="icon" onClick={replyToSelection} aria-label={prompt} className="rounded-full">
        <Icon name={reply.icon} className="size-4" />
      </Button>
    </HoverTooltip>
  );
}
