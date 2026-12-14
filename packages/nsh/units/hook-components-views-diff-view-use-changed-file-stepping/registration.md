# Changed file stepping

Use `src/ported/components/views/diffView/useChangedFileStepping.ts` from the native equivalents of `useDiffViewFileSelection`, `useWorkingDiffNavigation`, and `useReviewScopeDiffNavigation`. Those feed `diff-view`, `unified-working-changes-body`, and `review-scope-drill-pane`.

- `rootRef` is the focusable native diff root. Focus returns there before stepping away from a focused review row in the same surface.
- `readFocus` describes the current focus: text editor or dialog, which find surface owns it, and any focused review row's path, stage and repository. It replaces DOM ancestry and `dataset` reads. For a review row in this root, report `surface: "own"`.
- `bindShortcuts` registers the three existing diff action IDs with the native shortcut dispatcher, honoring current user bindings. It must preserve `false` as an unhandled action and supply whether the keystroke was already consumed. The hook still returns the direct `toggleAndAdvance(file, diff)` callback for buttons.

No React test file directly targets this hook. Review data and file alignment tests belong to the caller and list owners.
