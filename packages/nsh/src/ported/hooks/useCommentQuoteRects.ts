import { useCallback, useEffect, useRef, useState } from "react";
import type { RefObject } from "react";
import type { Bounds } from "nsh";

export type CommentQuoteGeometry = {
  readLineBounds?: () => Bounds[] | null;
};

export function useCommentQuoteRects(quoteRef: RefObject<CommentQuoteGeometry | null>, commentOpen: boolean) {
  const [commentRects, setCommentRects] = useState<Bounds[] | null>(null);
  const frame = useRef<number | undefined>(undefined);

  const updateCommentRects = useCallback(() => {
    setCommentRects(quoteRef.current?.readLineBounds?.() ?? null);
  }, [quoteRef]);

  const scheduleUpdate = useCallback(() => {
    if (!commentOpen || frame.current !== undefined) return;
    frame.current = requestAnimationFrame(() => {
      frame.current = undefined;
      updateCommentRects();
    });
  }, [commentOpen, updateCommentRects]);

  useEffect(() => () => {
    if (frame.current !== undefined) cancelAnimationFrame(frame.current);
    frame.current = undefined;
  }, [scheduleUpdate]);

  return { commentRects, setCommentRects, updateCommentRects, scheduleUpdate };
}
