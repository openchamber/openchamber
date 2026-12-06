import React from 'react';

import { onNextFrame } from '@/lib/timing/onNextFrame';
import { findChatQuoteRoots, resolveChatQuoteRanges, type ChatQuoteAnchor } from '@/lib/chatQuoteAnchor';

type PendingRange = { range?: Range };

interface CommentAnchorRestoreOptions {
  answers: boolean;
  scopeRef: React.RefObject<HTMLElement | null>;
  active: boolean;
  messageId: string | null;
  anchor: ChatQuoteAnchor | null;
  pendingRef: React.RefObject<PendingRange | null>;
  onRestored: (rect: DOMRect) => void;
}

const answerQuoteRange = (scope: Element, messageId: string, anchor: ChatQuoteAnchor): Range | null => {
  const roots = findChatQuoteRoots(scope, messageId);
  const ranges = roots.length ? resolveChatQuoteRanges(roots, anchor) : null;
  const first = ranges?.[0];
  const last = ranges?.at(-1);
  if (!first || !last) return null;
  const range = first.cloneRange();
  range.setEnd(last.endContainer, last.endOffset);
  return range;
};

export function useCommentAnchorRestore({ answers, scopeRef, active, messageId, anchor, pendingRef, onRestored }: CommentAnchorRestoreOptions): void {
  const restoredRef = React.useRef(onRestored);
  React.useLayoutEffect(() => {
    restoredRef.current = onRestored;
  });

  React.useEffect(() => {
    const scope = scopeRef.current;
    if (!answers || !active || !scope || !messageId || !anchor) return;
    let cancelFrame: (() => void) | undefined;
    const initial = pendingRef.current?.range;
    let quoted: Node[] = initial ? [initial.startContainer, initial.endContainer] : [];
    const intact = (range: Range | undefined) => Boolean(range && quoted.length === 2
      && range.startContainer === quoted[0] && range.endContainer === quoted[1] && quoted.every((node) => node.isConnected));
    const restore = () => {
      cancelFrame = undefined;
      const pending = pendingRef.current;
      if (!pending) return;
      if (intact(pending.range)) return;
      const range = answerQuoteRange(scope, messageId, anchor);
      if (!range) return;
      pending.range = range;
      quoted = [range.startContainer, range.endContainer];
      restoredRef.current(range.getBoundingClientRect());
    };
    const observer = new MutationObserver(() => {
      if (!cancelFrame) cancelFrame = onNextFrame(restore);
    });
    observer.observe(scope, { childList: true, subtree: true });
    return () => {
      observer.disconnect();
      cancelFrame?.();
    };
  }, [active, anchor, answers, messageId, pendingRef, scopeRef]);
}
