import { useCallback, useLayoutEffect, useRef } from "react";

import type { EditorRef } from "nsh/base";

export function useFileViewVirtualizer() {
  const virtualizer = useRef<EditorRef | null>(null);
  const setScroller = useCallback((editor: EditorRef | null) => {
    virtualizer.current = editor;
  }, []);

  useLayoutEffect(() => () => setScroller(null), [setScroller]);
  return { virtualizer, setScroller };
}
