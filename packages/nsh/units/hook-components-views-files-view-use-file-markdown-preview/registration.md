# hook: components/views/files/view/useFileMarkdownPreview

Port: `src/ported/components/views/files/view/useFileMarkdownPreview.tsx` (`useFileMarkdownPreview`, `useFileMarkdownOutline`, type `FocusContainer`). Source only, not run.

## Replaced

- `mdPreviewContainerRef: RefObject<HTMLDivElement | null>` becomes `RefObject<ViewRef | null>`; the preview unit sets it from its container's `ref`, as React's `useFilePreviewRendering` sets the div.
- `container.contains(document.activeElement)` becomes the container's focus-within: the hook returns `mdPreviewFocusProps` (`onFocusIn`, `onFocusOut`) for the container view and `mdPreviewFocusRef` (`FocusContainer`, `containsFocus()`) for the keybinds (`useFileKeybinds` port). `containsFocus()` reads an NSH signal, so a hook that reads it while rendering under `useHook` renders again when the focus enters or leaves; the object is created once, so the ref is never null.
- `isEditableEventTarget(document.activeElement)` becomes `focusedField()` from `src/host/focus.ts`: any focused text field the port reports (the find field, the composer, inputs) keeps the focus, as an editable element does in React.
- `container.focus({ preventScroll: true })` becomes `ViewRef.focus()`, which does not scroll. The container must take presses (`onPress` or `focusable`) for NSH to give it the keyboard focus.
- `focusMdPreviewContainer(event?)`: React's `MouseEvent` only named the container (`currentTarget`), which is always the ref'd container; the argument is accepted and ignored.
- `useFileMarkdownOutline` is React's code unchanged.

## Gap

None in the decision: React moves the focus to the container unless an editable element or an element inside the container holds it, and those are exactly the two things NSH reports (a focused text field, the container's focus-within). It depends on the port's text fields reporting their focus (`reportFocus`); one that does not would lose the focus to the container.

## Tests

React has none for this module. A hosted test needs a container view with focus events; it belongs with the Markdown preview unit's test (press in the preview, then the find shortcut).

## Importers in packages/ui

`components/views/FilesView.tsx`, and in `components/views/files/view/`: `useFileKeybinds.tsx`, `buildFileSourceActions.tsx`, `useFilePreviewRendering.tsx` (sets the container ref), `useFilePreviewModes.tsx` (calls `focusMdPreviewContainer`), `renderFileMarkdownPreview.tsx`, `useFileToolbar.tsx`. The preview's port spreads `mdPreviewFocusProps` on the container.
