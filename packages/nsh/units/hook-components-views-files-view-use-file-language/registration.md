# hook: components/views/files/view/useFileLanguage

Port: `src/ported/components/views/files/view/useFileLanguage.tsx` (`useFileLanguage`, plus the pure `editorLanguageOf` and the `FileEditorLanguage` type). Tests: `tests/ported/components/views/files/view/useFileLanguage.test.ts`. Source only, not run.

## Replaced

- React gives CodeMirror language extensions: `languageByExtension(path)` synchronously for the bundled ones (`staticLanguageExtension`), `loadLanguageByExtension(path)` loaded on demand for the rest (`dynamicLanguageExtension`). NSH's `Editor` takes `language` as a string, a name, an extension or a file name, and highlights, comments, brackets and indents by it itself. So both fields are now `FileEditorLanguage | null` (a string): `staticLanguageExtension` is `editorLanguageOf(selectedFilePath)`, packages/ui's `getLanguageFromExtension` (the name the read-only preview in `use-file-preview-rendering` gives the same editor) or else the file name, which the editor resolves; `dynamicLanguageExtension` is always `null`, since nothing loads on demand.
- `useFileEditorExtensions` (port) takes `staticLanguageExtension ?? dynamicLanguageExtension` as React does and passes it on as the editor's `language`.

## Not ported

`@/lib/codemirror/languageByExtension` and `@codemirror/state`: CodeMirror's language packages have no place in NSH's native editor. The loading effect, its cancellation and the reset on a file change go with them.

## Tests

React has none. The ported test checks the name for a known extension and file name, the file name for an unknown one, and no language without a file name.

## Importers in packages/ui

`components/views/FilesView.tsx`; as a type, `useFileEditorExtensions.tsx` (ported, `fileLanguage`). Units: `files-view`.
