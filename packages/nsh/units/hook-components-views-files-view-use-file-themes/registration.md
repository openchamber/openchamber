# hook: components/views/files/view/useFileThemes

Port: `src/ported/components/views/files/view/useFileThemes.tsx` (`useFileThemes`, plus the pure `themeOrDefault`). Tests: `tests/ported/components/views/files/view/useFileThemes.test.ts`. Source only, not run.

## Replaced

- `useThemeSystem()` from `@/contexts/useThemeSystem` (not in `shared-modules.json`) becomes `React.useContext(ThemeSystemContext)` from `@/contexts/theme-system-context`, which is known: `src/state/theme-bridge.ts` provides that context to every hook `useHook` runs. The missing-provider error is React's, word for word.
- The light and dark theme lookup is `themeOrDefault`, React's `find(...) ?? getDefaultTheme(dark)` as a function the test can call. `getDefaultTheme` comes from `@/lib/theme/themes`, which is known.

## Not ported

Nothing. `availableThemes` in NSH is what the theme bridge lists: the built-in themes NSH's theme codegen generated, so a custom theme id falls back to the default as an unknown id does in React.

## Tests

React has none. The ported test checks the lookup and both fallbacks.

## Importers in packages/ui

`components/views/FilesView.tsx`; as a type, `useFileEditorExtensions.tsx` and `useFilePreviewRendering.tsx`. Units: `files-view`, `use-file-preview-rendering` (`themes.currentTheme`).
