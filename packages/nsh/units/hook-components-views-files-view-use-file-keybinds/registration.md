# hook: components/views/files/view/useFileKeybinds

Port: `src/ported/components/views/files/view/useFileKeybinds.tsx` (`useFileKeybinds`, `useFileEditorKeybinds`, plus `toNshKeystroke`). Tests: `tests/ported/components/views/files/view/useFileKeybinds.test.ts`. Source only, not run.

## Replaced

- `useKeybinds`/`useKeybind` (packages/ui's shortcut registry, dispatched from `keydown` on `window`) become NSH `keymap.bind` per action. The keystroke is packages/ui's effective combo (`getEffectiveShortcutCombo` with `useUIStore`'s `shortcutOverrides`), spelled for NSH by `toNshKeystroke` (`arrowdown` to `down`, `comma` to `,`, `super` to `cmd`). A changed override rebinds.
- A React handler that returns `false` lets the key go on. NSH decides before the key arrives, so each action is bound only while its handler would accept, and nothing is bound otherwise; the key then reaches other bindings as in React.
- `editorWrapperRef.current.contains(event.target)`, `canvasWrapperRef...` and `mdPreviewContainerRef...` become focus-within: the parameters take `editorFocusRef`, `canvasFocusRef` and `mdPreviewFocusRef`, each a ref to a `FocusContainer` (`useFileMarkdownPreview` port) whose `containsFocus()` reads a signal, so the hook renders again under `useHook` when the focus enters or leaves the area.
- `open_go_to_line`'s "typing target that is not the editor" becomes `focusedField() !== null` (`src/host/focus.ts`): the editor area's own text fields (its search field) report their focus; NSH's native editor does not. `target.closest('[role="dialog"]')` needs no counterpart: a dialog takes the focus out of the editor's area.
- `save_file` and `find_in_file` (and the Markdown preview's find, desktop only) run React's actions unchanged.

## Depends on (consumers)

- `useFileEditor` (`useFileEditorExtensions` port) must return `editorFocusRef`: a stable `FocusContainer` fed by the editor area's `onFocusIn`/`onFocusOut` (`src/ui/code-mirror-editor/code-mirror-editor.tsx` tracks the same `focusWithin` already).
- `useFileCanvasState` (`useFileCanvas` port) must return `canvasFocusRef` the same way.
- `@/lib/shortcuts/schema` is not in `shared-modules.json`; it needs the shared-ts sweep (it reads `isDesktopShell` and `isMacOS`).

## Gaps

- Two-chord overrides (`mod+k f`) bind nothing: NSH's keymap takes one keystroke. None of these four actions has a two-chord default.
- The actions are not registered in packages/ui's `shortcutRegistry`, so `shortcutRegistry.invoke('save_file')` from other packages/ui code finds no handler in NSH; React's `invoke` builds a `KeyboardEvent`, which NSH does not have.
- The native editor binds `mod+f` itself while it holds the focus (`forFocus`, opening its own search bar), and a `forFocus` binding comes first; so in the editor `mod+f` opens the editor's search directly rather than through `setIsSearchOpen(true)`. The editor port should either take `searchOpen` from `isSearchOpen` (as `CodeMirrorEditor`'s `searchOpen`/`onSearchOpenChange` allow) or leave the key to this binding.

## Importers in packages/ui

`components/views/FilesView.tsx`.

`isMarkdownPreview` is read after each render (a layout effect), never during it: FilesView passes a callback that refers to values it declares after calling this hook.
