import React from 'react';

import { onNextFrame } from '@/lib/timing/onNextFrame';
import { findChatQuoteRoots, findUiRenderQuoteRoot, resolveChatQuoteAnchor, resolveChatQuoteRanges, type ChatQuoteAnchor } from '@/lib/chatQuoteAnchor';

export type CommentScope = 'ui' | 'answers' | null;

type PendingRange = { range?: Range };

interface CommentAnchorRestoreOptions {
  scope: CommentScope;
  scopeRef: React.RefObject<HTMLElement | null>;
  active: boolean;
  messageId: string | null;
  anchor: ChatQuoteAnchor | null;
  pendingRef: React.RefObject<PendingRange | null>;
  onRestored: (rect: DOMRect) => void;
}

export const answerQuoteRange = (scope: Element, messageId: string, anchor: ChatQuoteAnchor): Range | null => {
  const roots = findChatQuoteRoots(scope, messageId);
  const ranges = roots.length ? resolveChatQuoteRanges(roots, anchor) : null;
  const first = ranges?.[0];
  const last = ranges?.at(-1);
  if (!first || !last) return null;
  const range = first.cloneRange();
  range.setEnd(last.endContainer, last.endOffset);
  return range;
};

export function useCommentAnchorRestore({ scope: kind, scopeRef, active, messageId, anchor, pendingRef, onRestored }: CommentAnchorRestoreOptions): void {
  const restoredRef = React.useRef(onRestored);
  React.useLayoutEffect(() => {
    restoredRef.current = onRestored;
  });

  React.useEffect(() => {
    const scope = scopeRef.current;
    const partId = anchor?.page?.kind === 'ui' ? anchor.page.partId : null;
    if (!kind || !active || !scope || !messageId || !anchor || (kind === 'ui' && !partId)) return;
    const selector = partId ? `[data-ui-render-message="${CSS.escape(messageId)}"][data-ui-render-part="${CSS.escape(partId)}"]` : null;
    let cancelFrame: (() => void) | undefined;
    const initial = pendingRef.current?.range;
    let quoted: Node[] = initial ? [initial.startContainer, initial.endContainer] : [];
    const intact = (range: Range | undefined) => Boolean(range && quoted.length === 2
      && range.startContainer === quoted[0] && range.endContainer === quoted[1] && quoted.every((node) => node.isConnected));
    const restore = () => {
      cancelFrame = undefined;
      const pending = pendingRef.current;
      if (!pending) return;
      let range: Range | null;
      if (partId) {
        const page = findUiRenderQuoteRoot(scope, messageId, partId);
        if (!page || (pending.range && page.contains(pending.range.startContainer))) return;
        range = resolveChatQuoteAnchor(page, anchor);
      } else {
        if (intact(pending.range)) return;
        range = answerQuoteRange(scope, messageId, anchor);
      }
      if (!range) return;
      pending.range = range;
      quoted = [range.startContainer, range.endContainer];
      restoredRef.current(range.getBoundingClientRect());
    };
    const observer = new MutationObserver((records) => {
      const relevant = !selector || records.some((record) => {
        const target = record.target instanceof Element ? record.target : record.target.parentElement;
        return target?.closest(selector) || [...record.addedNodes].some((node) => node instanceof Element && (node.matches(selector) || node.querySelector(selector)));
      });
      if (relevant && !cancelFrame) cancelFrame = onNextFrame(restore);
    });
    observer.observe(scope, { childList: true, subtree: true });
    return () => {
      observer.disconnect();
      cancelFrame?.();
    };
  }, [active, anchor, kind, messageId, pendingRef, scopeRef]);
}
