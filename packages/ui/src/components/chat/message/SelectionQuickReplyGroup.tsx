import type { ChatQuoteAnchor } from '@/lib/chatQuoteAnchor';
import { cn } from '@/lib/utils';
import { useUIStore } from '@/stores/useUIStore';
import { SelectionQuickReplyButton } from './SelectionQuickReplyButton';

const MOBILE_ICON_ONLY_ABOVE = 2;

interface SelectionQuickReplyGroupProps {
  mobile: boolean;
  getSelection: () => { markdownText: string; messageId: string | null; anchor: ChatQuoteAnchor | null } | null;
  onSuccess: () => void;
}

export function SelectionQuickReplyGroup({ mobile, getSelection, onSuccess }: SelectionQuickReplyGroupProps) {
  const replies = useUIStore((state) => state.selectionQuickReplies).filter((reply) => reply.prompt.trim().length > 0);
  if (replies.length === 0) return null;

  const labeled = mobile && replies.length <= MOBILE_ICON_ONLY_ABOVE;
  const buttons = replies.map((reply, index) => (
    <SelectionQuickReplyButton
      key={`${index}:${reply.icon}`}
      reply={reply}
      mobile={mobile}
      labeled={labeled}
      getSelection={getSelection}
      onSuccess={onSuccess}
    />
  ));

  if (mobile) {
    return <div className={cn('flex items-center gap-2 border-t border-[var(--interactive-border)] pt-2', labeled && 'flex-wrap')}>{buttons}</div>;
  }

  return (
    <>
      <div className="mx-0.5 h-5 w-px shrink-0 bg-[var(--interactive-border)]" />
      {buttons}
    </>
  );
}
