import type { ScrollRef } from "nsh";
import { useCallback, useLayoutEffect, useRef } from "react";

export function usePreviewReturnScroll(previewKey: string | null) {
  const scroller = useRef<ScrollRef | null>(null);
  const preview = useRef<string | null>(previewKey);
  const saved = useRef<{ scroller: ScrollRef; offset: number } | null>(null);

  const ref = useCallback((node: ScrollRef | null) => {
    if (scroller.current === node) return;
    scroller.current = node;
    saved.current = null;
    if (node && preview.current !== null) node.scrollTo({ y: 0, animated: false });
  }, []);

  const onScroll = useCallback((node: ScrollRef | null, offset: number) => {
    if (node && node === scroller.current && preview.current === null) {
      saved.current = { scroller: node, offset };
    }
  }, []);

  useLayoutEffect(() => {
    const previous = preview.current;
    preview.current = previewKey;
    const node = scroller.current;
    if (!node) return;
    if (previewKey !== null) node.scrollTo({ y: 0, animated: false });
    else if (previous !== null && saved.current?.scroller === node) {
      node.scrollTo({ y: saved.current.offset, animated: false });
    }
  }, [previewKey]);

  useLayoutEffect(() => () => ref(null), [ref]);
  return { ref, onScroll };
}
