# hook: components/views/files/view/useFileEditorExtensions

Port: `src/ported/components/views/files/view/useFileEditorExtensions.tsx` (`useFileEditor`, `useFileEditorExtensions`, `useFileEditorPanels`, plus the pure `fileEditorExtensionsOf` and the `FileEditorExtensions` and `FileEditorSupport` types). Tests: `tests/ported/components/views/files/view/useFileEditorExtensions.test.ts`. Source only, not run.

React builds CodeMirror extensions here. NSH's file editor is the native `Editor` (`nsh/base`) behind `CodeMirrorEditor` (`src/ui/code-mirror-editor`), which takes props instead. The platform half (Git change gutter, JSON syntax lint, relative-import links, preview pinning on edit) is the platform owner's `createFileEditorSupport` (`src/ui/code-mirror-editor/file-editor-support.ts`); this port keeps those parts there and only passes them on.

## Replaced

### `useFileEditor`

- `editorViewRef: RefObject<EditorView>` (CodeMirror) becomes `RefObject<EditorRef | null>`, set from the editor's `onViewReady`, as the `useFileNavigation` and `useFileComments` ports expect.
- `editorWrapperRef: RefObject<HTMLDivElement>` becomes `RefObject<ViewRef | null>`.
- Added `editorFocusRef` (a stable `FocusContainer`, the `useFileMarkdownPreview` port's type) and `editorFocusProps` (`onFocusIn`/`onFocusOut`, spread on the editor's area view): what the `useFileKeybinds` port reads instead of `editorWrapperRef.current.contains(event.target)`.
- The rest is React's state unchanged: wrap lines and keymap from `useUIStore`, search, go-to-line and symbols open flags, the ready nonce, the toolbar dropdown count.

### `useFileEditorExtensions`

- `editorExtensions` is a `FileEditorExtensions`: the `Editor` props React's extensions stand for, built by `fileEditorExtensionsOf`. Without a selected file only `fontSize` (React: only the theme with the font size). With one: `language` (`staticLanguageExtension ?? dynamicLanguageExtension`, from the `useFileLanguage` port, a string), `softWrap` (`EditorView.lineWrapping` when `wrapLines`), `fontSize` (`editorFontSize`), `autoClose` and `indentGuides` (`bracketAids()`, `indentGuides()`), `folding` off mobile (`codeFolding()` off mobile).
- The `editorSupport` argument (`FileEditorSupport`, what `createFileEditorSupport` returns) adds `decorations` (Git gutter; React's `gitChangeGutter` with the baseline effect), `diagnostics` (React's `jsonSyntaxLint`), `onDefinitionRequest` (React's `importLinks` with `resolveRelativeImport`; the "not found" toasts are the support's `reportImport`, which the Files view gives) and `onUserEdit` (React's `pinPreviewOnEditExtension`). The Files view creates the support in its component scope, with the selected path, the Git directory, `files.listDirectory` and the view (`editorViewRef.current`), and passes it here; `null` leaves them out. `decorations()` and `diagnostics()` are signals read while the hook renders, so under `useHook` it renders again when they change.
- `applyGitBaseline(view)` stays for the source editor's `onViewReady`, and does nothing: the baseline reaches the editor as `decorations`, a prop, so there is no view to set it on.
- `previewFontStyle` (React: CSS variables `--text-markdown` and `--text-code`) is an NSH `TextStyle` `{ fontSize: editorFontSize + 2 }`; the Markdown preview puts it on its content view (`render-file-markdown-preview`).
- `editorCode` (React: `useEditorCodeMetrics()`, from `lib/editorCodeMetrics`, not in `shared-modules.json`, which reads `lib/device`) comes in as the `editorCode` argument and goes back out unchanged, typed as `use-file-preview-rendering`'s `EditorCodeMetrics`.
- The arguments React needed only for what moved to the support or to the native editor are gone: `fileComments`, `mobileKeyboard`, `scope`, `themes`, `files`, `git`, `t`.

### `useFileEditorPanels`

The second effect (close go-to-line and symbols when the source editor is not shown) is React's.

## Not ported

- CodeMirror's theme and highlighting (`createFlexokiCodeMirrorTheme`, `codeHighlightExtension` with the Zed token theme): the native editor draws with NSH's theme tokens and its built-in highlighting.
- `highlightSelectionMatches` (other occurrences of the selected word) and `stickyScope` (the scope header pinned at the top): the native editor has neither. Waits on an editor function.
- `multipleCursors` desktop-only: the native editor always takes several carets, on phones too.
- `codeSelectionComment.extension`: the selection comment menu is `useCodeSelectionComment` in `src/ui/use-file-comments.tsx`, which does not hand an extension to the editor.
- The mobile `updateListener` that nudged the caret above the keyboard: the native editor's `createFileKeyboardReveal` (`src/ui/code-mirror-editor/file-keyboard-reveal.ts`) does it on every selection, focus and keyboard change.
- `pierreTheme` (`ensurePierreThemeRegistered` for the Pierre diff renderer): not in NSH; `use-file-preview-rendering` types it optional and does not read it.
- `syncVimMappings(fileEditorVimMappings)` in `useFileEditor`: CodeMirror's Vim keymap. The native editor has no Vim mode; `fileEditorKeymap === 'vim'` still reaches the source editor as `vimMode`. Waits on an editor function.
- `useFileEditorPanels`' first effect, which drops the case, regex and whole-word flags from the search query when the search opens on mobile: the search query is `CodeMirrorEditor`'s own state and `EditorRef` cannot change it. Waits on `CodeMirrorEditor` taking the query from outside.

## Depends on (consumers)

`src/ui/render-file-source-editor.tsx` types `editor` and `fileEditorExtensions` from packages/ui's module (CodeMirror's `EditorView`); it should take them from this port, which also clears its `onViewReady` type error (`EditorView` against `EditorRef`), and spread `editorExtensions` onto `FilePositionEditor` (React passes them as `extensions`).

## Tests

React has none. The ported test checks the props for no file, a file, a phone, and with the editor support.

## Importers in packages/ui

`components/views/FilesView.tsx`; as a type, `buildFileSourceActions.tsx`, `renderFileMarkdownPreview.tsx`, `renderFileSourceEditor.tsx`, `useFileComments.tsx`, `useFileKeybinds.tsx`, `useFileMobileKeyboard.tsx`, `useFileNavigation.tsx`, `useFilePreviewRendering.tsx`. Units: `files-view`, `render-file-source-editor`, `render-file-markdown-preview`, `use-file-comments`, `use-file-preview-rendering`.
