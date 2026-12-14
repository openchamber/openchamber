import React from "react";
import type { Bounds, ViewRef } from "nsh";

import type { ChatQuoteAnchor } from "@/lib/chatQuoteAnchorContract";

export type CommentAnchorRange = {
  start: ViewRef;
  end: ViewRef;
  attached: () => boolean;
};

export type RestoredCommentAnchor = {
  range: CommentAnchorRange;
  pageBounds: Bounds;
};

type PendingRange = { range?: CommentAnchorRange };

export interface CommentAnchorRestoreOptions {
  answers: boolean;
  scopeRef: React.RefObject<ViewRef | null>;
  active: boolean;
  messageId: string | null;
  anchor: ChatQuoteAnchor | null;
  pendingRef: React.RefObject<PendingRange | null>;
  onRestored: (bounds: Bounds) => void;
  observeScope: (scope: ViewRef, onContentChange: () => void) => () => void;
  resolveRange: (scope: ViewRef, messageId: string, anchor: ChatQuoteAnchor) => Promise<RestoredCommentAnchor | null>;
}

function intact(range: CommentAnchorRange | undefined, previous: CommentAnchorRange | undefined): boolean {
  return Boolean(range && previous && range.start === previous.start && range.end === previous.end && range.attached());
}

export function useCommentAnchorRestore({
  answers, scopeRef, active, messageId, anchor, pendingRef, onRestored, observeScope, resolveRange,
}: CommentAnchorRestoreOptions): void {
  const restored = React.useRef(onRestored);
  React.useLayoutEffect(() => { restored.current = onRestored; });

  React.useEffect(() => {
    const scope = scopeRef.current;
    if (!answers || !active || !scope || !messageId || !anchor) return;

    let frame: ReturnType<typeof requestAnimationFrame> | undefined;
    let revision = 0;
    let previous = pendingRef.current?.range;
    let live = true;

    const onContentChange = () => {
      revision += 1;
      if (frame !== undefined || !live) return;
      frame = requestAnimationFrame(() => {
        frame = undefined;
        const pending = pendingRef.current;
        if (!pending || intact(pending.range, previous)) return;
        const expected = pending.range;
        const version = revision;
        void resolveRange(scope, messageId, anchor).then((result) => {
          if (!live || revision !== version || scopeRef.current !== scope || pendingRef.current !== pending
            || pending.range !== expected || !result?.range.attached()) return;
          pending.range = result.range;
          previous = result.range;
          restored.current(result.pageBounds);
        }).catch(() => undefined);
      });
    };

    const stop = observeScope(scope, onContentChange);
    return () => {
      live = false;
      stop();
      if (frame !== undefined) cancelAnimationFrame(frame);
    };
  }, [active, anchor, answers, messageId, observeScope, pendingRef, resolveRange, scopeRef]);
}
