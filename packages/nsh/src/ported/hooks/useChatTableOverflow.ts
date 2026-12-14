import { useCallback, useRef, useState } from "react";

import type { ScrollEvent } from "nsh";

import { scrollEdges } from "../../ui/scroll-shadow";

type Overflow = { start: boolean; end: boolean };

const NO_OVERFLOW: Overflow = { start: false, end: false };

export function useChatTableOverflow(enabled: boolean) {
  const last = useRef(NO_OVERFLOW);
  const [overflow, setOverflow] = useState(last.current);

  const onScroll = useCallback(({ offset, contentSize, size }: ScrollEvent) => {
    const { before: start, after: end } = scrollEdges({
      at: Math.abs(offset.x),
      content: contentSize.width,
      viewport: size.width,
    }, 0);
    if (start === last.current.start && end === last.current.end) return;
    last.current = { start, end };
    setOverflow(last.current);
  }, []);

  return { overflow: enabled ? overflow : NO_OVERFLOW, onScroll };
}
