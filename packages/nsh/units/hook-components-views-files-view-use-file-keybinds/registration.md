# hook: components/views/files/view/useFileKeybinds

Port: `src/ported/components/views/files/view/useFileKeybinds.tsx` (`useFileKeybinds`, `useFileEditorKeybinds`, plus `toNshKeystroke`). Tests: `tests/ported/components/views/files/view/useFileKeybinds.test.ts`. Source only, not run.

## Replaced

- `useKeybinds`/`useKeybind` (packages/ui's shortcut registry, dispatched from `keydown` on `window`) become NSH `keymap.bind` per action. The keystroke is packages/ui's effective combo (`getEffectiveShortcutCombo` with `useUIStore`'s `shortcutOverrides`), spelled for NSH by `toNshKeystroke` (`arrowdown` to `down`, `comma` to `,`, `super` to `cmd`). A changed override rebinds.
- A React handler that returns `false` lets the key go on. NSH decides before the key arrives, so each action is bound only while its handler would accept, and nothing is bound otherwise; the key then reaches other bindings as in React.
- `editorWrapperRef.current.contains(event.target)`, `canvasWrapperRef...` and `mdPreviewContainerRef...` become focus-within: the parameters take `editorFocusRef`, `canvasFocusRef` and `mdPreviewFocusRef`, each a ref to a `FocusContainer` (`focus-container.ts`). The hook subscribes to it and binds or releases the key as the focus moves. It does not render again then: a render while the pointer is down rebuilt the toolbar and lost the press on Find in file.
- `open_go_to_line`'s "typing target that is not the editor" has no counterpart: the area's text fields (the find bar, comments) are inside `.cm-editor` in React, so the key works from them. `target.closest('[role="dialog"]')` needs no counterpart: a dialog takes the focus out of the editor's area.
- `save_file` and `find_in_file` (and the Markdown preview's find, desktop only) run React's actions unchanged.

## Depends on (consumers)

- `useFileEditor` (`useFileEditorExtensions` port) must return `editorFocusRef`: a stable `FocusContainer` fed by the editor area's `onFocusIn`/`onFocusOut` (`src/ui/code-mirror-editor/code-mirror-editor.tsx` tracks the same `focusWithin` already).
- `useFileCanvasState` (`useFileCanvas` port) must return `canvasFocusRef` the same way.
- `@/lib/shortcuts/schema` is not in `shared-modules.json`; it needs the shared-ts sweep (it reads `isDesktopShell` and `isMacOS`).

## Gaps

- Two-chord overrides (`mod+k f`) bind nothing: NSH's keymap takes one keystroke. None of these four actions has a two-chord default.
- The actions are not registered in packages/ui's `shortcutRegistry`, so `shortcutRegistry.invoke('save_file')` from other packages/ui code finds no handler in NSH; React's `invoke` builds a `KeyboardEvent`, which NSH does not have.
- `CodeMirrorEditor` binds the effective `find_in_file` keys while the focus is in it and reports through `onSearchOpenChange`; its binding comes before this one.

## Importers in packages/ui

`components/views/FilesView.tsx`.

`isMarkdownPreview` is read after each render (a layout effect), never during it: FilesView passes a callback that refers to values it declares after calling this hook.
