import { cleanup, effect, keyboardFrame, platform, untracked, windowSize } from "nsh";
import type { ViewRef } from "nsh";
import type { EditorRef } from "nsh/base";

const CARET_CLEARANCE = 20;

/**
 * React's useFileMobileKeyboard: on a phone or tablet the file editor scrolls so its caret, or
 * the focused inline comment, stays 20 points above the keyboard. The code mirror editor makes
 * it; a block widget reports its comment through the `onCommentFocus` it is given, which
 * InlineCommentInput takes as a prop of the same name. The files view's comment widgets
 * (buildCodeMirrorCommentWidgets through useFilePreviewRendering) pass it to every comment input.
 */

export function createFileKeyboardReveal(
  editor: () => EditorRef | undefined,
  focused: () => boolean,
  commentField: () => ViewRef | null,
  lineHeight: () => number,
) {
  if (platform.os !== "ios" && platform.os !== "android" && platform.idiom !== "phone" && platform.idiom !== "pad") {
    return { request: () => {}, extraRows: () => false as const };
  }

  const keyboardHeight = () => focused() || commentField() ? keyboardFrame().height : 0;
  const visibleBottom = () => {
    const height = keyboardHeight();
    return height > 0 ? Math.round(windowSize().height - height) : null;
  };
  const extraRows = () => {
    const height = keyboardHeight();
    return height > 0 ? Math.ceil((height + CARET_CLEARANCE) / lineHeight()) : false;
  };
  let version = 0;
  let pending = false;
  let running = false;
  let disposed = false;

  const targetBottom = async (view: EditorRef, comment: ViewRef | null) => {
    if (comment) {
      const measurement = await comment.measure();
      return measurement ? measurement.pagePosition.y + measurement.bounds.size.height : null;
    }
    const caret = await view.caretBounds();
    return caret ? caret.pageBounds.origin.y + caret.pageBounds.size.height : null;
  };

  const reveal = async () => {
    running = true;
    try {
      while (pending && !disposed) {
        pending = false;
        const token = version;
        const view = editor();
        const bottom = untracked(visibleBottom);
        if (!view || bottom === null) continue;
        const comment = untracked(commentField);
        const measured = await Promise.all([targetBottom(view, comment), view.scrollOffset()]).catch(() => null);
        if (!measured || disposed || token !== version || view !== editor()
          || bottom !== untracked(visibleBottom) || comment !== untracked(commentField)) continue;
        const [anchorBottom, point] = measured;
        if (anchorBottom === null) continue;
        const overlap = anchorBottom + CARET_CLEARANCE - bottom;
        if (overlap > 0) view.setScrollOffset({ x: point.x, y: point.y + overlap });
      }
    } finally {
      running = false;
    }
  };
  const request = () => {
    version += 1;
    pending = true;
    if (!running) void reveal();
  };
  effect(() => {
    visibleBottom();
    commentField();
    request();
  });
  cleanup(() => { disposed = true; });
  return { request, extraRows };
}
