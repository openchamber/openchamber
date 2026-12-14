import type { ViewProps, ViewRef } from "nsh";

import { useLayoutEffect, useRef, useState } from "../../../../state/hooks/react";

interface DiffInstanceInput<Selection> {
  suspended?: boolean;
  selection: Selection | null;
  paintSelection: (selection: Selection | null) => void;
  restoreCodeScroll?: (offset: number) => void;
}

export function useDiffInstance<Selection>({
  suspended,
  selection,
  paintSelection,
  restoreCodeScroll,
}: DiffInstanceInput<Selection>) {
  const [height, setHeight] = useState(0);
  const latest = useRef({ suspended, selection, paintSelection, restoreCodeScroll });
  latest.current = { suspended, selection, paintSelection, restoreCodeScroll };
  const lifecycle = useRef<{
    view: ViewRef | null;
    ready: boolean;
    offset: number;
    pendingOffset: number | null;
  }>({ view: null, ready: false, offset: 0, pendingOffset: null });
  const handlers = useRef({
    ref: (view: ViewRef) => {
      lifecycle.current.view = view;
      lifecycle.current.ready = false;
      return () => {
        if (lifecycle.current.view !== view) return;
        lifecycle.current.view = null;
        lifecycle.current.ready = false;
      };
    },
    onLayout: (({ bounds }) => {
      const state = lifecycle.current;
      if (!state.view || latest.current.suspended || bounds.size.height <= 0) return;
      setHeight(bounds.size.height);
      if (!state.ready) {
        state.ready = true;
        latest.current.paintSelection(latest.current.selection);
      }
      if (state.pendingOffset !== null) {
        const offset = state.pendingOffset;
        state.pendingOffset = null;
        latest.current.restoreCodeScroll?.(offset);
      }
    }) satisfies NonNullable<ViewProps["onLayout"]>,
    onCodeScroll: (offset: number) => {
      if (!latest.current.suspended && lifecycle.current.pendingOffset === null) {
        lifecycle.current.offset = offset;
      }
    },
  });

  useLayoutEffect(() => {
    if (suspended) {
      lifecycle.current.pendingOffset ??= lifecycle.current.offset;
      return;
    }
    if (lifecycle.current.ready) latest.current.paintSelection(selection);
  }, [selection, suspended]);

  return {
    ...handlers.current,
    renderContent: !suspended,
    placeholderHeight: suspended ? height : 0,
  };
}
