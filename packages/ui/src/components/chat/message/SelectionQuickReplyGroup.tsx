import type { ChatQuoteAnchor } from '@/lib/chatQuoteAnchor';
import { useUIStore } from '@/stores/useUIStore';
import { SelectionQuickReplyButton } from './SelectionQuickReplyButton';

interface SelectionQuickReplyGroupProps {
  mobile: boolean;
  getSelection: () => { markdownText: string; messageId: string | null; anchor: ChatQuoteAnchor | null } | null;
  onSuccess: () => void;
}

export function SelectionQuickReplyGroup({ mobile, getSelection, onSuccess }: SelectionQuickReplyGroupProps) {
  const replies = useUIStore((state) => state.selectionQuickReplies).filter((reply) => reply.prompt.trim().length > 0);
  if (replies.length === 0) return null;

  const buttons = replies.map((reply, index) => (
    <SelectionQuickReplyButton
      key={`${index}:${reply.icon}`}
      reply={reply}
      mobile={mobile}
      getSelection={getSelection}
      onSuccess={onSuccess}
    />
  ));

  if (mobile) {
    return <div className="flex flex-wrap items-center gap-2 border-t border-[var(--interactive-border)] pt-2">{buttons}</div>;
  }

  return (
    <>
      <div className="mx-0.5 h-5 w-px shrink-0 bg-[var(--interactive-border)]" />
      {buttons}
    </>
  );
}
