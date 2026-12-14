import React from "react";
import { keymap } from "nsh";

import type { useFileSaving } from "@/components/views/files/view/useFileSaving";
import type { useFileEditor } from "@/components/views/files/view/useFileEditorExtensions";
import type { useFileKinds } from "@/components/views/files/view/useFileKinds";
import type { useFileViewModes } from "@/components/views/files/view/useFilePreviewModes";
import { getEffectiveShortcutCombo } from "@/lib/shortcuts/effectiveCombo";
import type { ShortcutActionId } from "@/lib/shortcuts/schema";
import { useUIStore } from "@/stores/useUIStore";

import { focusedField } from "../../../../../host/focus";

import type { FocusContainer, useFileMarkdownPreview } from "./useFileMarkdownPreview";

// React registers these actions with packages/ui's shortcut registry, whose
// dispatcher listens for `keydown` on `window` and asks each handler whether the
// event's target is inside the editor, the canvas or the Markdown preview
// (`contains(event.target)`); a handler that returns false lets the key go on.
// NSH sends no key events to `window` and has no event target. Here each action
// is an NSH keymap binding of the action's effective combo (the user's override
// from the UI store, else the default), bound only while the handler would
// accept: its area holds the focus (`FocusContainer`, a signal read, so the
// hook renders again as the focus moves) and the other conditions hold. While
// it would decline, nothing is bound and the key goes on as in React.

// packages/ui's combo tokens in NSH's keystroke spelling. A two-chord combo
// ("mod+k f") has no NSH keymap counterpart and binds nothing.
const KEY_TOKENS: Record<string, string> = {
  arrowup: "up",
  arrowdown: "down",
  arrowleft: "left",
  arrowright: "right",
  comma: ",",
  period: ".",
  super: "cmd",
};

export const toNshKeystroke = (combo: string): string | null => {
  const trimmed = combo.trim();
  if (!trimmed || /\s/.test(trimmed)) return null;
  return trimmed.split("+").map((token) => KEY_TOKENS[token] ?? token).join("+");
};

function useFileShortcut(actionId: ShortcutActionId, active: boolean, handler: () => void) {
  const overrides = useUIStore((state) => state.shortcutOverrides);
  const keystroke = toNshKeystroke(getEffectiveShortcutCombo(actionId, overrides));
  const handlerRef = React.useRef(handler);
  handlerRef.current = handler;
  React.useEffect(() => {
    if (!active || !keystroke) return;
    try {
      return keymap.bind(keystroke, () => handlerRef.current(), { when: "always" });
    } catch {
      // An override NSH cannot bind (a platform-reserved or invalid keystroke):
      // the action has no key here, as an unassigned shortcut has none.
      return;
    }
  }, [active, keystroke]);
}

export function useFileKeybinds({ canvasState, editor, fileSaving, markdownPreview, isMarkdownPreview, isMobile }: {
  canvasState: { canvasFocusRef: React.RefObject<FocusContainer | null> };
  editor: Pick<ReturnType<typeof useFileEditor>, "setIsSearchOpen"> & { editorFocusRef: React.RefObject<FocusContainer | null> };
  fileSaving: Pick<ReturnType<typeof useFileSaving>, "saveNow">;
  markdownPreview: Pick<ReturnType<typeof useFileMarkdownPreview>, "mdPreviewFocusRef" | "setMdPreviewFindFocusNonce" | "setMdPreviewFindOpen">;
  isMarkdownPreview: () => boolean;
  isMobile: boolean;
}) {
  const { canvasFocusRef } = canvasState;
  const { editorFocusRef, setIsSearchOpen } = editor;
  const { saveNow } = fileSaving;
  const { mdPreviewFocusRef, setMdPreviewFindFocusNonce, setMdPreviewFindOpen } = markdownPreview;

  const editorFocused = editorFocusRef.current?.containsFocus() ?? false;
  const canvasFocused = canvasFocusRef.current?.containsFocus() ?? false;
  const previewFocused = mdPreviewFocusRef.current?.containsFocus() ?? false;
  // The caller's callback reads values it declares after this hook (FilesView), so it is
  // only safe once the render has finished, as React calls it on a key press. Read it in a
  // layout effect after every render; an equal value schedules nothing.
  const [markdownPreviewShown, setMarkdownPreviewShown] = React.useState(false);
  React.useLayoutEffect(() => {
    setMarkdownPreviewShown(isMarkdownPreview());
  });

  useFileShortcut("save_file", editorFocused || canvasFocused, () => {
    saveNow();
  });

  useFileShortcut("find_in_file", markdownPreviewShown ? !isMobile && previewFocused : editorFocused, () => {
    if (markdownPreviewShown) {
      setMdPreviewFindOpen(true);
      setMdPreviewFindFocusNonce((value) => value + 1);
      return;
    }
    setIsSearchOpen(true);
  });
}

export function useFileEditorKeybinds({ editor, fileKinds, viewModes, isMobile }: {
  editor: Pick<ReturnType<typeof useFileEditor>, "setIsGoToLineOpen" | "setIsSymbolsOpen"> & { editorFocusRef: React.RefObject<FocusContainer | null> };
  fileKinds: Pick<ReturnType<typeof useFileKinds>, "canEdit">;
  viewModes: Pick<ReturnType<typeof useFileViewModes>, "textViewMode">;
  isMobile: boolean;
}) {
  const { editorFocusRef, setIsGoToLineOpen, setIsSymbolsOpen } = editor;
  const { canEdit } = fileKinds;
  const { textViewMode } = viewModes;
  const enabled = canEdit && textViewMode === "edit" && !isMobile;
  // React declines inside a dialog and, for go to line, in a text field of the
  // editor's area that is not the editor itself (its search field). A dialog
  // takes the focus out of the editor's area; the area's own text fields are
  // the port's inputs, which report their focus (`focusedField`), while the
  // native editor does not.
  const editorFocused = editorFocusRef.current?.containsFocus() ?? false;
  const typingOutsideEditor = focusedField() !== null;

  useFileShortcut("open_go_to_line", enabled && editorFocused && !typingOutsideEditor, () => {
    setIsGoToLineOpen(true);
  });

  useFileShortcut("open_document_symbols", enabled && editorFocused, () => {
    setIsSymbolsOpen(true);
  });

  return {  };
}
