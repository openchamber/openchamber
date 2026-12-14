import React from "react";
import { keyboardFrame, untracked, windowSize } from "nsh";
import type { EditorRef } from "nsh/base";

import { focusedField } from "../../../../../host/focus";

import type { useFileEditor } from "./useFileEditorExtensions";

const CARET_CLEARANCE = 20;

export const keyboardOverlap = (anchorBottom: number, windowHeight: number, keyboardHeight: number): number => {
  if (keyboardHeight <= 0) return 0;
  const visibleBottom = Math.round(windowHeight - keyboardHeight);
  return Math.max(0, anchorBottom + CARET_CLEARANCE - visibleBottom);
};

export function useFileMobileKeyboard({ isMobile }: {
  editor: Pick<ReturnType<typeof useFileEditor>, "editorViewRef">;
  isMobile: boolean;
}) {
  const nudgeEditorSelectionAboveKeyboard = React.useCallback((view: EditorRef | null) => {
    if (!isMobile || !view || untracked(focusedField)) {
      return;
    }
    const windowHeight = untracked(windowSize).height;
    const keyboardHeight = untracked(keyboardFrame).height;
    if (keyboardHeight <= 0) {
      return;
    }
    void Promise.all([view.caretBounds(), view.scrollOffset()]).then(([caret, offset]) => {
      if (!caret) return;
      const overlap = keyboardOverlap(caret.pageBounds.origin.y + caret.pageBounds.size.height, windowHeight, keyboardHeight);
      if (overlap > 0) view.setScrollOffset({ x: offset.x, y: offset.y + overlap });
    }, () => undefined);
  }, [isMobile]);

  return { nudgeEditorSelectionAboveKeyboard };
}
