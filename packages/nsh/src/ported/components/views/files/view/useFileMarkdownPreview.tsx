import React from "react";
import { signal, untracked } from "nsh";
import type { ViewRef } from "nsh";

import type { useFileKinds } from "@/components/views/files/view/useFileKinds";
import type { useFileTabs } from "@/components/views/files/view/useFileTabs";
import type { useFileViewModes } from "@/components/views/files/view/useFilePreviewModes";

import { focusedField } from "../../../../../host/focus";

// What React asks of a DOM node with `contains(document.activeElement)`: whether
// the keyboard focus is inside a view. A view answers it from its own
// `onFocusIn`/`onFocusOut`. `containsFocus` reads a signal, so a hook that reads
// it while it renders under `useHook` renders again when the focus moves in or
// out; the owner creates the object once, so a ref to it is never null.
export type FocusContainer = { containsFocus(): boolean };

export function useFileMarkdownPreview() {
  const [mdPreviewFindOpen, setMdPreviewFindOpen] = React.useState(false);
  const [mdPreviewFindFocusNonce, setMdPreviewFindFocusNonce] = React.useState(0);
  const [mdPreviewOutlineOpen, setMdPreviewOutlineOpen] = React.useState(false);
  // The preview's container view: the unit sets it from the container's `ref`,
  // as React's preview sets the div. The container takes presses, so `focus()`
  // gives it the keyboard focus.
  const mdPreviewContainerRef = React.useRef<ViewRef | null>(null);
  const [focusWithin] = React.useState(() => signal(false));
  const mdPreviewFocusRef = React.useRef<FocusContainer>({ containsFocus: () => focusWithin() });
  // Spread on the container view, beside its `ref`.
  const mdPreviewFocusProps = React.useMemo(() => ({
    onFocusIn: () => focusWithin.set(true),
    onFocusOut: () => focusWithin.set(false),
  }), [focusWithin]);
  // React reads `document.activeElement`: a focused editable element (the find
  // field, the composer, any input) keeps the focus, as does one inside the
  // container; anything else gives it to the container. NSH knows the focused
  // text field (`focusedField`) and the container's focus-within, which are the
  // same two checks. React's MouseEvent argument only named the container,
  // which here is always `mdPreviewContainerRef`.
  const focusMdPreviewContainer = React.useCallback((_event?: unknown) => {
    const container = mdPreviewContainerRef.current;
    if (!container) return;
    if (untracked(focusedField)) return;
    if (untracked(focusWithin)) return;
    container.focus();
  }, [focusWithin]);

  return { mdPreviewFindOpen, setMdPreviewFindOpen, mdPreviewFindFocusNonce, setMdPreviewFindFocusNonce, mdPreviewOutlineOpen, setMdPreviewOutlineOpen, mdPreviewContainerRef, mdPreviewFocusRef, mdPreviewFocusProps, focusMdPreviewContainer };
}

export function useFileMarkdownOutline({ fileKinds, markdownPreview, tabs, viewModes }: {
  fileKinds: Pick<ReturnType<typeof useFileKinds>, "isMarkdown">;
  markdownPreview: Pick<ReturnType<typeof useFileMarkdownPreview>, "setMdPreviewOutlineOpen">;
  tabs: Pick<ReturnType<typeof useFileTabs>, "selectedFile">;
  viewModes: Pick<ReturnType<typeof useFileViewModes>, "mdViewMode">;
}) {
  const { isMarkdown } = fileKinds;
  const { setMdPreviewOutlineOpen } = markdownPreview;
  const { selectedFile } = tabs;
  const { mdViewMode } = viewModes;
  const mdPreviewShown = isMarkdown && mdViewMode === "preview";
  React.useEffect(() => {
    if (!mdPreviewShown) setMdPreviewOutlineOpen(false);
  }, [mdPreviewShown]);
  const outlineFilePath = selectedFile?.path;
  React.useEffect(() => {
    setMdPreviewOutlineOpen(false);
  }, [outlineFilePath]);

  return {  };
}
