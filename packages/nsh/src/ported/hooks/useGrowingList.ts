import { useCallback, useEffect, useRef, useState } from "react";
import type { ScrollRef } from "nsh";

const END_MARGIN = 200;

export function useGrowingList({ step, open, query }: { step: number; open: boolean; query: string }) {
  const contentRef = useRef<ScrollRef | null>(null);
  const [limit, setLimit] = useState(step);
  const sentinel = useRef<number | null>(null);
  const viewport = useRef({ offset: 0, height: 0 });
  const wasVisible = useRef(false);

  const reset = useCallback(() => {
    sentinel.current = null;
    wasVisible.current = false;
    setLimit(step);
  }, [step]);

  const checkVisibility = useCallback(() => {
    const end = sentinel.current;
    const { offset, height } = viewport.current;
    const visible = open && end !== null && height > 0 &&
      end >= offset - END_MARGIN && end <= offset + height + END_MARGIN;
    if (visible && !wasVisible.current) setLimit((current) => current + step);
    wasVisible.current = visible;
  }, [open, step]);

  const listEndRef = useCallback((end: number | null) => {
    sentinel.current = end;
    checkVisibility();
  }, [checkVisibility]);

  const updateViewport = useCallback((offset: number, height: number) => {
    viewport.current = { offset, height };
    checkVisibility();
  }, [checkVisibility]);

  useEffect(() => {
    if (!open) {
      wasVisible.current = false;
      return;
    }
    viewport.current.offset = 0;
    contentRef.current?.scrollTo({ y: 0, animated: false });
    checkVisibility();
  }, [checkVisibility, open, query]);

  return { limit, reset, listEndRef, contentRef, updateViewport };
}
