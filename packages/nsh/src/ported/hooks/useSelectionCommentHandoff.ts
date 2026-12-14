import { useEffect, useLayoutEffect, useRef } from "react";
import type { RefObject } from "react";

import type { ChatQuoteAnchor } from "@/lib/chatQuoteAnchor";

export type SelectionCommentHandoffStore<Draft> = {
  leave: (key: string, owner: symbol, draft: Draft) => void;
  take: <Placement>(
    key: string,
    owner: symbol,
    place: (draft: Draft) => Placement | null,
  ) => { draft: Draft; placed: Placement } | null;
};

type SelectionCommentHandoffOptions<Draft, Placement> = {
  handoffKey: string | null;
  containerRef: RefObject<{
    resolveQuote: (messageId: string, anchor: ChatQuoteAnchor) => Placement | null;
  } | null>;
  messageId: string;
  readDraft: () => Draft | null;
  restore: (draft: Draft, placement: Placement) => void;
  handoffs?: SelectionCommentHandoffStore<Draft>;
};

export function useSelectionCommentHandoff<Draft extends { anchor: ChatQuoteAnchor }, Placement>({
  handoffKey,
  containerRef,
  messageId,
  readDraft,
  restore,
  handoffs,
}: SelectionCommentHandoffOptions<Draft, Placement>): void {
  const ownerRef = useRef(Symbol("selection-comment"));
  const readDraftRef = useRef(readDraft);
  const restoreRef = useRef(restore);

  useLayoutEffect(() => {
    readDraftRef.current = readDraft;
    restoreRef.current = restore;
  });

  useLayoutEffect(() => {
    if (!handoffKey || !handoffs) return;
    const owner = ownerRef.current;
    return () => {
      const draft = readDraftRef.current();
      if (draft !== null) handoffs.leave(handoffKey, owner, draft);
    };
  }, [handoffKey, handoffs]);

  useEffect(() => {
    const container = containerRef.current;
    if (!handoffKey || !handoffs || !container) return;
    const taken = handoffs.take(handoffKey, ownerRef.current, (draft) => container.resolveQuote(messageId, draft.anchor));
    if (taken) restoreRef.current(taken.draft, taken.placed);
  }, [containerRef, handoffKey, handoffs, messageId]);
}
